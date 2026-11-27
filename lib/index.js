/**
 * dsh-zlibrary — host half.
 *
 * Owns everything that must not run in the browser: the Z-Library mirror
 * pool (discovery + health check + failover), the account cookie store,
 * HTML/JSON parsing for search and book records, the download quota probe,
 * cover proxying and the streaming download into the user-chosen folder.
 *
 * The browser half only talks to the local route family `/api/dsh-zlibrary`,
 * so the plugin works with or without a proxy and never exposes cookies to
 * the page.
 */

import { homedir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { open } from 'node:fs/promises';

export const name = 'zlibrary';
export const inject = ['webServer'];

/** Every route this plugin claims; the client half mirrors these paths. */
const ROUTE_PREFIX = '/api/dsh-zlibrary';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Mirror pool. Z-Library rotates its public hosts constantly, so this list is
 * only a starting point: the panel lets the user add or remove hosts, and the
 * health checker decides which one is actually reachable.
 */
const SEED_MIRRORS = [
  // Checked 2026-11-05 against the community uptime monitor (open-slum.org):
  // these are the only z-library hosts still answering. Every one of them sits
  // behind anti-bot protection (DiamWall for the .sk hosts, Cloudflare for
  // .gl/.gd), so an outbound proxy is required from a blocked network.
  'z-library.sk',
  'z-lib.sk',
  '1lib.sk',
  'z-lib.gl',
  'z-lib.gd',
  'go-to-library.sk',
  'library-access.sk',
];

/** Hosts whose image URLs the cover proxy is allowed to fetch. */
const COVER_HOST_PATTERN = /^(?:[a-z0-9-]+\.)*(?:z-lib|z-library|zlibrary|1lib|singlelogin|annas-archive|libgen|library\.lfb)[a-z0-9-]*\.[a-z]{2,}$/i;

const KEEP_DOWNLOADS = 40;

/**
 * The Ebook Treasure Chest: a static GitHub Pages site that publishes its whole
 * catalogue as one JSON file (25k Chinese ebooks, each pointing at a ctfile
 * share page that already carries the passcode). No mirrors, no login, no
 * quota — the file is small enough to keep on disk.
 */
const TREASURE_SITE = 'https://jbiaojerry.github.io/ebook-treasure-chest/';
const TREASURE_INDEX_URL = `${TREASURE_SITE}all-books.json`;
const TREASURE_PAGE_SIZE = 60;
/** Re-read the published index at most once a day unless the user asks. */
const TREASURE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Anna's Archive (annas-archive.org / annas-archive.gl / annas-archive.sh).
 *
 * Two modes:
 *  1. Member API — requires `ANNAS_SECRET_KEY` (paid membership).
 *     Fast search:   GET /dyn/api/fast_download.json?q=...&limit=...&offset=...&key=...
 *     Download info: GET /dyn/api/fast_download.json?md5=...&key=...
 *  2. Anonymous scraping — no key, but hits Cloudflare challenge.
 *     Search:     GET /search?q=...&page=...
 *     Book page:  GET /md5/{hash}
 *     Download:   LibGen mirrors (file.php → ads.php → get.php chain) or /slow_download/...
 *
 * We implement both: if a key is configured, use the API; otherwise fall back to scraping.
 * The login here stores the secret key (or email/password) and uses it for API calls.
 */
const ANNAS_BASE = 'annas-archive.gl'; // primary; falls back to .org / .sh
const ANNAS_API_PATH = '/dyn/api/fast_download.json';
const ANNAS_SEARCH_PATH = '/search';
const ANNAS_BOOK_PATH = '/md5';
const ANNAS_LOGIN_PATH = '/account';
const ANNAS_COOKIE_NAME = 'aa_account_id2'; // session cookie for member search

/** Challenge page signatures used by Anna's Archive (Cloudflare / DDoS-Guard). */
const ANNAS_CHALLENGE_RE = /cf-browser-verification|just a moment|ddos-guard|attention required|checking your browser|verify you are human/i;

/* ------------------------------------------------------------------ *
 * small text helpers
 * ------------------------------------------------------------------ */

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
};

/** Decode the handful of entities Z-Library markup actually uses. */
function decodeEntities(text) {
  if (!text) return '';
  return text
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (whole, key) => ENTITIES[key.toLowerCase()] ?? whole);
}

/** Drop tags and collapse whitespace. */
function stripTags(html) {
  return decodeEntities(String(html ?? '')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function firstMatch(pattern, text, group = 1) {
  const m = pattern.exec(text ?? '');
  return m ? m[group] : '';
}

/** `key="value"` pairs of one HTML tag body, entity-decoded. */
function attrMap(raw) {
  const out = {};
  const re = /([A-Za-z0-9_:.-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(raw))) out[m[1].toLowerCase()] = decodeEntities(m[2]).trim();
  const re2 = /([A-Za-z0-9_:.-]+)\s*=\s*'([^']*)'/g;
  while ((m = re2.exec(raw))) if (!(m[1].toLowerCase() in out)) out[m[1].toLowerCase()] = decodeEntities(m[2]).trim();
  return out;
}

/** Absolute-or-root-relative URL turned absolute against a mirror host. */
function absolute(value, host) {
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('//')) return `https:${value}`;
  if (value.startsWith('/')) return `https://${host}${value}`;
  return `https://${host}/${value}`;
}

/** Filesystem-safe, length-capped file name. */
function safeName(value, fallback = 'book') {
  const cleaned = decodeEntities(String(value ?? ''))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.]+$/g, '');
  const out = cleaned.slice(0, 150).trim();
  return out === '' ? fallback : out;
}

/** First free `<base><ext>` / `<base> (2)<ext>` … path inside `dir`. */
async function uniqueFilePath(dir, base, ext) {
  const exists = async (candidate) => {
    try {
      await stat(candidate);
      return true;
    } catch {
      return false;
    }
  };
  let candidate = join(dir, `${base}${ext}`);
  if (!(await exists(candidate))) return candidate;
  for (let n = 2; n <= 500; n += 1) {
    candidate = join(dir, `${base} (${n})${ext}`);
    if (!(await exists(candidate))) return candidate;
  }
  return join(dir, `${base}-${Date.now()}${ext}`);
}

function normalizeExt(value) {
  const ext = String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!ext) return 'epub';
  return ['pdf', 'epub', 'mobi', 'azw', 'azw3', 'djvu', 'fb2', 'txt', 'rtf', 'docx', 'doc', 'chm', 'zip', 'rar', 'cbr', 'cbz'].includes(ext)
    ? ext
    : ext.slice(0, 5);
}

/* ------------------------------------------------------------------ *
 * state store (persisted JSON under $DSH_HOME/zlibrary/state.json)
 * ------------------------------------------------------------------ */

function defaultDownloadDir() {
  return join(homedir(), 'Downloads', 'Z-Library');
}

function defaultState() {
  return {
    version: 1,
    activeHost: '',
    mirrors: SEED_MIRRORS.map((host) => ({ host, ok: null, ms: 0, status: 0, checkedAt: 0, note: '' })),
    accounts: [],
    currentAccountId: '',
    quota: { used: 0, limit: 0, source: 'none', checkedAt: 0, day: '' },
    settings: {
      downloadDir: defaultDownloadDir(),
      proxy: '',
      timeoutMs: 15000,
    },
    downloads: [],
    lastError: '',
  };
}

/** Minimal persisted store with serialized writes. */
class Store {
  constructor(file) {
    this.file = file;
    this.data = defaultState();
    this.ready = null;
    this.pending = Promise.resolve();
  }

  async init() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      try {
        const raw = await readFile(this.file, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') this.data = { ...defaultState(), ...parsed };
      } catch {
        // first run, or a corrupt file: keep the defaults
      }
      this.data.settings = { ...defaultState().settings, ...(this.data.settings ?? {}) };
      this.data.quota = { ...defaultState().quota, ...(this.data.quota ?? {}) };
      // seed mirrors the user may have removed before an upgrade
      for (const host of SEED_MIRRORS) if (!this.data.mirrors.some((m) => m.host === host)) this.data.mirrors.push({ host, ok: null, ms: 0, status: 0, checkedAt: 0, note: '' });
      if (!this.data.activeHost) this.data.activeHost = this.data.mirrors[0]?.host ?? '';
      return this.data;
    })();
    return this.ready;
  }

  /** Write the state through; callers never await the disk. */
  save() {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.pending = this.pending.then(async () => {
      try {
        await mkdir(dirname(this.file), { recursive: true });
        await writeFile(this.file, snapshot, 'utf8');
      } catch {
        // the in-memory state stays authoritative for this process
      }
    });
    return this.pending;
  }

  get current() {
    return this.data.accounts.find((a) => a.id === this.data.currentAccountId) ?? null;
  }

  setAccountId(id) {
    this.data.currentAccountId = id;
    const account = this.data.accounts.find((a) => a.id === id);
    if (account) account.lastUsedAt = Date.now();
    this.save();
  }
}

/** Per-account cookie jar, sent to whichever mirror is active. */
class Jar {
  constructor(cookies) {
    this.cookies = { ...(cookies ?? {}) };
    this.touched = false;
  }

