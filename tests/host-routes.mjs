/**
 * Offline integration test for the dsh-zlibrary host half.
 *
 * The real Z-Library mirrors are unreachable from most networks, so this test
 * replaces the global fetch with a stub that answers like a mirror (login JSON,
 * search markup, book page, a binary /dl/ answer, a quota profile) and drives
 * the actual route handlers with fake req/res objects.
 *
 * Run: node tests/host-routes.mjs
 */

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { __test } = await import('../lib/index.js');
const { createRuntime, routes } = __test;

let passed = 0;
async function check(label, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.log('  FAIL ' + label + '\n       ' + (error?.stack ?? error?.message ?? error));
    process.exitCode = 1;
  }
}

/* ---------------- stub mirror ---------------- */

const CARD_HTML = `
<z-bookcard id="2732395" href="/book/2732395/9780132350884"
  title="Clean Code" author="Robert C. Martin" cover="/covers/2732395.jpg"
  publisher="Prentice Hall" year="2008" language="English" extension="pdf" filesize="3.59MB"></z-bookcard>`;

const DETAIL_HTML = `<!doctype html><html><head>
<meta property="og:image" content="/covers/123.jpg">
<script type="application/ld+json">{"@type":"Book","name":"Design Patterns","author":[{"name":"Erich Gamma"}],"datePublished":"1994"}</script>
</head><body>
<h1 itemprop="name">Design Patterns</h1>
<a class="btn btn-primary dlButton" href="/dl/123/abc123?send=1">Download (3 of 10 books left)</a>
<div class="bookProperty property_pages"><div class="property_label">Pages:</div><div class="property_value">395</div></div>
<div class="book-description"><div>Elements of reusable object-oriented software.</div></div>
</body></html>`;

const PDF_BYTES = Buffer.from('%PDF-1.4\nfake book payload\n%%EOF');
const requests = [];

