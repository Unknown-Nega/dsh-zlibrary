/**
 * Offline test run for dsh-zlibrary.
 *
 * Two halves:
 *  1. the host parsers, against synthetic Z-Library markup (both the modern
 *     `<z-bookcard>` generation and the older `resItemBox` one);
 *  2. the browser half, loaded through a fake `window.__ModuleLoader__` and a
 *     stub React that implements hooks, then rendered by walking the element
 *     tree so every component body actually executes.
 *
 * Run: node tests/run.mjs
 */

import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

// react is only used to prove the real module id resolves; rendering uses the stub
const require_ = createRequire('C:/Users/29091/.dsh/profiles/desktop/node_modules/x.js');
assert.equal(typeof require_('react').createElement, 'function');

let passed = 0;
function check(label, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.log('  FAIL ' + label + '\n       ' + (error?.message ?? error));
    process.exitCode = 1;
  }
}

/* ------------------------------------------------------------------ *
 * 1. host parsers
 * ------------------------------------------------------------------ */

const { __test } = await import('../lib/index.js');
const { parseSearch, parseBookDetail, parseQuotaText, walkQuotaJson, safeName, normalizeExt, defaultState } = __test;

const CARD_HTML = `
<div class="searchResultBox">
<z-bookcard id="2732395" isbn="9780132350884" href="/book/2732395/9780132350884"
  title="Clean Code: A Handbook of Agile Software Craftsmanship" author="Robert C. Martin"
  cover="/covers/2732395.jpg" publisher="Prentice Hall" year="2008" language="English"
  extension="pdf" filesize="3.59MB" rating="4.4" quality="5"></z-bookcard>
<z-bookcard id="18777" href="/book/18777/abc" title="SICP &amp; Structure" author="Abelson &amp; Sussman"
  cover="https://covers.example.org/18777.jpg" year="1985" language="English" extension="djvu" filesize="12.4MB" />
</div>`;

const LEGACY_HTML = `
<div id="searchResultBox">
  <div class="resItemBox resItemBoxBooks">
    <div class="cover"><img data-src="/covers/123.jpg" src="/img/placeholder.png"></div>
    <h3 itemprop="name"><a href="/book/123/abcdef">The Pragmatic Programmer</a></h3>
    <div class="authors"><span itemprop="author"><a href="/author/Andrew-Hunt">Andrew Hunt</a></span></div>
    <div class="bookProperty property_year"><div class="property_label">Year:</div><div class="property_value">1999</div></div>
    <div class="bookProperty property_language"><div class="property_label">Language:</div><div class="property_value">English</div></div>
    <div class="bookProperty property__file"><div class="property_label">File:</div><div class="property_value">PDF, 4.28 MB</div></div>
  </div>
</div>`;

const DETAIL_HTML = `<!doctype html><html><head>
<meta property="og:image" content="https://covers.example.org/123.jpg">
<script type="application/ld+json">{"@context":"http://schema.org","@type":"Book","name":"Design Patterns",
"author":[{"@type":"Person","name":"Erich Gamma"},{"@type":"Person","name":"Richard Helm"}],
"isbn":"9780201633610","datePublished":"1994","publisher":"Addison-Wesley","numberOfPages":"395","inLanguage":"English"}</script>
</head><body>
<h1 itemprop="name">Design Patterns</h1>
<a class="btn btn-primary dlButton addDownloadedBook" href="/dl/123/abc123?send=1">Download</a>
<div class="bookProperty property_pages"><div class="property_label">Pages:</div><div class="property_value">395</div></div>
<div class="bookProperty property_isbn"><div class="property_label">ISBN:</div><div class="property_value">9780201633610</div></div>
<div class="book-description"><div>Elements of reusable object-oriented software. &amp; patterns.</div></div>
</body></html>`;

console.log('\nhost parsers');