  header() {
    const pairs = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`);
    return pairs.join('; ');
  }

  get empty() {
    return Object.keys(this.cookies).length === 0;
  }

  absorb(headers) {
    const lines =
      typeof headers.getSetCookie === 'function'
        ? headers.getSetCookie()
        : headers.get('set-cookie')
          ? [headers.get('set-cookie')]
          : [];
    for (const line of lines) {
      const head = String(line).split(';')[0] ?? '';
      const eq = head.indexOf('=');
      if (eq <= 0) continue;
      const key = head.slice(0, eq).trim();
      const value = head.slice(eq + 1).trim();
      if (!key) continue;
      if (/max-age=0/i.test(line) || /^expires=Thu,\s*0?\d Jan 1970/i.test(line)) delete this.cookies[key];
      else this.cookies[key] = value;
      this.touched = true;
    }
  }
}

/** HTTP with the optional proxy the panel configures (undici ProxyAgent). */
class Net {
  constructor(store) {
    this.store = store;
    this.key = '\u0000';
    this.dispatcher = undefined;
  }

  async resolveDispatcher() {
    const proxy = String(this.store.data.settings.proxy ?? '').trim();
    if (this.key === proxy) return this.dispatcher;
    this.key = proxy;
    this.dispatcher = undefined;
    if (!proxy) return undefined;
    const { ProxyAgent } = await import('undici');
    this.dispatcher = new ProxyAgent(proxy);
    return this.dispatcher;
  }

  async fetch(url, init = {}) {
    const timeout = Number(this.store.data.settings.timeoutMs ?? 15000);
    const dispatcher = await this.resolveDispatcher();
    const headers = {
      'user-agent': UA,
      accept: 'text/html,application/xhtml+xml,application/json;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7',
      ...(init.headers ?? {}),
    };
    const options = {
      ...init,
      headers,
      redirect: init.redirect ?? 'follow',
      signal: init.signal ?? AbortSignal.timeout(timeout),
    };
    if (dispatcher) options.dispatcher = dispatcher;
    return fetch(url, options);
  }
}

/** Mirror health / ordering bookkeeping on top of the store. */
class Mirrors {
  constructor(store, net) {
    this.store = store;
    this.net = net;
  }

  mark(host, ok, extra = {}) {
    const row = this.store.data.mirrors.find((m) => m.host === host);
    if (!row) return;
    row.ok = ok;
    row.checkedAt = Date.now();
    Object.assign(row, extra);
  }

  /** Active host first, then healthy (fast first), then unknown, then broken. */
  order() {
    const rows = [...this.store.data.mirrors];
    const active = this.store.data.activeHost;
    const bucket = (row) => (row.ok === true ? 0 : row.ok === null || row.ok === undefined ? 1 : 2);
    rows.sort((a, b) => {
      if (a.host === active) return -1;
      if (b.host === active) return 1;
      const d = bucket(a) - bucket(b);
      if (d !== 0) return d;
      return (a.ms || 1e9) - (b.ms || 1e9);
    });
    return rows.map((row) => row.host);
  }

  setActive(host) {
    if (this.store.data.activeHost !== host) {
      this.store.data.activeHost = host;
      this.store.save();
    }
  }

  /** One health probe: a mirror is alive when it answers HTML, not a challenge page. */
  async probe(host, jar) {
    const t0 = Date.now();
    try {
      const res = await this.net.fetch(`https://${host}/`, {
        headers: jar ? { cookie: jar.header(), referer: `https://${host}/` } : { referer: `https://${host}/` },
        timeout: 10000,
      });
      const html = await res.text().catch(() => '');
      const ms = Date.now() - t0;
      const title = stripTags(firstMatch(/<title[^>]*>([\s\S]*?)<\/title>/i, html));
      const challenged = /just a moment|attention required|cf-browser-verification|ddos-guard|checking your browser|verify you are human/i.test(
        html.slice(0, 6000),
      );
      if (challenged) {
        this.mark(host, false, { ms, status: res.status, note: 'challenge page' });
        return { host, ok: false, ms, status: res.status, note: 'challenge page', title };
      }
      const ok = res.ok && !/404|not found/i.test(title);
      this.mark(host, ok, { ms, status: res.status, note: ok ? title.slice(0, 60) : `HTTP ${res.status}` });
      if (ok && !this.store.data.activeHost) this.setActive(host);
      return { host, ok, ms, status: res.status, note: ok ? title.slice(0, 60) : `HTTP ${res.status}`, title };
    } catch (error) {
      const ms = Date.now() - t0;
      const note = String(error?.cause?.code ?? error?.name ?? error?.message ?? 'error');
      this.mark(host, false, { ms, status: 0, note });
      return { host, ok: false, ms, status: 0, note, title: '' };
    }
  }

  /** Probe every known mirror at once (bounded) and pick a working active host. */
  async checkAll(jar, limit = 4) {
    const hosts = this.order();
    const results = [];
    for (let i = 0; i < hosts.length; i += limit) {
      const slice = hosts.slice(i, i + limit);
      const settled = await Promise.all(slice.map((host) => this.probe(host, jar)));
      results.push(...settled);
    }
    const first = results.find((r) => r.ok);
    if (first) this.setActive(first.host);
    this.store.save();
    return results;
  }
}

/** A mirror answer that is not the requested page. */
/**
 * Local mirror of the Ebook Treasure Chest index.
 *
 * The published site is a static page that fetches `all-books.json` (about
 * 900 KB, 24k records) and filters it in the browser. We do the same but from
 * the host: fetch once, keep the file on disk, revalidate with an ETag, and
 * answer searches from memory. That makes the source work with no mirror, no
 * account and no quota — and it keeps working offline once cached.
 */
class Catalog {
  constructor(file, net) {
    this.file = file;
    this.net = net;
    this.books = [];
    this.byCategory = new Map();
    this.formats = new Set();
    this.meta = {
      count: 0,
      categories: 0,
      updatedAt: 0,
      checkedAt: 0,
      etag: '',
      source: TREASURE_SITE,
      error: '',
      loading: false,
    };
    this.pending = null;
  }

  status() {
    return { ...this.meta };
  }

  /** Replace the in-memory index and rebuild the category/format counters. */
  adopt(books, patch = {}) {
    this.books = [];
    this.byCategory = new Map();
    this.formats = new Set();
    for (const raw of books) {
      if (!raw || typeof raw.title !== 'string' || !raw.title.trim()) continue;
      const book = {
        title: raw.title.trim(),
        author: String(raw.author ?? '').trim(),
        link: String(raw.link ?? raw.url ?? '').trim(),
        category: String(raw.category ?? '').trim() || '未分类',
        language: String(raw.language ?? '').trim(),
        level: String(raw.level ?? '').trim(),
        formats: (Array.isArray(raw.formats) ? raw.formats : [])
          .map((value) => String(value ?? '').trim().toLowerCase())
          .filter(Boolean),
      };
      this.books.push(book);
      this.byCategory.set(book.category, (this.byCategory.get(book.category) ?? 0) + 1);
      for (const format of book.formats) this.formats.add(format);
    }
    this.meta = {
      ...this.meta,
      ...patch,
      count: this.books.length,
      categories: this.byCategory.size,
      error: '',
    };
    return this.meta;
  }