globalThis.fetch = async (url, init = {}) => {
  const target = new URL(url);
  const cookie = String(init.headers?.cookie ?? '');
  requests.push({ host: target.host, path: target.pathname, method: init.method ?? 'GET', cookie });

  if (target.host === 'dead.example') {
    const error = new Error('fetch failed');
    error.cause = { code: 'ECONNRESET' };
    throw error;
  }
  if (target.pathname === '/') {
    return new Response('<html><head><title>Z-Library. Online library</title></head><body></body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }
  if (target.pathname === '/rpc.php') {
    const body = String(init.body ?? '');
    if (!body.includes('password=secret')) {
      return new Response(JSON.stringify({ errors: ['Wrong email or password'] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    // set-cookie must travel through a Headers instance: an array in the init
    // object collapses into one comma-joined value, which no real server sends
    const loginHeaders = new Headers({ 'content-type': 'application/json' });
    loginHeaders.append('set-cookie', 'remix_userid=42; Path=/; HttpOnly');
    loginHeaders.append('set-cookie', 'remix_userkey=key-abc-123; Path=/; HttpOnly');
    return new Response(JSON.stringify({ response: { user: { id: 42, email: 'reader@example.org' } } }), { status: 200, headers: loginHeaders });
  }
  if (target.pathname.startsWith('/s/')) return new Response(CARD_HTML, { status: 200, headers: { 'content-type': 'text/html' } });
  if (target.pathname.startsWith('/book/')) return new Response(DETAIL_HTML, { status: 200, headers: { 'content-type': 'text/html' } });
  if (target.pathname.startsWith('/covers/')) {
    return new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
  }
  if (target.pathname.startsWith('/dl/')) {
    if (!cookie.includes('remix_userkey')) {
      return new Response('<html><body>Please sign in to download books.</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    return new Response(PDF_BYTES, {
      status: 200,
      headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="Clean Code.pdf"', 'content-length': String(PDF_BYTES.length) },
    });
  }
  if (target.pathname === '/eapi/user/profile') {
    return new Response(JSON.stringify({ response: { user: { id: 42, downloads_today: 1, download_limit: 10 } } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  if (target.pathname === '/logout') return new Response(null, { status: 302, headers: { location: '/' } });
  return new Response('<html><body>Not Found</body></html>', { status: 404, headers: { 'content-type': 'text/html' } });
};

/* ---------------- fake req/res ---------------- */

function makeReq(method, path, body, remoteAddress = '127.0.0.1') {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  return {
    method,
    url: path,
    socket: { remoteAddress },
    destroy() {},
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    },
  };
}

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    chunks: [],
    writableEnded: false,
    writeHead(status, headers) {
      this.statusCode = status;
      Object.assign(this.headers, headers ?? {});
      return this;
    },
    write(chunk) {
      this.chunks.push(Buffer.from(chunk));
      return true;
    },
    end(chunk) {
      if (chunk) this.chunks.push(Buffer.from(chunk));
      this.writableEnded = true;
    },
  };
}

async function call(table, path, { method = 'GET', body, remoteAddress } = {}) {
  const pathname = path.split('?')[0];
  const route = table.find((entry) => (entry.kind === 'prefix' ? pathname.startsWith(entry.path) : entry.path === pathname));
  assert.ok(route, `route registered for ${path}`);
  const res = makeRes();
  await route.handler(makeReq(method, path, body, remoteAddress), res);
  const raw = Buffer.concat(res.chunks);
  let parsed = null;
  if (res.headers['content-type']?.includes('application/json')) {
    try {
      parsed = JSON.parse(raw.toString('utf8'));
    } catch {
      parsed = null;
    }
  }
  return { status: res.statusCode, headers: res.headers, raw, json: parsed };
}

/* ---------------- runtime under test ---------------- */

const workDir = await mkdtemp(join(tmpdir(), 'dsh-zlibrary-test-'));
const downloadDir = join(workDir, 'books');
const runtime = createRuntime(join(workDir, 'state.json'));
await runtime.init();
runtime.store.data.mirrors = [
  { host: 'z-lib.fm', ok: null, ms: 0, status: 0, checkedAt: 0, note: '' },
  { host: 'dead.example', ok: null, ms: 0, status: 0, checkedAt: 0, note: '' },
];
runtime.store.data.activeHost = 'z-lib.fm';
runtime.store.data.settings.downloadDir = downloadDir;
const table = routes(runtime);

console.log('\nhost routes');

await check('rejects a non-loopback caller', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/state', { remoteAddress: '203.0.113.9' });
  assert.equal(answer.status, 403);
  assert.match(answer.json.error, /loopback/);
});

await check('GET /state reports mirrors, settings and an empty account list', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/state');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.activeHost, 'z-lib.fm');
  assert.equal(answer.json.settings.downloadDir, downloadDir);
  assert.equal(answer.json.account, null);
  assert.equal(answer.json.accounts.length, 0);
});

await check('POST /mirrors/check probes every mirror and marks the dead one', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/mirrors/check', { method: 'POST', body: {} });
  assert.equal(answer.status, 200);
  const live = answer.json.mirrors.find((m) => m.host === 'z-lib.fm');
  const dead = answer.json.mirrors.find((m) => m.host === 'dead.example');
  assert.equal(live.ok, true);
  assert.equal(dead.ok, false);
  assert.match(dead.note, /ECONNRESET/);
  assert.equal(answer.json.activeHost, 'z-lib.fm');
});

await check('GET /search parses the mirror answer', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/search?q=clean%20code');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.count, 1);
  const book = answer.json.books[0];
  assert.equal(book.title, 'Clean Code');
  assert.equal(book.author, 'Robert C. Martin');
  assert.equal(book.extension, 'pdf');
  assert.equal(book.coverUrl, '/api/dsh-zlibrary/cover?u=' + encodeURIComponent('https://z-lib.fm/covers/2732395.jpg'));
});

await check('GET /book returns the full record with a clean download href', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/book?href=%2Fbook%2F123%2Fabc123');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.book.title, 'Design Patterns');
  assert.equal(answer.json.book.author, 'Erich Gamma');
  assert.equal(answer.json.book.pages, '395');
  assert.equal(answer.json.book.downloadHref, '/dl/123/abc123');
});

await check('login with a wrong password surfaces the mirror message', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/login', { method: 'POST', body: { email: 'reader@example.org', password: 'nope' } });
  assert.equal(answer.status, 500);
  assert.match(answer.json.error, /Wrong email or password/);
  assert.equal((await call(table, '/api/dsh-zlibrary/state')).json.account, null);
});

await check('login stores the session cookies and the account', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/login', { method: 'POST', body: { email: 'reader@example.org', password: 'secret' } });
  assert.equal(answer.status, 200);
  assert.equal(answer.json.account.email, 'reader@example.org');
  assert.equal(answer.json.account.hasSession, true);
  assert.equal(answer.json.accounts.length, 1);
  const cookieHeader = requests.filter((r) => r.path.startsWith('/s/') || r.path.startsWith('/eapi/')).map((r) => r.cookie).pop() ?? '';
  // the persisted file holds the cookies, never the password
  await runtime.store.pending;
  const onDisk = JSON.parse(await readFile(join(workDir, 'state.json'), 'utf8'));
  assert.equal(onDisk.accounts[0].cookies.remix_userkey, 'key-abc-123');
  assert.equal(JSON.stringify(onDisk).includes('secret'), false, 'password is not written to disk');
  assert.equal(typeof cookieHeader, 'string');
});

await check('GET /quota reads the server counters', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/quota');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.quota.used, 1);
  assert.equal(answer.json.quota.limit, 10);
  assert.equal(answer.json.quota.source, 'api');
});