check('parses <z-bookcard> search results', () => {
  const books = parseSearch(CARD_HTML, 'z-lib.fm');
  assert.equal(books.length, 2);
  const first = books[0];
  assert.equal(first.id, '2732395');
  assert.equal(first.title, 'Clean Code: A Handbook of Agile Software Craftsmanship');
  assert.equal(first.author, 'Robert C. Martin');
  assert.equal(first.extension, 'pdf');
  assert.equal(first.filesize, '3.59MB');
  assert.equal(first.year, '2008');
  assert.equal(first.cover, 'https://z-lib.fm/covers/2732395.jpg');
  assert.equal(first.href, '/book/2732395/9780132350884');
  const second = books[1];
  assert.equal(second.title, 'SICP & Structure', 'entities decoded in titles');
  assert.equal(second.author, 'Abelson & Sussman');
  assert.equal(second.cover, 'https://covers.example.org/18777.jpg');
});

check('falls back to legacy resItemBox markup', () => {
  const books = parseSearch(LEGACY_HTML, 'z-lib.fm');
  assert.equal(books.length, 1);
  const book = books[0];
  assert.equal(book.id, '123');
  assert.equal(book.title, 'The Pragmatic Programmer');
  assert.equal(book.author, 'Andrew Hunt');
  assert.equal(book.year, '1999');
  assert.equal(book.language, 'English');
  assert.equal(book.extension, 'PDF');
  assert.equal(book.filesize, '4.28 MB');
  assert.equal(book.cover, 'https://z-lib.fm/covers/123.jpg');
});

check('last-resort anchor parsing', () => {
  const books = parseSearch('<a href="/book/9/z9">Some Book</a>', 'z-lib.fm');
  assert.equal(books.length, 1);
  assert.equal(books[0].title, 'Some Book');
  assert.equal(books[0].source, 'anchor');
});

check('parses the book page with ld+json, properties and download link', () => {
  const record = parseBookDetail(DETAIL_HTML, 'z-lib.fm', '/book/123/abc123');
  assert.equal(record.title, 'Design Patterns');
  assert.equal(record.author, 'Erich Gamma, Richard Helm');
  assert.equal(record.year, '1994');
  assert.equal(record.publisher, 'Addison-Wesley');
  assert.equal(record.pages, '395');
  assert.equal(record.isbn, '9780201633610');
  assert.equal(record.cover, 'https://covers.example.org/123.jpg');
  assert.equal(record.downloadHref, '/dl/123/abc123');
  assert.equal(record.id, '123');
  assert.match(record.description, /reusable object-oriented software/);
});

check('reads the quota from server sentences', () => {
  const quota = parseQuotaText('<div class="dl-limits">You have downloaded 3 of 10 books today</div>');
  assert.deepEqual({ used: quota.used, limit: quota.limit }, { used: 3, limit: 10 });
  assert.equal(quota.source, 'server');
});

check('reads the quota from the JSON profile', () => {
  const found = walkQuotaJson({ response: { user: { id: 5, downloads_today: 2, download_limit: 10 } } });
  assert.equal(found.used, 2);
  assert.equal(found.limit, 10);
});

check('normalizes file names and extensions', () => {
  assert.equal(safeName('A/B: C? * "quoted" <tag>'), 'A B C quoted tag');
  assert.equal(safeName(''), 'book');
  assert.equal(normalizeExt('PDF'), 'pdf');
  assert.equal(normalizeExt(''), 'epub');
  assert.equal(normalizeExt('../../etc'), 'etc');
});

check('default state seeds mirrors, settings and quota', () => {
  const state = defaultState();
  assert.ok(state.mirrors.length >= 5);
  assert.ok(state.mirrors.every((mirror) => typeof mirror.host === 'string' && mirror.host.length > 0));
  assert.equal(state.accounts.length, 0);
  assert.ok(state.settings.downloadDir.length > 0);
  assert.equal(state.quota.source, 'none');
});

/* ------------------------------------------------------------------ *
 * 2. browser half: load through a fake module loader, stub React
 * ------------------------------------------------------------------ */

console.log('\nclient half');

let panelStateOverride = null;
let downloadsOverride = null;