  async readCache() {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'));
      const books = Array.isArray(parsed?.books) ? parsed.books : Array.isArray(parsed) ? parsed : [];
      if (books.length === 0) return false;
      this.adopt(books, {
        updatedAt: Number(parsed?.updatedAt ?? 0) || 0,
        checkedAt: Number(parsed?.checkedAt ?? 0) || 0,
        etag: String(parsed?.etag ?? ''),
      });
      return true;
    } catch {
      return false;
    }
  }

  async writeCache() {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(
      this.file,
      JSON.stringify({
        source: TREASURE_SITE,
        updatedAt: this.meta.updatedAt,
        checkedAt: this.meta.checkedAt,
        etag: this.meta.etag,
        count: this.books.length,
        books: this.books,
      }),
      'utf8',
    );
  }

  /**
   * Make sure an index is loaded. Cheap after the first call: it returns at once
   * while the cache is fresh, otherwise revalidates with `If-None-Match`.
   */
  async load({ force = false, revalidate = true } = {}) {
    if (this.pending) return this.pending;
    if (!force && this.meta.count > 0 && Date.now() - this.meta.checkedAt < TREASURE_TTL_MS) return this.status();
    this.pending = this.refresh({ force, revalidate }).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  async refresh({ force = false, revalidate = true } = {}) {
    this.meta = { ...this.meta, loading: true };
    if (this.books.length === 0) await this.readCache();
    const headers = { accept: 'application/json' };
    if (revalidate && !force && this.meta.etag) headers['if-none-match'] = this.meta.etag;
    try {
      const timeout = Math.max(Number(this.net.store?.data?.settings?.timeoutMs ?? 15000), 60000);
      const res = await this.net.fetch(TREASURE_INDEX_URL, { headers, signal: AbortSignal.timeout(timeout) });
      if (res.status === 304) {
        this.meta = { ...this.meta, loading: false, checkedAt: Date.now(), error: '' };
        return this.status();
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const books = Array.isArray(data) ? data : Array.isArray(data?.books) ? data.books : [];
      if (books.length === 0) throw new Error('索引为空');
      this.adopt(books, {
        updatedAt: Date.now(),
        checkedAt: Date.now(),
        etag: String(res.headers?.get?.('etag') ?? ''),
        loading: false,
      });
      // a failed cache write must not break search
      await this.writeCache().catch(() => {});
      return this.status();
    } catch (error) {
      const message = String(error?.message ?? error);
      this.meta = { ...this.meta, loading: false, checkedAt: Date.now(), error: message };
      // a stale index is far better than an empty panel
      if (this.books.length === 0) await this.readCache();
      return this.status();
    }
  }

  /** Multi-keyword AND search over title/author/category, like the site's own. */
  search(query, { category = '', format = '', page = 1, limit = TREASURE_PAGE_SIZE } = {}) {
    const terms = String(query ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const wantCategory = String(category ?? '').trim();
    const wantFormat = String(format ?? '').trim().toLowerCase();
    const scored = [];
    for (const book of this.books) {
      if (wantCategory && book.category !== wantCategory) continue;
      if (wantFormat && !book.formats.includes(wantFormat)) continue;
      const title = book.title.toLowerCase();
      const author = book.author.toLowerCase();
      const categoryText = book.category.toLowerCase();
      if (terms.length > 0) {
        let hit = true;
        for (const term of terms) {
          if (!title.includes(term) && !author.includes(term) && !categoryText.includes(term)) {
            hit = false;
            break;
          }
        }
        if (!hit) continue;
      }
      let score = 0;
      if (terms.length > 0) {
        const phrase = terms.join(' ');
        if (title === phrase) score += 100;
        else if (title.startsWith(phrase)) score += 60;
        else if (title.includes(phrase)) score += 30;
        if (author.includes(phrase)) score += 12;
        if (categoryText.includes(phrase)) score += 4;
      }
      scored.push({ book, score });
    }
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.book.title.localeCompare(b.book.title, 'zh-Hans-CN', { numeric: true }),
    );
    const safePage = Math.max(1, Number(page) || 1);
    const start = (safePage - 1) * limit;
    const slice = scored.slice(start, start + limit).map((entry, offset) => this.normalize(entry.book, start + offset));
    return {
      books: slice,
      total: scored.length,
      count: slice.length,
      page: safePage,
      hasMore: start + slice.length < scored.length,
    };
  }

  normalize(book, offset) {
    return {
      id: `treasure-${offset}`,
      source: 'treasure',
      title: book.title,
      author: book.author,
      category: book.category,
      language: book.language,
      level: book.level,
      formats: book.formats,
      extension: book.formats.join('/'),
      filesize: '',
      link: book.link,
      href: book.link,
      cover: '',
      coverUrl: '',
    };
  }

  categories(limit = 200) {
    return [...this.byCategory.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'))
      .slice(0, limit);
  }

  formatList() {
    return [...this.formats].sort();
  }
}

/* ------------------------------------------------------------------ *
 * Anna's Archive source (API + scraping)
 * ------------------------------------------------------------------ */

class AnnasArchive {
  constructor(file, net) {
    this.file = file;
    this.net = net;
    this.meta = {
      source: `https://${ANNAS_BASE}`,
      apiMode: false,
      keyConfigured: false,
      hasSession: false,
      checkedAt: 0,
      error: '',
      loading: false,
    };
    this.sessionCookies = {};
    this.pending = null;
  }

  status() {
    return { ...this.meta };
  }

  async readCache() {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'));
      this.meta = { ...this.meta, ...parsed };
      this.sessionCookies = parsed?.cookies ?? {};
      this.meta.keyConfigured = Boolean(this.meta.apiKey ?? this.meta.email);
      return true;
    } catch {
      return false;
    }
  }

  async writeCache() {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(
      this.file,
      JSON.stringify({
        apiMode: this.meta.apiMode,
        apiKey: this.meta.apiKey ?? '',
        email: this.meta.email ?? '',
        password: this.meta.password ?? '',
        cookies: this.sessionCookies,
        checkedAt: this.meta.checkedAt,
      }),
      'utf8',
    );
  }

  /** Whether the user has configured a membership key or credentials. */
  canUseApi() {
    return Boolean(this.meta.apiKey ?? this.meta.email);
  }

  /** Load cached config + session. */
  async load() {
    if (this.pending) return this.pending;
    if (this.meta.checkedAt && Date.now() - this.meta.checkedAt < 60 * 60 * 1000) return this.status();
    this.pending = this.readCache().then(() => this.status()).finally(() => { this.pending = null; });
    return this.pending;
  }

  /** Configure API key (preferred) or email/password for member access. */
  async setCredentials({ apiKey, email, password }) {
    this.meta.apiKey = apiKey?.trim() || '';
    this.meta.email = email?.trim() || '';
    this.meta.password = password ?? '';
    this.meta.apiMode = this.canUseApi();
    this.sessionCookies = {};
    this.meta.hasSession = false;
    this.meta.error = '';
    await this.writeCache();
    return this.status();
  }

  /** Remove stored credentials. */
  async forget() {
    this.meta.apiKey = '';
    this.meta.email = '';
    this.meta.password = '';
    this.meta.apiMode = false;
    this.sessionCookies = {};
    this.meta.hasSession = false;
    this.meta.error = '';
    await this.writeCache();
    return this.status();
  }

  /** Sign in with email/password to get the member session cookie (aa_account_id2). */
  async signIn() {
    if (!this.meta.email || !this.meta.password) {
      this.meta.error = '需要邮箱和密码';
      return this.status();
    }
    try {
      const jar = new Jar({});
      const res = await this.net.fetch(`https://${ANNAS_BASE}${ANNAS_LOGIN_PATH}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          referer: `https://${ANNAS_BASE}${ANNAS_LOGIN_PATH}`,
          origin: `https://${ANNAS_BASE}`,
        },
        body: new URLSearchParams({
          email: this.meta.email,
          password: this.meta.password,
          remember: 'on',
        }).toString(),
        redirect: 'follow',
        signal: AbortSignal.timeout(30000),
      });
      jar.absorb(res.headers);
      if (jar.cookies[ANNAS_COOKIE_NAME]) {
        this.sessionCookies = { ...jar.cookies };
        this.meta.hasSession = true;
        this.meta.error = '';
        await this.writeCache();
      } else {
        const html = await res.text().catch(() => '');
        const msg = firstMatch(/<div[^>]*class="[^"]*error[^"]*"[^>]*>([\s\S]*?)<\/div>/i, html) || '登录失败';
        this.meta.error = stripTags(msg).slice(0, 200);
      }
    } catch (error) {
      this.meta.error = String(error?.message ?? error);
    }
    await this.writeCache();
    return this.status();
  }

  /** Member API search: GET /dyn/api/fast_download.json?q=...&limit=...&offset=...&key=... */
  async apiSearch(query, { page = 1, limit = 50 } = {}) {
    if (!this.meta.apiKey) throw new Error('未配置 ANNAS_SECRET_KEY');
    const offset = (page - 1) * limit;
    const url = `https://${ANNAS_BASE}${ANNAS_API_PATH}?q=${encodeURIComponent(query)}&limit=${limit}&offset=${offset}&key=${encodeURIComponent(this.meta.apiKey)}`;
    const res = await this.net.fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`API ${res.status}`);
    const data = await res.json();
    const books = Array.isArray(data?.books) ? data.books : [];
    return {
      books: books.map((b, i) => this.normalizeApiBook(b, offset + i)),
      total: books.length, // API doesn't return total count
      count: books.length,
      page,
      hasMore: books.length === limit,
    };
  }

  /** Member API download info: GET /dyn/api/fast_download.json?md5=...&key=... */
  async apiDownloadInfo(md5) {
    if (!this.meta.apiKey) throw new Error('未配置 ANNAS_SECRET_KEY');
    const url = `https://${ANNAS_BASE}${ANNAS_API_PATH}?md5=${md5}&key=${encodeURIComponent(this.meta.apiKey)}`;
    const res = await this.net.fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`API ${res.status}`);
    return res.json();
  }

  /** Scraping search: GET /search?q=...&page=... */
  async scrapeSearch(query, { page = 1, limit = 50 } = {}) {
    const url = `https://${ANNAS_BASE}${ANNAS_SEARCH_PATH}?q=${encodeURIComponent(query)}&page=${page}`;
    const headers = { referer: `https://${ANNAS_BASE}/` };
    if (this.sessionCookies[ANNAS_COOKIE_NAME]) {
      headers.cookie = `${ANNAS_COOKIE_NAME}=${this.sessionCookies[ANNAS_COOKIE_NAME]}`;
    }
    const res = await this.net.fetch(url, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    if (ANNAS_CHALLENGE_RE.test(html.slice(0, 6000))) throw new Error('Cloudflare challenge');
    return this.parseSearchHtml(html, limit);
  }

  /** Parse search result HTML (scraping fallback). */
  parseSearchHtml(html, limit) {
    const books = [];
    const seen = new Set();
    // Modern Anna's Archive: <a class="js-vim-focus" href="/md5/{hash}">Title</a>
    const re = /<a[^>]*class="[^"]*js-vim-focus[^"]*"[^>]*href="(\/md5\/[a-fA-F0-9]{32})"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) && books.length < limit) {
      const hash = m[1].slice(6).toLowerCase();
      if (seen.has(hash)) continue;
      seen.add(hash);
      const title = stripTags(m[2]).trim();
      if (!title) continue;
      // Try to find metadata in surrounding context
      const context = html.slice(Math.max(0, m.index - 500), m.index + m[0].length + 500).toLowerCase();
      let format = '', size = '', language = '';
      for (const fmt of ['epub', 'pdf', 'mobi', 'azw3', 'djvu', 'fb2', 'cbr', 'cbz']) {
        if (context.includes(fmt)) { format = fmt.toUpperCase(); break; }
      }
      const sz = context.match(/(\d+\.?\d*)\s*(kb|mb|gb)/i);
      if (sz) size = sz[0].toUpperCase();
      for (const lang of ['english', 'russian', 'german', 'french', 'spanish', 'chinese', 'japanese', 'portuguese', 'italian']) {
        if (context.includes(lang)) { language = lang[0].toUpperCase() + lang.slice(1); break; }
      }
      books.push({
        id: `annas-${hash}`,
        source: 'annas',
        title,
        author: '', // not easily available in search results
        format,
        filesize: size,
        language,
        md5: hash,
        href: `/md5/${hash}`,
        link: `https://${ANNAS_BASE}/md5/${hash}`,
        cover: `https://${ANNAS_BASE}/covers/${hash.slice(0, 6)}/${hash}-d.jpg`, // typical cover pattern
        coverUrl: `/api/dsh-zlibrary/cover?u=${encodeURIComponent(`https://${ANNAS_BASE}/covers/${hash.slice(0, 6)}/${hash}-d.jpg`)}`,
      });
    }
    return { books, total: books.length, count: books.length, page: 1, hasMore: books.length === limit };
  }

  /** Scraping: parse book page for download mirrors. */
  async scrapeDownloadInfo(md5) {
    const url = `https://${ANNAS_BASE}${ANNAS_BOOK_PATH}/${md5}`;
    const headers = { referer: `https://${ANNAS_BASE}/` };
    if (this.sessionCookies[ANNAS_COOKIE_NAME]) {
      headers.cookie = `${ANNAS_COOKIE_NAME}=${this.sessionCookies[ANNAS_COOKIE_NAME]}`;
    }
    const res = await this.net.fetch(url, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    if (ANNAS_CHALLENGE_RE.test(html.slice(0, 6000))) throw new Error('Cloudflare challenge');
    return this.parseDownloadHtml(html);
  }

  /** Parse book page HTML for download mirrors. */
  parseDownloadHtml(html) {
    const mirrors = [];
    // LibGen / library.lol fast mirrors
    const libgenRe = /<a[^>]*href="([^"]*(?:libgen\.li|library\.lol|libgen\.(is|rs|st))[^"]*file\.php[^"]*)"[^>]*>/gi;
    let m;
    while ((m = libgenRe.exec(html))) {
      mirrors.push({ type: 'libgen', url: m[1] });
    }
    // Slow download
    const slowRe = /<a[^>]*href="([^"]*\/slow_download\/[^"]*)"[^>]*>/gi;
    while ((m = slowRe.exec(html))) {
      mirrors.push({ type: 'slow', url: m[1].startsWith('http') ? m[1] : `https://${ANNAS_BASE}${m[1]}` });
    }
    // Fast download (requires login)
    const fastRe = /<a[^>]*href="([^"]*\/fast_download\/[^"]*)"[^>]*>/gi;
    while ((m = fastRe.exec(html))) {
      mirrors.push({ type: 'fast', url: m[1].startsWith('http') ? m[1] : `https://${ANNAS_BASE}${m[1]}` });
    }
    return { mirrors, md5: '' };
  }

  /** Resolve a LibGen file.php → ads.php → get.php chain to direct URL. */
  async resolveLibgenChain(startUrl) {
    try {
      const parsed = new URL(startUrl);
      const baseUrl = `${parsed.protocol}//${parsed.host}`;
      let currentUrl = startUrl;
      for (const step of ['ads.php', 'get.php']) {
        const res = await this.net.fetch(currentUrl, { headers: { referer: baseUrl + '/' }, redirect: 'manual' });
        const html = await res.text().catch(() => '');
        const linkRe = new RegExp(`<a[^>]*href="([^"]*${step}[^"]*)"`, 'i');
        const match = linkRe.exec(html);
        if (!match) throw new Error(`${step} link not found`);
        let next = match[1];
        if (!next.startsWith('http')) next = next.startsWith('/') ? baseUrl + next : baseUrl + '/' + next;
        currentUrl = next;
      }
      return currentUrl; // this is the direct get.php URL
    } catch {
      return startUrl; // fallback
    }
  }

  /** Unified search: API if key configured, else scraping. */
  async search(query, opts = {}) {
    if (this.meta.apiMode) {
      try { return await this.apiSearch(query, opts); } catch (e) {
        this.meta.error = String(e?.message ?? e);
        // fall through to scraping
      }
    }
    return this.scrapeSearch(query, opts);
  }

  /** Unified download info: API if key configured, else scraping. */
  async downloadInfo(md5) {
    if (this.meta.apiMode) {
      try { return await this.apiDownloadInfo(md5); } catch (e) {
        this.meta.error = String(e?.message ?? e);
      }
    }
    return this.scrapeDownloadInfo(md5);
  }

  /** Normalize an API book object to the panel's book shape. */
  normalizeApiBook(b, offset) {
    const md5 = String(b?.md5 ?? '').toLowerCase();
    return {
      id: `annas-${md5.slice(0, 12)}`,
      source: 'annas',
      title: String(b?.title ?? ''),
      author: Array.isArray(b?.author) ? b.author.join(', ') : String(b?.author ?? ''),
      publisher: String(b?.publisher ?? ''),
      year: String(b?.year ?? ''),
      language: String(b?.language ?? ''),
      extension: String(b?.extension ?? '').toLowerCase(),
      filesize: b?.filesize ? `${Math.round(b.filesize / 1024 / 1024 * 10) / 10} MB` : '',
      md5,
      href: `/md5/${md5}`,
      link: `https://${ANNAS_BASE}/md5/${md5}`,
      cover: b?.cover_url ?? `https://${ANNAS_BASE}/covers/${md5.slice(0, 6)}/${md5}-d.jpg`,
      coverUrl: `/api/dsh-zlibrary/cover?u=${encodeURIComponent(b?.cover_url ?? `https://${ANNAS_BASE}/covers/${md5.slice(0, 6)}/${md5}-d.jpg`)}`,
      formats: b?.extension ? [b.extension.toLowerCase()] : [],
    };
  }

  categories() { return []; }
  formatList() { return ['pdf', 'epub', 'mobi', 'azw3', 'djvu', 'fb2']; }
}