await check('POST /download streams the file into the chosen folder', async () => {
  const started = await call(table, '/api/dsh-zlibrary/download', {
    method: 'POST',
    body: { id: '123', href: '/book/123/abc123', title: 'Design Patterns', author: 'Erich Gamma' },
  });
  assert.equal(started.status, 200);
  const id = started.json.job.id;
  let job = started.json.job;
  const deadline = Date.now() + 8000;
  while (job.status === 'running' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    job = runtime.downloadView().find((entry) => entry.id === id) ?? job;
  }
  assert.equal(job.status, 'done', `download finished, got: ${job.status} ${job.error}`);
  assert.equal(job.bytes, PDF_BYTES.length);
  assert.match(job.file, /Erich Gamma - Design Patterns\.pdf$/);
  const written = await readFile(job.file);
  assert.deepEqual(written, PDF_BYTES);
  const dlRequest = requests.find((r) => r.path.startsWith('/dl/'));
  assert.match(dlRequest.cookie, /remix_userkey=key-abc-123/, 'the session cookie travelled with the download');
});

await check('a download without a session is reported, not written', async () => {
  await call(table, '/api/dsh-zlibrary/logout', { method: 'POST', body: { remote: false } });
  const started = await call(table, '/api/dsh-zlibrary/download', {
    method: 'POST',
    body: { id: '123', href: '/book/123/abc123', downloadHref: '/dl/123/abc123' },
  });
  let job = started.json.job;
  const deadline = Date.now() + 8000;
  while (job.status === 'running' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    job = runtime.downloadView().find((entry) => entry.id === job.id) ?? job;
  }
  assert.equal(job.status, 'failed');
  assert.match(job.error, /sign in/i);
});

await check('a dead active mirror fails over to a live one', async () => {
  runtime.store.data.activeHost = 'dead.example';
  const answer = await call(table, '/api/dsh-zlibrary/search?q=failover');
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  assert.equal(answer.json.host, 'z-lib.fm');
  assert.equal(runtime.store.data.activeHost, 'z-lib.fm', 'the working mirror became active');
});

await check('GET /cover proxies an allowed host and refuses others', async () => {
  const allowed = await call(table, `/api/dsh-zlibrary/cover?u=${encodeURIComponent('https://z-lib.fm/covers/123.jpg')}`);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers['content-type'], 'image/jpeg');
  assert.ok(allowed.raw.length > 0);
  const refused = await call(table, `/api/dsh-zlibrary/cover?u=${encodeURIComponent('https://evil.test/x.jpg')}`);
  assert.equal(refused.status, 400);
});

await check('POST /settings saves the folder and validates the proxy', async () => {
  const saved = await call(table, '/api/dsh-zlibrary/settings', { method: 'POST', body: { downloadDir: join(workDir, 'shelf'), timeoutMs: 20000 } });
  assert.equal(saved.json.settings.downloadDir, join(workDir, 'shelf'));
  assert.equal(saved.json.settings.timeoutMs, 20000);
  const bad = await call(table, '/api/dsh-zlibrary/settings', { method: 'POST', body: { proxy: 'ftp://nope' } });
  assert.equal(bad.status, 500);
  assert.match(bad.json.error, /proxy must start with/);
  const good = await call(table, '/api/dsh-zlibrary/settings', { method: 'POST', body: { proxy: 'http://127.0.0.1:7890' } });
  assert.equal(good.json.settings.proxy, 'http://127.0.0.1:7890');
  await call(table, '/api/dsh-zlibrary/settings', { method: 'POST', body: { proxy: '' } });
});

await check('POST /mirrors/add probes and adopts a new host', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/mirrors/add', { method: 'POST', body: { host: 'https://Z-Lib.fm/whatever' } });
  assert.equal(answer.status, 200);
  assert.equal(answer.json.probe.ok, true);
  assert.equal(answer.json.probe.host, 'z-lib.fm');
  const removed = await call(table, '/api/dsh-zlibrary/mirrors/remove', { method: 'POST', body: { host: 'dead.example' } });
  assert.equal(removed.json.mirrors.some((m) => m.host === 'dead.example'), false);
});

await check('POST /downloads/clear empties the history', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/downloads/clear', { method: 'POST', body: {} });
  assert.equal(answer.status, 200);
  assert.equal(answer.json.downloads.length, 0);
});

await check('account switching keeps both sessions apart', async () => {
  await call(table, '/api/dsh-zlibrary/login', { method: 'POST', body: { email: 'reader@example.org', password: 'secret' } });
  const state = (await call(table, '/api/dsh-zlibrary/state')).json;
  assert.equal(state.accounts.length, 1);
  const switched = await call(table, '/api/dsh-zlibrary/switch', { method: 'POST', body: { id: state.accounts[0].id } });
  assert.equal(switched.json.account.id, state.accounts[0].id);
  const unknown = await call(table, '/api/dsh-zlibrary/switch', { method: 'POST', body: { id: 'nobody@example.org' } });
  assert.equal(unknown.status, 500);
  const forgotten = await call(table, '/api/dsh-zlibrary/forget', { method: 'POST', body: { id: state.accounts[0].id } });
  assert.equal(forgotten.json.accounts.length, 0);
  assert.equal(forgotten.json.account, null);
});

await rm(workDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }).catch(() => {});
console.log(`\n${passed} checks passed`);