function makeStubReact() {
  return {
    createElement(type, props, ...children) {
      const flat = children.flat(Infinity).filter((c) => c !== null && c !== false && c !== undefined);
      const finalProps = { ...(props ?? {}) };
      if (flat.length === 1) finalProps.children = flat[0];
      else if (flat.length > 1) finalProps.children = flat;
      return { $$typeof: Symbol.for('react.element'), type, props: finalProps };
    },
    Fragment: Symbol('Fragment'),
    useState(initial) {
      // the panel keeps its snapshot and download list in state; the test injects them
      if (initial === null && panelStateOverride !== null) return [panelStateOverride, () => {}];
      if (Array.isArray(initial) && initial.length === 0 && downloadsOverride !== null) return [downloadsOverride, () => {}];
      return [initial, () => {}];
    },
    useEffect() {},
    useRef(initial) {
      return { current: initial };
    },
    useCallback(fn) {
      return fn;
    },
    useMemo(fn) {
      return fn();
    },
  };
}

let loaded = null;
globalThis.window = {
  __ModuleLoader__: {
    load(entry) {
      loaded = entry;
    },
  },
};
globalThis.document = {
  head: { appendChild() {} },
  createElement() {
    return { dataset: {} };
  },
};

const stubReact = makeStubReact();
await import('../lib/client.js');

check('client bundle registers through __ModuleLoader__', () => {
  assert.ok(loaded, 'the factory was handed to the loader');
  assert.equal(loaded.id, 'dsh-zlibrary');
  assert.equal(typeof loaded.factory, 'function');
});

const plugin = loaded.factory((id) => {
  if (id === 'react') return stubReact;
  throw new Error('unexpected client require: ' + id);
});

check('client plugin exports name/inject/apply', () => {
  assert.equal(plugin.name, 'dsh-zlibrary');
  assert.deepEqual(plugin.inject, ['slots', 'locale']);
  assert.equal(typeof plugin.apply, 'function');
});

const registrations = {};
const effects = [];
const fakeCtx = {
  effect(fn, label) {
    const dispose = fn();
    effects.push({ label, dispose });
    return dispose;
  },
  get(service) {
    if (service === 'layout') return { selectPanel() {} };
    if (service === 'uiWorkspace') return { pickDirectory: async () => 'D:\\Books' };
    return undefined;
  },
  locale: { register: () => () => {}, bind: () => (key) => key },
  slots: {
    inject(name, callback) {
      const dispose = callback();
      return () => dispose?.();
    },
    register(options, Component) {
      registrations[`${options.name}:${options.key ?? options.id}`] = { options, Component };
      return () => {};
    },
  },
};

check('apply registers the sidebar icon and the main panel', () => {
  plugin.apply(fakeCtx);
  assert.ok(registrations['sidebar.panellist:zlibrary'], 'sidebar row registered');
  assert.ok(registrations['main:zlibrary'], 'main panel registered');
  assert.equal(registrations['sidebar.panellist:zlibrary'].options.order, 40);
  assert.equal(typeof registrations['sidebar.panellist:zlibrary'].options.label(), 'string');
  assert.ok(effects.some((e) => e.label === 'zlibrary: dictionaries'));
  assert.ok(effects.some((e) => e.label === 'zlibrary: panel'));
});

/** Walk the element tree, calling function components so their bodies run. */
const SERIALIZED_PROPS = ['href', 'src', 'value', 'placeholder', 'className'];
function renderTree(node, depth = 0) {
  if (depth > 80) return '';
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map((child) => renderTree(child, depth + 1)).join('');
  if (!node.$$typeof) return '';
  const { type, props } = node;
  if (typeof type === 'function') return renderTree(type(props ?? {}), depth + 1);
  const attrs = SERIALIZED_PROPS.filter((key) => props?.[key] != null && props[key] !== '')
    .map((key) => ` ${key}="${props[key]}"`)
    .join('');
  return `<${type}${attrs}>${renderTree(props?.children ?? [], depth + 1)}</${type}>`;
}