class MirrorFailure extends Error {
  constructor(host, detail) {
    super(`${host}: ${detail}`);
    this.host = host;
    this.detail = detail;
  }
}

/* ------------------------------------------------------------------ *
 * Z-Library parsing
 * ------------------------------------------------------------------ */

/** Parse the modern `<z-bookcard ...>` element Z-Library now renders. */
function parseBookCards(html, host) {
  const items = [];
  const re = /<z-bookcard\b([\s\S]*?)(?:\/>|>)/gi;
  let m;
  while ((m = re.exec(html))) {
    const a = attrMap(m[1]);
    const id = a.id || firstMatch(/\/book\/(\d+)/, a.href ?? '');
    if (!id) continue;
    items.push({
      id: String(id),
      href: a.href || `/book/${id}`,
      title: a.title || '',
      author: a.author || '',
      cover: absolute(a.cover ?? a.cover_url ?? a.image ?? '', host),
      publisher: a.publisher || '',
      year: a.year || '',
      language: a.language || '',
      extension: a.extension || a.ext || '',
      filesize: a.filesize || a.size || '',
      rating: a.rating || '',
      isbn: a.isbn || '',
      series: a.series || '',
      source: 'card',
    });
  }
  return items;
}

/** Parse the older `resItemBox` result markup, still served by some mirrors. */
function parseLegacyCards(html, host) {
  const items = [];
  const parts = html.split(/(?=<div[^>]*class="[^"]*resItemBox[^"]*")/i);
  for (const part of parts.slice(1)) {
    const link = part.match(/<a[^>]*href="(\/book\/(\d+)[^"]*)"/i);
    const id = link ? link[2] : '';
    if (!id) continue;
    const title = stripTags(
      firstMatch(/itemprop="name"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i, part) ||
        firstMatch(/<a[^>]*href="\/book\/\d+[^"]*"[^>]*>([\s\S]*?)<\/a>/i, part),
    );
    const author = stripTags(firstMatch(/itemprop="author"[\s\S]*?>([\s\S]*?)<\/(?:a|div|span)>/i, part) || firstMatch(/<a[^>]*href="\/author\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i, part));
    const cover = absolute(
      firstMatch(/<img[^>]*data-src="([^"]+)"/i, part) || firstMatch(/<img[^>]*src="([^"]+)"/i, part),
      host,
    );
    const prop = (key) => stripTags(firstMatch(new RegExp(`property_${key}[\\s\\S]{0,400}?property_value[^>]*>([\\s\\S]*?)</`, 'i'), part));
    const fileLine = firstMatch(/property__file[\s\S]{0,500}?property_value[^>]*>([\s\S]*?)<\/div>/i, part);
    const fileText = stripTags(fileLine);
    const ext = firstMatch(/\b(PDF|EPUB|MOBI|AZW3?|DJVU|FB2|TXT|RTF|DOCX?|CHM|CBR|CBZ)\b/i, fileText);
    const size = firstMatch(/([0-9][0-9.,]*\s*(?:MB|KB|GB|B)\b)/i, fileText);
    const rating = firstMatch(/rating[^0-9]{0,20}([0-9](?:\.[0-9])?)/i, part);
    items.push({
      id,
      href: link[1],
      title,
      author,
      cover,
      publisher: prop('publisher'),
      year: prop('year'),
      language: prop('language'),
      extension: ext || prop('extension'),
      filesize: size || prop('filesize'),
      rating,
      isbn: prop('isbn'),
      series: prop('series'),
      source: 'legacy',
    });
  }
  return items;
}

/** Last resort: any `/book/<id>/<hash>` anchor that carries a title nearby. */
function parseAnchors(html, host) {
  const items = [];
  const seen = new Set();
  const re = /<a[^>]*href="(\/book\/(\d+)\/[^"]*)"[^>]*>([\s\S]{0,300}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const id = m[2];
    if (seen.has(id)) continue;
    seen.add(id);
    const label = stripTags(m[3]);
    if (label.length < 2) continue;
    items.push({
      id,
      href: m[1],
      title: label,
      author: '',
      cover: '',
      publisher: '',
      year: '',
      language: '',
      extension: '',
      filesize: '',
      rating: '',
      isbn: '',
      series: '',
      source: 'anchor',
    });
  }
  return items;
}

/** Search page → normalized book list, trying each markup generation in turn. */
function parseSearch(html, host) {
  let items = parseBookCards(html, host);
  if (items.length === 0) items = parseLegacyCards(html, host);
  if (items.length === 0) items = parseAnchors(html, host);
  const seen = new Set();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
}

/** `<script type="application/ld+json">` payloads, first usable object wins. */
function readLdJson(html) {
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const parsed = JSON.parse(decodeEntities(m[1]).trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of list) {
        if (entry && typeof entry === 'object' && (entry['@type'] === 'Book' || entry.name)) return entry;
      }
    } catch {
      // malformed inline JSON: keep scanning
    }
  }
  return null;
}

/** `property_<key>` rows of a book page → flat string map. */
function parsePropertyRows(html) {
  const out = {};
  const re = /<div[^>]*class="[^"]*bookProperty[^"]*([^"]*)"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi;
  let m;
  while ((m = re.exec(html))) {
    const key = stripTags(m[1]).trim().toLowerCase();
    const value = stripTags(firstMatch(/property_value[^>]*>([\s\S]*?)<\/div>/i, m[2]));
    if (!key) continue;
    out[key] = value;
  }
  // label/value sibling markup used by some mirrors
  const re2 = /<div[^>]*class="[^"]*property_label[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class="[^"]*property_value[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  while ((m = re2.exec(html))) {
    const key = stripTags(m[1]).toLowerCase().replace(/[:\s]+$/g, '');
    const value = stripTags(m[2]);
    if (key && !(key in out)) out[key] = value;
  }
  return out;
}

/** Book page → one full record. */
function parseBookDetail(html, host, requestedHref = '') {
  const ld = readLdJson(html);
  const title =
    (ld && (ld.name ?? ld.alternateName)) ||
    stripTags(firstMatch(/<h1[^>]*itemprop="name"[^>]*>([\s\S]*?)<\/h1>/i, html)) ||
    stripTags(firstMatch(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html)) ||
    stripTags(firstMatch(/<title[^>]*>([\s\S]*?)<\/title>/i, html)).replace(/\s*[-|].*$/, '');

  let authors = [];
  if (ld) {
    const raw = ld.author ?? ld.creator ?? [];
    const list = Array.isArray(raw) ? raw : [raw];
    for (const entry of list) {
      const name = typeof entry === 'string' ? entry : entry?.name ?? '';
      if (name) authors.push(String(name));
    }
  }
  if (authors.length === 0) {
    const re = /<a[^>]*href="\/author\/[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html))) {
      const label = stripTags(m[1]);
      if (label && !authors.includes(label)) authors.push(label);
    }
  }

  const props = parsePropertyRows(html);
  const cover =
    firstMatch(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i, html) ||
    firstMatch(/<img[^>]*(?:class="[^"]*cover|id="cover")[^>]*(?:data-src|src)="([^"]+)"/i, html) ||
    firstMatch(/<img[^>]*(?:data-src|src)="([^"]+)"[^>]*(?:class="[^"]*cover|id="cover")/i, html) ||
    (ld && (Array.isArray(ld.image) ? ld.image[0] : ld.image)) ||
    firstMatch(/<z-bookcard[^>]*cover="([^"]+)"/i, html) ||
    '';

  const bookId = firstMatch(/\/book\/(\d+)/, requestedHref || html) || String(ld?.bookId ?? '');
  const hrefMatch = firstMatch(/href="(\/book\/\d+\/[^"]+)"/i, html);
  const href = requestedHref || hrefMatch;

  const downloadHref = (
    firstMatch(/href="(\/dl\/[^"]+)"/i, html) ||
    firstMatch(/"(\/dl\/[^"]+)"/i, html) ||
    firstMatch(/data-href="(\/dl\/[^"]+)"/i, html) ||
    ''
  ).split('?')[0];

  const pick = (keys) => {
    for (const key of keys) {
      for (const [k, v] of Object.entries(props)) if (k === key && v) return v;
    }
    for (const key of keys) {
      for (const [k, v] of Object.entries(props)) if (k.startsWith(key) && v) return v;
    }
    return '';
  };

  const sizeText = pick(['filesize', 'file size', 'size']) || firstMatch(/([0-9][0-9.,]*\s*(?:MB|KB|GB)\b)/i, html);
  const extText = pick(['extension', 'file format', 'format']) || firstMatch(/\b(PDF|EPUB|MOBI|AZW3?|DJVU|FB2|TXT|RTF|DOCX?)\b/i, sizeText);

  const description =
    stripTags(firstMatch(/<div[^>]*class="[^"]*book-description[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i, html)) ||
    stripTags(firstMatch(/<div[^>]*id="bookDescription"[^>]*>([\s\S]*?)<\/div>/i, html)) ||
    stripTags(firstMatch(/<meta[^>]*name="description"[^>]*content="([^"]+)"/i, html)) ||
    (typeof ld?.description === 'string' ? stripTags(ld.description) : '');

  return {
    id: bookId,
    href: href || (bookId ? `/book/${bookId}` : ''),
    title: String(title ?? '').trim(),
    author: authors.join(', '),
    authors,
    cover: absolute(cover, host),
    publisher: pick(['publisher']) || (typeof ld?.publisher === 'object' ? ld.publisher?.name ?? '' : String(ld?.publisher ?? '')),
    year: pick(['year', 'publication date', 'date']) || String(ld?.datePublished ?? ''),
    language: pick(['language']),
    pages: pick(['pages', 'page count', 'number of pages']),
    isbn: pick(['isbn']),
    filesize: sizeText,
    extension: normalizeExt(extText || extname(href).slice(1) || ''),
    rating: firstMatch(/rating[^0-9]{0,30}([0-9](?:\.[0-9])?)/i, html),
    series: pick(['series']),
    category: pick(['categories', 'category']),
    description: description.slice(0, 4000),
    downloadHref,
    host,
  };
}

/**
 * Download quota probe.
 *
 * Z-Library answers with different shapes across mirrors (a JSON profile, or a
 * human sentence such as "You have downloaded 3 of 10 books today"), so this
 * tries the JSON API first, then scans rendered text, then falls back to the
 * locally counted number of downloads this plugin made today.
 */
function parseQuotaText(text) {
  const flat = String(text ?? '').replace(/\s+/g, ' ');
  const pairs = [
    /(\d+)\s*(?:of|\/|out of)\s*(\d+)\s*books/i,
    /(\d+)\s*(?:of|\/|out of)\s*(\d+)\s*(?:downloads?|files?)/i,
    /books?\s*[:\-]?\s*(\d+)\s*(?:of|\/)\s*(\d+)/i,
    /(\d+)\s*\/\s*(\d+)\s*books/i,
  ];
  for (const pattern of pairs) {
    const m = pattern.exec(flat);
    if (m) return { used: Number(m[1]), limit: Number(m[2]), source: 'server' };
  }
  const left = /(\d+)\s*(?:downloads?|books?)\s*(?:left|remaining|available)/i.exec(flat);
  if (left) {
    const remaining = Number(left[1]);
    const limit = /(\d+)\s*(?:downloads?|books?)\s*(?:per|a)\s*day/i.exec(flat);
    return { used: limit ? Math.max(0, Number(limit[1]) - remaining) : 0, limit: limit ? Number(limit[1]) : 0, source: 'server', remaining };
  }
  const daily = /daily\s+limit[:\-]?\s*(\d+)/i.exec(flat);
  if (daily) return { used: 0, limit: Number(daily[1]), source: 'server' };
  return null;
}

function walkQuotaJson(value, path = '') {
  const found = {};
  if (!value || typeof value !== 'object') return found;
  for (const [key, child] of Object.entries(value)) {
    const next = path ? `${path}.${key}` : key;
    if (typeof child === 'number' && Number.isFinite(child)) {
      const lower = key.toLowerCase();
      if (/download/i.test(lower)) {
        if (/(limit|max|allow|total|of)/i.test(lower)) found.limit = child;
        else if (/(used|today|count|current)/i.test(lower)) found.used = child;
      }
      if (found.used !== undefined && found.limit !== undefined) return found;
    } else if (child && typeof child === 'object') {
      Object.assign(found, walkQuotaJson(child, next));
      if (found.used !== undefined && found.limit !== undefined) return found;
    }
  }
  return found;
}

/* ------------------------------------------------------------------ *
 * runtime: store + net + mirrors + the request helpers
 * ------------------------------------------------------------------ */