const SNAPSHOT = {
  activeHost: 'z-lib.fm',
  mirrors: [
    { host: 'z-lib.fm', ok: true, ms: 320, status: 200, checkedAt: Date.now(), note: 'Z-Library' },
    { host: '1lib.sk', ok: false, ms: 0, status: 0, checkedAt: Date.now(), note: 'ETIMEDOUT' },
    { host: 'z-library.sk', ok: null, ms: 0, status: 0, checkedAt: 0, note: '' },
  ],
  account: { id: 'reader@example.org', email: 'reader@example.org', hasSession: true, lastUsedAt: Date.now() },
  accounts: [
    { id: 'reader@example.org', email: 'reader@example.org', hasSession: true, lastUsedAt: Date.now(), current: true },
    { id: 'other@example.org', email: 'other@example.org', hasSession: false, lastUsedAt: 0, current: false },
  ],
  quota: { used: 3, limit: 10, source: 'server', checkedAt: Date.now(), day: '2026-11-04' },
  settings: { downloadDir: 'C:\\Users\\me\\Downloads\\Z-Library', proxy: '', timeoutMs: 15000 },
  downloads: [
    { id: 'dl-1', title: 'Clean Code', author: 'Robert C. Martin', extension: 'pdf', status: 'running', bytes: 1024, total: 4096, file: '', error: '', startedAt: Date.now(), finishedAt: 0 },
    { id: 'dl-2', title: 'SICP', author: 'Abelson', extension: 'djvu', status: 'done', bytes: 9000, total: 9000, file: 'C:\\Books\\Abelson - SICP.djvu', error: '', startedAt: Date.now(), finishedAt: Date.now() },
  ],
  lastError: '',
};

const RESULTS = {
  query: 'clean code',
  page: 1,
  count: 2,
  hasMore: true,
  ms: 412,
  host: 'z-lib.fm',
  parser: 'card',
  books: [
    { id: '1', href: '/book/1/a', title: 'Clean Code', author: 'Robert C. Martin', cover: 'https://z-lib.fm/c.jpg', coverUrl: '/api/dsh-zlibrary/cover?u=x', extension: 'pdf', filesize: '3.5MB', year: '2008', language: 'English' },
    { id: '2', href: '/book/2/b', title: 'The Clean Coder', author: 'Robert C. Martin', cover: '', coverUrl: '', extension: 'epub', filesize: '1.1MB', year: '2011', language: 'English' },
  ],
};

const BOOK = {
  id: '123',
  href: '/book/123/abc',
  title: 'Design Patterns',
  author: 'Erich Gamma, Richard Helm',
  cover: 'https://covers.example.org/123.jpg',
  coverUrl: '/api/dsh-zlibrary/cover?u=y',
  publisher: 'Addison-Wesley',
  year: '1994',
  language: 'English',
  pages: '395',
  isbn: '9780201633610',
  filesize: '4.2MB',
  extension: 'pdf',
  rating: '4.6',
  series: '',
  category: 'Computers',
  description: 'Elements of reusable object-oriented software.',
  downloadHref: '/dl/123/abc',
  host: 'z-lib.fm',
};

const views = plugin.__views;
const noop = () => {};

check('renders the loading shell before the snapshot arrives', () => {
  panelStateOverride = null;
  const { Component, options } = registrations['main:zlibrary'];
  const html = renderTree(Component(options.inject ? options.inject() : {}));
  assert.match(html, /panel\.title/);
  assert.match(html, /common\.loading/);
});

check('renders header chips, tabs and the download strip', () => {
  panelStateOverride = SNAPSHOT;
  downloadsOverride = SNAPSHOT.downloads;
  const { Component, options } = registrations['main:zlibrary'];
  const html = renderTree(Component(options.inject ? options.inject() : {}));
  assert.match(html, /z-lib\.fm/, 'active mirror shown');
  assert.match(html, /reader@example\.org/, 'account shown');
  assert.match(html, /3\/10/, 'live quota shown');
  assert.match(html, /tab\.search/);
  assert.match(html, /tab\.mirrors/);
  assert.match(html, /tab\.settings/);
  assert.match(html, /Clean Code/, 'running download in the strip');
  assert.match(html, /25%/, 'download progress percentage');
});