function createRuntime(stateFile) {
  const store = new Store(stateFile);
  const net = new Net(store);
  const mirrors = new Mirrors(store, net);
  const catalog = new Catalog(join(dirname(stateFile), 'index', 'treasure-chest.json'), net);
  const annas = new AnnasArchive(join(dirname(stateFile), 'index', 'annas-archive.json'), net);
  /** Download jobs, keyed by id; progress lives in memory, results persist. */
  const jobs = new Map();

  const jar = () => {
    const account = store.current;
    return new Jar(account?.cookies);
  };

  const persistAccount = (account, jarRef) => {
    if (account && jarRef.touched) {
      account.cookies = { ...jarRef.cookies };
      account.lastUsedAt = Date.now();
      store.save();
    }
  };

  function challengeCheck(html) {
    return /just a moment|attention required|cf-browser-verification|checking your browser|verify you are human/i.test(
      String(html).slice(0, 8000),
    );
  }

  /**
   * GET/POST against the mirror pool with failover. Text responses are scanned
   * for an anti-bot challenge page: that is treated as a dead mirror so the
   * next one gets the try.
   */
  async function requestText(pathname, options = {}) {
    const hosts = mirrors.order().slice(0, Math.max(3, options.hostLimit ?? 5));
    const failures = [];
    const sessionJar = options.jar ?? jar();
    for (const host of hosts) {
      const url = /^https?:\/\//i.test(pathname) ? pathname : `https://${host}${pathname}`;
      try {
        const res = await net.fetch(url, {
          method: options.method ?? 'GET',
          body: options.body,
          headers: {
            cookie: sessionJar.header(),
            referer: `https://${host}/`,
            ...(options.headers ?? {}),
          },
          redirect: options.redirect ?? 'follow',
        });
        sessionJar.absorb(res.headers);
        if (res.status >= 500 || res.status === 429) {
          mirrors.mark(host, false, { status: res.status, note: `HTTP ${res.status}` });
          failures.push(`${host}: HTTP ${res.status}`);
          continue;
        }
        const text = await res.text();
        if (challengeCheck(text)) {
          mirrors.mark(host, false, { status: res.status, note: 'challenge page' });
          failures.push(`${host}: anti-bot challenge`);
          continue;
        }
        mirrors.setActive(host);
        mirrors.mark(host, true, { status: res.status, note: '' });
        persistAccount(options.jar ? null : store.current, sessionJar);
        return { text, host, status: res.status, headers: res.headers, url: res.url };
      } catch (error) {
        const note = String(error?.cause?.code ?? error?.name ?? error?.message ?? 'error');
        mirrors.mark(host, false, { status: 0, note });
        failures.push(`${host}: ${note}`);
      }
    }
    store.data.lastError = failures.join(' | ');
    store.save();
    throw new MirrorFailure(hosts.join(','), `no mirror answered: ${failures.join(' | ')}`);
  }

  /** Form POST (login) with failover, returning the raw text answer. */
  async function postForm(pathname, params, headers = {}) {
    const { __jar, ...fields } = params;
    return requestText(pathname, {
      method: 'POST',
      body: new URLSearchParams(fields).toString(),
      headers: {
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'x-requested-with': 'XMLHttpRequest',
        accept: 'application/json, text/javascript, */*; q=0.01',
        ...headers,
      },
      jar: __jar,
    });
  }

  /* ---------------- search ---------------- */

  async function search(query, { page = 1, language = '', extension = '', sort = '' } = {}) {
    const parts = new URLSearchParams();
    if (page > 1) parts.set('page', String(page));
    if (language) parts.set('languages[]', language);
    if (extension) parts.set('extensions[]', extension);
    if (sort) parts.set('sort', sort);
    const suffix = parts.toString() ? `?${parts.toString()}` : '';
    const started = Date.now();
    const { text, host } = await requestText(`/s/${encodeURIComponent(query.trim())}${suffix}`);
    const books = parseSearch(text, host).map((book) => ({
      ...book,
      cover: book.cover.startsWith('//') ? `https:${book.cover}` : book.cover,
      coverUrl: book.cover ? `${ROUTE_PREFIX}/cover?u=${encodeURIComponent(book.cover)}` : '',
      mirror: host,
    }));
    const hasMore = /class="[^"]*nextPage|rel="next"|>\s*Next\s*</i.test(text);
    return { query: query.trim(), page, books, count: books.length, hasMore, ms: Date.now() - started, host, parser: books[0]?.source ?? 'none' };
  }

  /* ---------------- book detail ---------------- */

  async function book(hrefOrId) {
    const href = String(hrefOrId ?? '').trim();
    if (!href) throw new Error('missing book id');
    const { text, host } = await requestText(href.startsWith('http') ? href : href.startsWith('/') ? href : `/book/${href}`);
    const record = parseBookDetail(text, host, href.startsWith('/') ? href : '');
    if (record.downloadHref) record.downloadHref = record.downloadHref.split('?')[0] ?? record.downloadHref;
    record.coverUrl = record.cover ? `${ROUTE_PREFIX}/cover?u=${encodeURIComponent(record.cover)}` : '';
    return record;
  }

  /* ---------------- quota ---------------- */

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  /** Local counter for mirrors that never report a number. */
  function localQuota() {
    const q = store.data.quota;
    if (q.day !== today()) {
      store.data.quota = { used: 0, limit: q.limit ?? 0, source: 'local', checkedAt: 0, day: today() };
    }
    return store.data.quota;
  }

  function bumpLocalQuota() {
    const q = localQuota();
    q.used = Number(q.used ?? 0) + 1;
    if (!q.limit) q.source = 'local';
    q.checkedAt = Date.now();
    store.save();
  }

  async function refreshQuota() {
    const account = store.current;
    if (!account) {
      store.data.quota = { used: 0, limit: 0, source: 'anonymous', checkedAt: Date.now(), day: today() };
      store.save();
      return store.data.quota;
    }
    const attempts = ['/eapi/user/profile', '/user/profile', '/'];
    for (const path of attempts) {
      try {
        const { text } = await requestText(path, { hostLimit: 3 });
        let parsed = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
        if (parsed) {
          const found = walkQuotaJson(parsed);
          if (found.limit || found.used) {
            store.data.quota = {
              used: Number(found.used ?? 0),
              limit: Number(found.limit ?? 0),
              source: 'api',
              checkedAt: Date.now(),
              day: today(),
            };
            store.save();
            return store.data.quota;
          }
        }
        const fromText = parseQuotaText(text);
        if (fromText) {
          const local = localQuota();
          store.data.quota = {
            used: Number(fromText.used ?? local.used ?? 0),
            limit: Number(fromText.limit ?? local.limit ?? 0),
            source: fromText.source,
            checkedAt: Date.now(),
            day: today(),
          };
          if (typeof fromText.remaining === 'number' && store.data.quota.limit) {
            store.data.quota.used = Math.max(0, store.data.quota.limit - fromText.remaining);
          }
          store.save();
          return store.data.quota;
        }
      } catch {
        // try the next source
      }
    }
    const q = localQuota();
    q.checkedAt = Date.now();
    store.save();
    return q;
  }

  /* ---------------- accounts ---------------- */

  async function login(email, password) {
    const sessionJar = new Jar({});
    const params = {
      isModal: 'false',
      email: String(email ?? '').trim(),
      password: String(password ?? ''),
      site_mode: 'books',
      register: '',
      gg_json_mode: '1',
      __jar: sessionJar,
    };
    const { text, host } = await postForm('/rpc.php', params);
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const user = parsed?.response?.user ?? parsed?.user ?? null;
    const rawErrors = parsed?.errors ?? parsed?.error ?? null;
    const errors = Array.isArray(rawErrors)
      ? rawErrors.map((e) => (typeof e === 'string' ? e : e?.message ?? JSON.stringify(e))).join('; ')
      : typeof rawErrors === 'string'
        ? rawErrors
        : '';
    if (!user && !sessionJar.cookies.remix_userid) {
      const detail = errors || (parsed ? 'login rejected' : `unexpected answer: ${stripTags(text).slice(0, 160) || 'empty response'}`);
      store.data.lastError = detail;
      store.save();
      throw new Error(detail);
    }
    const resolvedEmail = String(user?.email ?? email).trim();
    const id = resolvedEmail.toLowerCase();
    const existing = store.data.accounts.find((a) => a.id === id);
    const account = existing ?? { id, email: resolvedEmail, cookies: {}, createdAt: Date.now(), lastUsedAt: Date.now() };
    account.cookies = { ...sessionJar.cookies };
    account.email = resolvedEmail;
    account.lastUsedAt = Date.now();
    if (!existing) store.data.accounts.push(account);
    store.data.currentAccountId = id;
    store.data.activeHost = host;
    store.data.lastError = '';
    store.save();
    await refreshQuota().catch(() => {});
    return { id, email: resolvedEmail, host };
  }

  function switchAccount(id) {
    const account = store.data.accounts.find((a) => a.id === id);
    if (!account) throw new Error(`unknown account: ${id}`);
    store.data.currentAccountId = account.id;
    account.lastUsedAt = Date.now();
    store.save();
    void refreshQuota().catch(() => {});
    return account.email;
  }

  function forgetAccount(id) {
    store.data.accounts = store.data.accounts.filter((a) => a.id !== id);
    if (store.data.currentAccountId === id) store.data.currentAccountId = store.data.accounts[0]?.id ?? '';
    store.save();
    return { accounts: store.data.accounts.map((a) => ({ id: a.id, email: a.email })) };
  }

  async function logout(remote = true) {
    if (remote && store.current) {
      try {
        await requestText('/logout', { hostLimit: 2 });
      } catch {
        // the local session is dropped regardless
      }
    }
    const account = store.current;
    if (account) {
      account.cookies = {};
      account.loggedOutAt = Date.now();
    }
    store.data.quota = { used: 0, limit: 0, source: 'anonymous', checkedAt: Date.now(), day: today() };
    store.save();
    return { loggedOut: true };
  }

  /* ---------------- downloads ---------------- */

  function publishJob(job) {
    const list = store.data.downloads;
    const index = list.findIndex((d) => d.id === job.id);
    const record = {
      id: job.id,
      title: job.title,
      author: job.author,
      extension: job.extension,
      status: job.status,
      bytes: job.bytes,
      total: job.total,
      file: job.file,
      error: job.error,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    };
    if (index >= 0) list[index] = record;
    else list.unshift(record);
    store.data.downloads = list.slice(0, KEEP_DOWNLOADS);
    return record;
  }

  async function startDownload(request) {
    const bookHref = String(request.href ?? '').trim();
    const bookId = String(request.id ?? '').trim();
    if (!bookHref && !bookId) throw new Error('missing book reference');

    // resolve the record when the client did not already carry a /dl/ href
    let record = request.downloadHref ? { ...request, downloadHref: request.downloadHref } : null;
    if (!record) {
      try {
        record = await book(bookHref || bookId);
      } catch (error) {
        record = null;
      }
    }
    const downloadHref = record?.downloadHref || `/dl/${record?.id ?? bookId}`;

    const job = {
      id: `dl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title: record?.title || request.title || 'book',
      author: record?.author || request.author || '',
      extension: normalizeExt(record?.extension || request.extension || extname(downloadHref).slice(1)),
      status: 'running',
      bytes: 0,
      total: 0,
      file: '',
      error: '',
      startedAt: Date.now(),
      finishedAt: 0,
    };
    jobs.set(job.id, job);
    publishJob(job);
    store.save();

    // fire and forget: the client polls /downloads for progress
    void runDownload(job, downloadHref).catch((error) => {
      job.status = 'failed';
      job.error = String(error?.message ?? error);
      job.finishedAt = Date.now();
      publishJob(job);
      store.save();
      jobs.delete(job.id);
    });

    return job;
  }

  async function runDownload(job, downloadHref) {
    const dir = String(store.data.settings.downloadDir ?? defaultDownloadDir()).trim() || defaultDownloadDir();
    await mkdir(dir, { recursive: true });

    const hosts = mirrors.order().slice(0, 4);
    const sessionJar = jar();
    let lastError = '';
    for (const host of hosts) {
      const url = downloadHref.startsWith('http') ? downloadHref : `https://${host}${downloadHref}`;
      try {
        const res = await net.fetch(url, {
          headers: {
            cookie: sessionJar.header(),
            referer: `https://${host}/`,
            accept: '*/*',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(300000),
        });
        sessionJar.absorb(res.headers);
        persistAccount(store.current, sessionJar);

        if (res.status >= 500) {
          mirrors.mark(host, false, { status: res.status, note: `HTTP ${res.status}` });
          lastError = `HTTP ${res.status}`;
          continue;
        }
        const contentType = String(res.headers.get('content-type') ?? '');
        if (!res.ok || contentType.includes('text/html') || contentType.includes('application/xhtml')) {
          const text = await res.text().catch(() => '');
          if (challengeCheck(text)) {
            mirrors.mark(host, false, { status: res.status, note: 'challenge page' });
            lastError = 'anti-bot challenge page';
            continue;
          }
          const snippet = stripTags(text).slice(0, 300);
          const denied = /daily limit|limit reached|not enough|you have already|sign in|log ?in/i.test(snippet);
          job.status = 'failed';
          job.error = denied
            ? `download refused by ${host}: ${snippet || 'session or daily limit'}`
            : `unexpected answer from ${host}: ${snippet || `HTTP ${res.status}`}`;
          job.finishedAt = Date.now();
          publishJob(job);
          store.save();
          jobs.delete(job.id);
          if (denied) void refreshQuota().catch(() => {});
          return;
        }
        if (!res.body) {
          lastError = 'empty body';
          continue;
        }

        const lengthHeader = Number(res.headers.get('content-length') ?? 0);
        const disposition = String(res.headers.get('content-disposition') ?? '');
        const suggested = firstMatch(/filename\*?=(?:UTF-8''|")?([^";]+)/i, disposition);
        const suggestedExt = suggested ? extname(suggested).replace('.', '') : '';
        const extension = normalizeExt(suggestedExt || job.extension);
        job.extension = extension;
        job.total = Number.isFinite(lengthHeader) ? lengthHeader : 0;

        const base = safeName([job.author, job.title].filter(Boolean).join(' - '), 'zlibrary-book');
        const target = await uniqueFilePath(dir, base, `.${extension}`);
        job.file = target;
        const tempPath = `${target}.part`;
        const handle = await open(tempPath, 'w');
        const stream = handle.createWriteStream();
        let bytes = 0;
        let lastTick = 0;
        try {
          for await (const chunk of res.body) {
            const piece = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk);
            bytes += piece.length;
            job.bytes = bytes;
            const now = Date.now();
            if (now - lastTick > 200) {
              lastTick = now;
              publishJob(job);
            }
            if (!stream.write(piece)) await new Promise((resolve) => stream.once('drain', resolve));
          }
        } finally {
          await new Promise((resolve) => stream.end(resolve));
          await handle.close();
        }
        await rename(tempPath, target);

        job.status = 'done';
        job.bytes = bytes;
        job.finishedAt = Date.now();
        publishJob(job);
        bumpLocalQuota();
        mirrors.setActive(host);
        void refreshQuota().catch(() => {});
        jobs.delete(job.id);
        return;
      } catch (error) {
        lastError = String(error?.cause?.code ?? error?.name ?? error?.message ?? 'error');
        mirrors.mark(host, false, { status: 0, note: lastError });
      }
    }
    job.status = 'failed';
    job.error = `no mirror produced the file: ${lastError}`;
    job.finishedAt = Date.now();
    publishJob(job);
    store.save();
    jobs.delete(job.id);
  }

  function downloadView() {
    const running = [...jobs.values()].map((job) => ({
      id: job.id,
      title: job.title,
      author: job.author,
      extension: job.extension,
      status: job.status,
      bytes: job.bytes,
      total: job.total,
      file: job.file,
      error: job.error,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    }));
    const history = store.data.downloads.filter((d) => !running.some((r) => r.id === d.id));
    return [...running, ...history].slice(0, KEEP_DOWNLOADS);
  }

  /* ---------------- cover proxy ---------------- */

  function coverAllowed(raw) {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
      const host = url.hostname;
      if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return false;
      if (store.data.mirrors.some((m) => host === m.host || host.endsWith(`.${m.host}`))) return true;
      return COVER_HOST_PATTERN.test(host);
    } catch {
      return false;
    }
  }

  /* ---------------- public view ---------------- */

  function snapshot() {
    const account = store.current;
    return {
      activeHost: store.data.activeHost,
      mirrors: store.data.mirrors.map((m) => ({ host: m.host, ok: m.ok, ms: m.ms, status: m.status, checkedAt: m.checkedAt, note: m.note ?? '' })),
      account: account
        ? {
            id: account.id,
            email: account.email,
            hasSession: Object.keys(account.cookies ?? {}).length > 0,
            lastUsedAt: account.lastUsedAt ?? 0,
          }
        : null,
      accounts: store.data.accounts.map((a) => ({
        id: a.id,
        email: a.email,
        hasSession: Object.keys(a.cookies ?? {}).length > 0,
        lastUsedAt: a.lastUsedAt ?? 0,
        current: a.id === store.data.currentAccountId,
      })),
      quota: store.data.quota,
      settings: {
        downloadDir: store.data.settings.downloadDir,
        proxy: store.data.settings.proxy,
        timeoutMs: store.data.settings.timeoutMs,
      },
      downloads: downloadView(),
      catalog: catalog.status(),
      annas: annas.status(),
      lastError: store.data.lastError ?? '',
    };
  }

  return {
    store,
    net,
    mirrors,
    catalog,
    annas,
    jar,
    login,
    logout,
    switchAccount,
    forgetAccount,
    search,
    book,
    refreshQuota,
    startDownload,
    downloadView,
    snapshot,
    coverAllowed,
    init: () => store.init(),
    requestText,
    localQuota,
  };
}

/* ------------------------------------------------------------------ *
 * routes
 * ------------------------------------------------------------------ */

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

function writeJson(res, status, body) {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(body));
}

/** Loopback-only fence: these routes can download files and hold sessions. */
function isLoopback(req) {
  const address = String(req.socket?.remoteAddress ?? '');
  return address === '' || address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

async function readJsonBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      req.destroy();
      return null;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function routes(runtime) {
  const handle = async (req, res, method, action) => {
    if (!isLoopback(req)) return writeJson(res, 403, { error: 'forbidden: loopback only' });
    if (req.method !== method) return writeJson(res, 405, { error: `method not allowed: ${req.method}` });
    try {
      await runtime.init();
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
      const body = method === 'POST' ? ((await readJsonBody(req)) ?? {}) : {};
      const result = await action({ query, body });
      if (res.writableEnded) return;
      writeJson(res, 200, result ?? { ok: true });
    } catch (error) {
      const message = String(error?.message ?? error);
      if (!res.writableEnded) writeJson(res, 500, { error: message });
    }
  };

  return [
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/state`,
      handler: (req, res) => handle(req, res, 'GET', () => runtime.snapshot()),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/search`,
      handler: (req, res) =>
        handle(req, res, 'GET', ({ query }) =>
          runtime.search(query.get('q') ?? '', {
            page: Number(query.get('page') ?? 1) || 1,
            language: query.get('lang') ?? '',
            extension: query.get('ext') ?? '',
            sort: query.get('sort') ?? '',
          }),
        ),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/book`,
      handler: (req, res) =>
        handle(req, res, 'GET', async ({ query }) => {
          const record = await runtime.book(query.get('href') || query.get('id') || '');
          const quota = record ? await runtime.refreshQuota().catch(() => runtime.store.data.quota) : null;
          return { book: record, quota };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/quota`,
      handler: (req, res) => handle(req, res, 'GET', async () => ({ quota: await runtime.refreshQuota() })),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/catalog`,
      handler: (req, res) =>
        handle(req, res, 'GET', async ({ query }) => {
          await runtime.catalog.load();
          const started = Date.now();
          const result = runtime.catalog.search(query.get('q') ?? '', {
            category: query.get('category') ?? '',
            format: query.get('format') ?? '',
            page: Number(query.get('page') ?? 1) || 1,
          });
          return {
            query: (query.get('q') ?? '').trim(),
            page: result.page,
            books: result.books,
            count: result.count,
            total: result.total,
            hasMore: result.hasMore,
            ms: Date.now() - started,
            host: 'ebook-treasure-chest',
            parser: 'index',
            catalog: runtime.catalog.status(),
          };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/catalog/status`,
      handler: (req, res) =>
        handle(req, res, 'GET', async () => {
          await runtime.catalog.load();
          return {
            catalog: runtime.catalog.status(),
            categories: runtime.catalog.categories(),
            formats: runtime.catalog.formatList(),
          };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/catalog/refresh`,
      handler: (req, res) =>
        handle(req, res, 'POST', async () => {
          const meta = await runtime.catalog.refresh({ force: true, revalidate: false });
          return {
            catalog: meta,
            categories: runtime.catalog.categories(),
            formats: runtime.catalog.formatList(),
          };
        }),
    },
    /* ---- Anna's Archive routes ---- */
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/annas`,
      handler: (req, res) =>
        handle(req, res, 'GET', async ({ query }) => {
          await runtime.annas.load();
          const started = Date.now();
          const result = await runtime.annas.search(query.get('q') ?? '', {
            page: Number(query.get('page') ?? 1) || 1,
          });
          return {
            query: (query.get('q') ?? '').trim(),
            page: result.page,
            books: result.books,
            count: result.count,
            total: result.total,
            hasMore: result.hasMore,
            ms: Date.now() - started,
            host: 'annas-archive',
            parser: runtime.annas.meta.apiMode ? 'api' : 'scrape',
            annas: runtime.annas.status(),
          };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/annas/status`,
      handler: (req, res) =>
        handle(req, res, 'GET', async () => {
          await runtime.annas.load();
          return { annas: runtime.annas.status(), formats: runtime.annas.formatList() };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/annas/credentials`,
      handler: (req, res) =>
        handle(req, res, 'POST', async ({ body }) => {
          const meta = await runtime.annas.setCredentials({
            apiKey: body.apiKey ?? '',
            email: body.email ?? '',
            password: body.password ?? '',
          });
          return { annas: meta };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/annas/login`,
      handler: (req, res) =>
        handle(req, res, 'POST', async () => {
          const meta = await runtime.annas.signIn();
          return { annas: meta };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/annas/forget`,
      handler: (req, res) =>
        handle(req, res, 'POST', async () => {
          const meta = await runtime.annas.forget();
          return { annas: meta };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/login`,
      handler: (req, res) =>
        handle(req, res, 'POST', async ({ body }) => {
          const email = String(body.email ?? '');
          const password = String(body.password ?? '');
          if (!email || !password) throw new Error('email and password are required');
          await runtime.login(email, password);
          return runtime.snapshot();
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/logout`,
      handler: (req, res) =>
        handle(req, res, 'POST', async ({ body }) => {
          await runtime.logout(body.remote !== false);
          return runtime.snapshot();
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/switch`,
      handler: (req, res) =>
        handle(req, res, 'POST', ({ body }) => {
          runtime.switchAccount(String(body.id ?? ''));
          return runtime.snapshot();
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/forget`,
      handler: (req, res) =>
        handle(req, res, 'POST', ({ body }) => {
          runtime.forgetAccount(String(body.id ?? ''));
          return runtime.snapshot();
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/download`,
      handler: (req, res) =>
        handle(req, res, 'POST', async ({ body }) => {
          const job = await runtime.startDownload({
            id: body.id ?? '',
            href: body.href ?? '',
            title: body.title ?? '',
            author: body.author ?? '',
            extension: body.extension ?? '',
            downloadHref: body.downloadHref ?? '',
          });
          return { job, downloads: runtime.downloadView() };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/downloads`,
      handler: (req, res) => handle(req, res, 'GET', () => ({ downloads: runtime.downloadView(), quota: runtime.store.data.quota })),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/downloads/clear`,
      handler: (req, res) =>
        handle(req, res, 'POST', () => {
          runtime.store.data.downloads = [];
          runtime.store.save();
          return runtime.snapshot();
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/mirrors/check`,
      handler: (req, res) =>
        handle(req, res, 'POST', async () => {
          const results = await runtime.mirrors.checkAll(runtime.jar());
          return { results: results.sort((a, b) => Number(b.ok) - Number(a.ok) || a.ms - b.ms), ...runtime.snapshot() };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/mirrors/select`,
      handler: (req, res) =>
        handle(req, res, 'POST', async ({ body }) => {
          const host = String(body.host ?? '').trim().toLowerCase();
          if (!host) throw new Error('missing host');
          runtime.mirrors.setActive(host);
          await runtime.refreshQuota().catch(() => {});
          return runtime.snapshot();
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/mirrors/add`,
      handler: (req, res) =>
        handle(req, res, 'POST', async ({ body }) => {
          const raw = String(body.host ?? '').trim();
          if (!raw) throw new Error('missing host');
          const host = raw.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
          if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) throw new Error(`not a host name: ${raw}`);
          if (!runtime.store.data.mirrors.some((m) => m.host === host)) {
            runtime.store.data.mirrors.push({ host, ok: null, ms: 0, status: 0, checkedAt: 0, note: '' });
          }
          const probe = await runtime.mirrors.probe(host, runtime.jar());
          if (probe.ok) runtime.mirrors.setActive(host);
          runtime.store.save();
          return { probe, ...runtime.snapshot() };
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/mirrors/remove`,
      handler: (req, res) =>
        handle(req, res, 'POST', ({ body }) => {
          const host = String(body.host ?? '').trim().toLowerCase();
          runtime.store.data.mirrors = runtime.store.data.mirrors.filter((m) => m.host !== host);
          if (runtime.store.data.activeHost === host) runtime.store.data.activeHost = runtime.store.data.mirrors[0]?.host ?? '';
          runtime.store.save();
          return runtime.snapshot();
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/settings`,
      handler: (req, res) =>
        handle(req, res, 'POST', ({ body }) => {
          const settings = runtime.store.data.settings;
          if (typeof body.downloadDir === 'string') {
            const dir = body.downloadDir.trim();
            if (dir) settings.downloadDir = dir;
          }
          if (typeof body.proxy === 'string') {
            const proxy = body.proxy.trim();
            if (proxy && !/^(https?|socks[45]?):\/\//i.test(proxy)) throw new Error(`proxy must start with http:// https:// or socks://, got: ${proxy}`);
            settings.proxy = proxy;
          }
          if (typeof body.timeoutMs === 'number' && body.timeoutMs >= 3000 && body.timeoutMs <= 120000) settings.timeoutMs = Math.round(body.timeoutMs);
          if (typeof body.activeHost === 'string' && body.activeHost.trim()) runtime.store.data.activeHost = body.activeHost.trim().toLowerCase();
          runtime.store.save();
          return runtime.snapshot();
        }),
    },
    {
      kind: 'exact',
      path: `${ROUTE_PREFIX}/directory`,
      handler: (req, res) =>
        handle(req, res, 'POST', async ({ body }) => {
          const dir = String(body.dir ?? '').trim();
          if (!dir) throw new Error('missing directory');
          await mkdir(dir, { recursive: true });
          const info = await stat(dir);
          return { dir, isDirectory: info.isDirectory() };
        }),
    },
    {
      kind: 'prefix',
      path: `${ROUTE_PREFIX}/cover`,
      handler: async (req, res) => {
        if (!isLoopback(req)) return writeJson(res, 403, { error: 'forbidden: loopback only' });
        try {
          await runtime.init();
          const target = new URL(req.url ?? '/', 'http://localhost').searchParams.get('u') ?? '';
          if (!runtime.coverAllowed(target)) return writeJson(res, 400, { error: 'cover host not allowed' });
          const upstream = await runtime.net.fetch(target, { headers: { accept: 'image/avif,image/webp,image/*,*/*;q=0.8', referer: new URL(target).origin + '/' }, redirect: 'follow' });
          const contentType = String(upstream.headers.get('content-type') ?? '');
          if (!upstream.ok || !contentType.startsWith('image/')) {
            if (!res.writableEnded) writeJson(res, 502, { error: `upstream ${upstream.status} ${contentType || 'no content type'}` });
            return;
          }
          res.writeHead(200, {
            'content-type': contentType,
            'cache-control': 'public, max-age=86400',
            'referrer-policy': 'no-referrer',
          });
          for await (const chunk of upstream.body ?? []) res.write(chunk);
          res.end();
        } catch (error) {
          if (!res.writableEnded) writeJson(res, 502, { error: String(error?.message ?? error) });
        }
      },
    },
  ];
}

/* ------------------------------------------------------------------ *
 * test seam: pure helpers exercised by tests/parsers.mjs
 * ------------------------------------------------------------------ */

export const __test = {
  AnnasArchive,
  Catalog,
  parseSearch,
  parseBookDetail,
  parseQuotaText,
  walkQuotaJson,
  safeName,
  normalizeExt,
  stripTags,
  attrMap,
  defaultState,
  createRuntime,
  routes,
};

/* ------------------------------------------------------------------ *
 * plugin entry
 * ------------------------------------------------------------------ */

export function apply(ctx, config) {
  if (config?.enabled === false) return;

  const dshHome = config?.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh');
  const stateFile = join(dshHome, 'zlibrary', 'state.json');
  const runtime = createRuntime(stateFile);
  const warn = (error) => {
    try {
      ctx.logger?.warn?.(error);
    } catch {
      console.warn('[dsh-zlibrary]', error);
    }
  };

  ctx.effect(() => {
    const disposers = routes(runtime).map((route) => ctx.webServer.register(route));
    return () => {
      for (const dispose of disposers) dispose();
    };
  }, 'zlibrary: routes');

  // warm the store and pick a live mirror without delaying boot
  runtime
    .init()
    .then(() => runtime.mirrors.checkAll(runtime.jar()))
    .then(async () => {
      if (runtime.store.current) await runtime.refreshQuota();
    })
    .catch(warn);

  // the treasure-chest index is a plain file download: warm it so the first
  // search is instant, and keep working from the cache afterwards
  runtime
    .init()
    .then(() => runtime.catalog.load())
    .then((meta) => {
      if (meta?.error) warn(`zlibrary: treasure-chest index: ${meta.error}`);
    })
    .catch(warn);

  // warm Anna's Archive config/session
  runtime
    .init()
    .then(() => runtime.annas.load())
    .catch(warn);
}