check('renders the sidebar icon component', () => {
  downloadsOverride = null;
  const { Component } = registrations['sidebar.panellist:zlibrary'];
  const html = renderTree(Component({ size: 20, active: true }));
  assert.match(html, /<svg>/, 'the icon is an inline svg');
});

check('SearchView renders result cards with covers and metadata', () => {
  const html = renderTree(
    views.SearchView({
      state: SNAPSHOT,
      results: RESULTS,
      busy: '',
      error: '',
      notice: '',
      filters: { query: 'clean code', lang: '', ext: '', sort: '' },
      setQuery: noop,
      setLang: noop,
      setExt: noop,
      setSort: noop,
      onSearch: noop,
      onOpen: noop,
      onDownload: noop,
      onMore: noop,
    }),
  );
  assert.match(html, /Clean Code/);
  assert.match(html, /The Clean Coder/);
  assert.match(html, /Robert C\. Martin/);
  assert.match(html, /3\.5MB/);
  assert.match(html, /search\.results/);
  assert.match(html, /search\.more/, 'pagination offered when hasMore');
});

check('SearchView reports a mirror failure and an empty result', () => {
  const html = renderTree(
    views.SearchView({
      state: SNAPSHOT,
      results: { ...RESULTS, count: 0, books: [], hasMore: false },
      busy: '',
      error: 'no mirror answered: z-lib.fm: ETIMEDOUT',
      notice: '',
      filters: { query: 'x', lang: '', ext: '', sort: '' },
      setQuery: noop,
      setLang: noop,
      setExt: noop,
      setSort: noop,
      onSearch: noop,
      onOpen: noop,
      onDownload: noop,
      onMore: noop,
    }),
  );
  assert.match(html, /ETIMEDOUT/);
  assert.match(html, /search\.empty/);
});

check('BookView renders the full record', () => {
  const html = renderTree(views.BookView({ book: BOOK, quota: SNAPSHOT.quota, busy: '', error: '', onBack: noop, onDownload: noop }));
  assert.match(html, /Design Patterns/);
  assert.match(html, /Erich Gamma, Richard Helm/);
  assert.match(html, /Addison-Wesley/);
  assert.match(html, /9780201633610/);
  assert.match(html, /reusable object-oriented software/);
  assert.match(html, /meta\.pages/);
  assert.match(html, /https:\/\/z-lib\.fm\/book\/123\/abc/, 'opens on the mirror it came from');
});

check('AccountView renders quota, session and saved accounts', () => {
  const html = renderTree(views.AccountView({ state: SNAPSHOT, busy: '', error: '', notice: '', onLogin: noop, onLogout: noop, onSwitch: noop, onForget: noop, onQuota: noop }));
  assert.match(html, /3 \/ 10/);
  assert.match(html, /reader@example\.org/);
  assert.match(html, /other@example\.org/);
  assert.match(html, /account\.logout/);
  assert.match(html, /account\.switch/);
});

check('AccountView shows the sign-in form when signed out', () => {
  const signedOut = { ...SNAPSHOT, account: null, accounts: [], quota: { used: 0, limit: 0, source: 'anonymous', checkedAt: 0, day: '' } };
  const html = renderTree(views.AccountView({ state: signedOut, busy: '', error: '', notice: '', onLogin: noop, onLogout: noop, onSwitch: noop, onForget: noop, onQuota: noop }));
  assert.match(html, /account\.signIn/);
  assert.match(html, /account\.email/);
  assert.match(html, /account\.password/);
});

check('MirrorsView renders status per mirror', () => {
  const html = renderTree(views.MirrorsView({ state: SNAPSHOT, busy: '', error: '', notice: '', onCheck: noop, onUse: noop, onAdd: noop, onRemove: noop }));
  assert.match(html, /z-lib\.fm/);
  assert.match(html, /1lib\.sk/);
  assert.match(html, /ETIMEDOUT/);
  assert.match(html, /mirrors\.checkAll/);
  assert.match(html, /mirrors\.latency|320ms/);
});

check('SettingsView renders the download folder, proxy and history', () => {
  const html = renderTree(
    views.SettingsView({ state: SNAPSHOT, busy: '', error: '', notice: '', downloads: SNAPSHOT.downloads, onSave: noop, onClear: noop, onBrowse: async () => null }),
  );
  assert.match(html, /Z-Library/, 'download folder prefilled');
  assert.match(html, /settings\.proxy/);
  assert.match(html, /Abelson - SICP\.djvu/);
});

check('Cover falls back to an initial when the image is missing', () => {
  const html = renderTree(views.Cover({ src: '', title: 'Clean Code', className: 'zl-cover' }));
  assert.match(html, />C</, 'the first letter of the title');
});

check('formatBytes renders human sizes', () => {
  const { formatBytes } = plugin.__api;
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(3.5 * 1024 * 1024), '3.5 MB');
});

/* ---------------- second source: the local catalogue ---------------- */

const CATALOG = {
  count: 24071,
  categories: 1000,
  updatedAt: Date.now(),
  checkedAt: Date.now(),
  etag: '"abc"',
  source: 'https://jbiaojerry.github.io/ebook-treasure-chest/',
  error: '',
  loading: false,
};

const CATALOG_BOOKS = [
  {
    id: 'treasure-0',
    source: 'treasure',
    title: '沉默的大多数',
    author: '王小波',
    category: '文学',
    language: 'ZH',
    level: 'Unknown',
    formats: ['epub', 'mobi'],
    extension: 'epub/mobi',
    filesize: '',
    link: 'https://url89.ctfile.com/f/31084289-1375491025-903fa5?p=8866',
    href: 'https://url89.ctfile.com/f/31084289-1375491025-903fa5?p=8866',
    cover: '',
    coverUrl: '',
  },
  {
    id: 'treasure-1',
    source: 'treasure',
    title: '黄金时代',
    author: '王小波',
    category: '文学',
    language: 'ZH',
    level: 'Unknown',
    formats: ['epub'],
    extension: 'epub',
    filesize: '',
    link: 'https://url89.ctfile.com/f/31084289-1375491169-00db51?p=8866',
    href: 'https://url89.ctfile.com/f/31084289-1375491169-00db51?p=8866',
    cover: '',
    coverUrl: '',
  },
];

const CATALOG_RESULTS = {
  query: '王小波',
  page: 1,
  count: 2,
  total: 2,
  hasMore: true,
  ms: 3,
  host: 'ebook-treasure-chest',
  parser: 'index',
  books: CATALOG_BOOKS,
};

const CATEGORIES = [
  { name: '文学', count: 2711 },
  { name: '计算机', count: 812 },
];

const CATALOG_PROPS = {
  catalog: CATALOG,
  categories: CATEGORIES,
  formats: ['epub', 'mobi', 'azw3'],
  results: CATALOG_RESULTS,
  busy: '',
  error: '',
  notice: '',
  query: '王小波',
  setQuery: noop,
  category: '',
  setCategory: noop,
  format: '',
  setFormat: noop,
  onSearch: noop,
  onMore: noop,
  onRefresh: noop,
  onCopy: noop,
  page: 1,
};

check('SourceSwitch offers both sources and marks the active one', () => {
  const html = renderTree(views.SourceSwitch({ source: 'treasure', onChange: noop }));
  assert.match(html, /source\.zlibrary/);
  assert.match(html, /source\.treasure/);
  assert.match(html, /zl-seg-btn on/, 'the active source is highlighted');
});

check('CatalogView renders the index line, filters and results', () => {
  const html = renderTree(views.CatalogView(CATALOG_PROPS));
  // the harness' translate stub returns keys, so counts passed as `{n}` vars are
  // not visible here; the raw numbers below are
  assert.match(html, /catalog\.books/, 'the index line reports the book count');
  assert.match(html, /catalog\.updated/);
  assert.match(html, /source\.treasureShort/);
  assert.match(html, /catalog\.refresh/);
  assert.match(html, /catalog\.allCategories/);
  assert.match(html, /文学 \(2711\)/, 'categories carry their counts');
  assert.match(html, /EPUB/, 'formats are offered');
  assert.match(html, /沉默的大多数/);
  assert.match(html, /黄金时代/);
  assert.match(html, /王小波/);
  assert.match(html, /catalog\.open/);
  assert.match(html, /catalog\.copyLink/);
  assert.match(html, /https:\/\/url89\.ctfile\.com\/f\/31084289-1375491025-903fa5\?p=8866/, 'the ctfile link is a real href');
  assert.match(html, /catalog\.total/);
  assert.match(html, /catalog\.hint/);
  assert.match(html, /search\.more/, 'paging offered when hasMore');
});

check('CatalogView reports an empty result set', () => {
  const html = renderTree(
    views.CatalogView({ ...CATALOG_PROPS, results: { ...CATALOG_RESULTS, books: [], count: 0, total: 0, hasMore: false } }),
  );
  assert.match(html, /catalog\.empty/);
});

check('CatalogView asks for the index when it is missing or failed', () => {
  const missing = renderTree(views.CatalogView({ ...CATALOG_PROPS, catalog: { ...CATALOG, count: 0 }, results: undefined }));
  assert.match(missing, /catalog\.needIndex/);
  const failed = renderTree(views.CatalogView({ ...CATALOG_PROPS, catalog: { ...CATALOG, error: 'fetch failed' } }));
  assert.match(failed, /fetch failed/);
  assert.match(failed, /zl-note warn/);
});

check('catalogCard shows author, category, language and formats', () => {
  const html = renderTree(views.catalogCard(CATALOG_BOOKS[0], noop));
  assert.match(html, /沉默的大多数/);
  assert.match(html, /王小波/);
  assert.match(html, /文学/);
  assert.match(html, /ZH/);
  assert.match(html, /epub\/mobi/);
});

/* ---------------- request contract ---------------- */

const captured = [];
globalThis.fetch = async (url, init = {}) => {
  captured.push({ url, method: init.method, body: init.body, contentType: init.headers?.['content-type'] });
  return { ok: true, status: 200, json: async () => ({ ok: true }) };
};

async function acheck(label, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.log('  FAIL ' + label + '\n       ' + (error?.message ?? error));
    process.exitCode = 1;
  }
}

console.log('\nrequest contract');

await acheck('a payload means POST, no payload means GET', async () => {
  const { request } = plugin.__api;
  await request('state');
  await request('search?q=x&page=1');
  await request('mirrors/check', {});
  await request('downloads/clear', {});
  await request('login', { email: 'reader@example.org', password: 'secret' });
  await request('settings', { downloadDir: 'D:\\Books', proxy: '', timeoutMs: 15000 });

  const methods = captured.map((entry) => `${entry.method} ${entry.url}`);
  assert.deepEqual(methods, [
    'GET api/dsh-zlibrary/state',
    'GET api/dsh-zlibrary/search?q=x&page=1',
    'POST api/dsh-zlibrary/mirrors/check',
    'POST api/dsh-zlibrary/downloads/clear',
    'POST api/dsh-zlibrary/login',
    'POST api/dsh-zlibrary/settings',
  ]);
  for (const entry of captured.slice(2)) {
    assert.equal(entry.contentType, 'application/json', `${entry.url} sends JSON`);
  }
  assert.deepEqual(JSON.parse(captured[4].body), { email: 'reader@example.org', password: 'secret' });
  assert.equal(captured[2].body, '{}', 'an empty payload still posts');
});

await acheck('a non-ok answer surfaces the server error text', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ error: 'no mirror answered: z-lib.fm: ETIMEDOUT' }) });
  await assert.rejects(() => plugin.__api.request('search?q=x'), /no mirror answered/);
  globalThis.fetch = async () => ({ ok: false, status: 502, json: async () => undefined });
  await assert.rejects(() => plugin.__api.request('state'), /HTTP 502/);
});

console.log(`\n${passed} checks passed`);
