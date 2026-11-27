/**
 * Offline tests for the second source: the Ebook Treasure Chest index
 * (a static GitHub Pages site publishing all-books.json).
 *
 * The network is stubbed, so this covers the parts that actually break in
 * practice: downloading and caching the index, ETag revalidation, searching it
 * offline, the category/format filters and the three routes.
 *
 * Run: node tests/catalog.mjs
 */

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { createRuntime, routes, Catalog } = (await import('../lib/index.js')).__test;

let passed = 0;
async function check(label, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.log('  FAIL ' + label + '\n       ' + (error?.message ?? error));
    process.exitCode = 1;
  }
}

/* ---------------- a tiny stand-in for all-books.json ---------------- */

const BOOKS = [
  { title: '深入理解计算机系统', author: 'Randal E. Bryant', link: 'https://url89.ctfile.com/f/1-a?p=8866', category: '计算机', language: 'ZH', level: 'Unknown', formats: ['epub', 'mobi', 'azw3'] },
  { title: '算法导论', author: 'Thomas H. Cormen', link: 'https://url89.ctfile.com/f/2-b?p=8866', category: '计算机', language: 'ZH', level: 'Unknown', formats: ['epub'] },
  { title: '代码大全', author: 'Steve McConnell', link: 'https://url89.ctfile.com/f/3-c?p=8866', category: '计算机', language: 'ZH', level: 'Unknown', formats: ['pdf'] },
  { title: '沉默的大多数', author: '王小波', link: 'https://url89.ctfile.com/f/4-d?p=8866', category: '文学', language: 'ZH', level: 'Unknown', formats: ['epub', 'mobi'] },
  { title: '黄金时代', author: '王小波', link: 'https://url89.ctfile.com/f/5-e?p=8866', category: '文学', language: 'ZH', level: 'Unknown', formats: ['epub', 'mobi'] },
  { title: 'Broken Record', author: '', link: '', category: '', language: '', level: '', formats: [] },
  { title: '   ' },
  { author: 'no title at all' },
];

let mode = 'ok';
const calls = [];

globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method ?? 'GET', ifNoneMatch: init.headers?.['if-none-match'] ?? '' });
  if (mode === 'fail') {
    const error = new Error('fetch failed');
    error.cause = { code: 'ENOTFOUND' };
    throw error;
  }
  if (mode === '304') return { ok: false, status: 304, headers: { get: () => null }, json: async () => null };
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => (name === 'etag' ? '"v1"' : null) },
    json: async () => BOOKS,
  };
};

/* ---------------- fake req/res, as in host-routes.mjs ---------------- */

function makeReq(method, path) {
  return { method, url: path, socket: { remoteAddress: '127.0.0.1' }, destroy() {}, async *[Symbol.asyncIterator]() {} };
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
async function call(table, path, method = 'GET') {
  const pathname = path.split('?')[0];
  const route = table.find((entry) => (entry.kind === 'prefix' ? pathname.startsWith(entry.path) : entry.path === pathname));
  assert.ok(route, `route registered for ${pathname}`);
  const res = makeRes();
  await route.handler(makeReq(method, path), res);
  const raw = Buffer.concat(res.chunks).toString('utf8');
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {
    json = null;
  }
  return { status: res.statusCode, json, raw };
}

const workDir = await mkdtemp(join(tmpdir(), 'dsh-zlibrary-catalog-'));
const stateFile = join(workDir, 'state.json');
const runtime = createRuntime(stateFile);
await runtime.init();
const table = routes(runtime);
const cacheFile = join(workDir, 'index', 'treasure-chest.json');

console.log('\ncatalog source');

await check('the index is fetched once and filtered on load', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/catalog?q=');
  assert.equal(answer.status, 200);
  // three records are unusable: blank title, whitespace title, missing title
  assert.equal(answer.json.catalog.count, 6, 'records without a usable title are dropped');
  assert.equal(answer.json.catalog.categories, 3);
  assert.equal(answer.json.host, 'ebook-treasure-chest');
  assert.equal(answer.json.parser, 'index');
  assert.equal(calls.filter((entry) => entry.url.endsWith('all-books.json')).length, 1);
});

await check('the index is cached on disk', async () => {
  const info = await stat(cacheFile);
  assert.ok(info.size > 100);
  const saved = JSON.parse(await readFile(cacheFile, 'utf8'));
  assert.equal(saved.count, 6);
  assert.equal(saved.etag, '"v1"');
  assert.equal(saved.books.length, 6);
});

await check('search matches title, author and category, all keywords required', async () => {
  const byTitle = await call(table, `/api/dsh-zlibrary/catalog?q=${encodeURIComponent('算法')}`);
  assert.deepEqual(byTitle.json.books.map((book) => book.title), ['算法导论']);

  const byAuthor = await call(table, `/api/dsh-zlibrary/catalog?q=${encodeURIComponent('王小波')}`);
  assert.deepEqual(byAuthor.json.books.map((book) => book.title).sort(), ['沉默的大多数', '黄金时代'].sort());
  assert.equal(byAuthor.json.total, 2);

  const byCategory = await call(table, `/api/dsh-zlibrary/catalog?q=${encodeURIComponent('计算机')}`);
  assert.equal(byCategory.json.total, 3);

  const both = await call(table, `/api/dsh-zlibrary/catalog?q=${encodeURIComponent('王小波 文学')}`);
  assert.equal(both.json.total, 2, 'every keyword must match somewhere');

  const none = await call(table, `/api/dsh-zlibrary/catalog?q=${encodeURIComponent('王小波 计算机')}`);
  assert.equal(none.json.total, 0);
  assert.equal(none.json.books.length, 0);
});

await check('title matches rank above category matches', async () => {
  const answer = await call(table, `/api/dsh-zlibrary/catalog?q=${encodeURIComponent('代码大全')}`);
  assert.equal(answer.json.books[0].title, '代码大全');
});

await check('category and format filters narrow the list', async () => {
  const lit = await call(table, `/api/dsh-zlibrary/catalog?category=${encodeURIComponent('文学')}`);
  assert.equal(lit.json.total, 2);
  const mobi = await call(table, `/api/dsh-zlibrary/catalog?format=mobi`);
  assert.deepEqual(mobi.json.books.map((book) => book.title).sort(), ['深入理解计算机系统', '沉默的大多数', '黄金时代'].sort());
  const pdf = await call(table, `/api/dsh-zlibrary/catalog?format=pdf`);
  assert.deepEqual(pdf.json.books.map((book) => book.title), ['代码大全']);
  const miss = await call(table, `/api/dsh-zlibrary/catalog?category=${encodeURIComponent('文学')}&format=pdf`);
  assert.equal(miss.json.total, 0);
});

await check('results are normalized for the panel', async () => {
  const answer = await call(table, `/api/dsh-zlibrary/catalog?q=${encodeURIComponent('算法')}`);
  const book = answer.json.books[0];
  assert.equal(book.source, 'treasure');
  assert.equal(book.title, '算法导论');
  assert.equal(book.extension, 'epub');
  assert.equal(book.link, 'https://url89.ctfile.com/f/2-b?p=8866');
  assert.equal(book.href, book.link);
  assert.deepEqual(book.formats, ['epub']);
  assert.equal(book.coverUrl, '');
});

await check('paging reports a stable total and hasMore', async () => {
  const first = await call(table, `/api/dsh-zlibrary/catalog?q=&page=1`);
  assert.equal(first.json.page, 1);
  assert.equal(first.json.total, 6);
  assert.equal(first.json.hasMore, false, 'six books fit on one page');
  const beyond = await call(table, `/api/dsh-zlibrary/catalog?q=&page=9`);
  assert.equal(beyond.json.books.length, 0);
  assert.equal(beyond.json.page, 9);
});

await check('a page bigger than the dataset paginates correctly', async () => {
  const catalog = runtime.catalog;
  const original = catalog.search;
  const saved = catalog.books;
  try {
    // 130 fake books: page 3 must hold the last 10
    catalog.books = Array.from({ length: 130 }, (_, index) => ({
      title: `书 ${String(index).padStart(3, '0')}`,
      author: '',
      link: '',
      category: '测试',
      language: 'ZH',
      level: '',
      formats: ['epub'],
    }));
    const page3 = catalog.search('', { page: 3 });
    assert.equal(page3.total, 130);
    assert.equal(page3.books.length, 10);
    assert.equal(page3.hasMore, false);
    assert.equal(page3.books[0].title, '书 120');
    const page1 = catalog.search('', { page: 1 });
    assert.equal(page1.books.length, 60);
    assert.equal(page1.hasMore, true);
  } finally {
    catalog.books = saved;
    catalog.search = original;
  }
});

await check('GET /catalog/status reports the index and the filters', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/catalog/status');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.catalog.count, 6);
  assert.equal(answer.json.catalog.source, 'https://jbiaojerry.github.io/ebook-treasure-chest/');
  assert.deepEqual(answer.json.categories.map((entry) => entry.name), ['计算机', '文学', '未分类']);
  assert.equal(answer.json.categories[0].count, 3);
  assert.deepEqual(answer.json.formats, ['azw3', 'epub', 'mobi', 'pdf']);
});

await check('POST /catalog/refresh downloads the index again', async () => {
  const before = calls.filter((entry) => entry.url.endsWith('all-books.json')).length;
  const answer = await call(table, '/api/dsh-zlibrary/catalog/refresh', 'POST');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.catalog.count, 6);
  const after = calls.filter((entry) => entry.url.endsWith('all-books.json')).length;
  assert.equal(after, before + 1);
});

await check('a 304 keeps the index and costs no download', async () => {
  const before = runtime.catalog.books.length;
  mode = '304';
  const meta = await runtime.catalog.refresh({ revalidate: true });
  mode = 'ok';
  assert.equal(meta.error, '');
  assert.equal(runtime.catalog.books.length, before);
  const last = calls[calls.length - 1];
  assert.equal(last.ifNoneMatch, '"v1"', 'the cached ETag was sent back');
});

await check('a dead network still serves the cached index', async () => {
  mode = 'fail';
  const meta = await runtime.catalog.refresh({ force: true });
  mode = 'ok';
  assert.match(meta.error, /fetch failed|ENOTFOUND/);
  assert.equal(meta.count, 6, 'the stale index survived');
  const answer = await call(table, `/api/dsh-zlibrary/catalog?q=${encodeURIComponent('算法')}`);
  assert.equal(answer.json.total, 1);
  assert.equal(answer.json.catalog.error.length > 0, true, 'the panel can warn about the failed refresh');
});

await check('a cold start with no network reports an error instead of failing', async () => {
  const cold = new Catalog(join(workDir, 'empty', 'never.json'), runtime.net);
  mode = 'fail';
  const meta = await cold.refresh({ force: true });
  mode = 'ok';
  assert.equal(meta.count, 0);
  assert.ok(meta.error.length > 0);
  assert.equal(cold.search('anything').total, 0);
});

await check('a fresh runtime reuses the cached index without a request', async () => {
  const before = calls.length;
  const second = createRuntime(stateFile);
  await second.init();
  const meta = await second.catalog.load();
  assert.equal(meta.count, 6);
  // a cold start revalidates exactly once, and it can do so with the cached ETag
  assert.equal(calls.length, before + 1, 'one revalidation, no full download');
  assert.equal(calls[calls.length - 1].ifNoneMatch, '"v1"');
  assert.equal(second.catalog.search('算法').total, 1);
});

await check('the snapshot carries the catalog status', async () => {
  const answer = await call(table, '/api/dsh-zlibrary/state');
  assert.equal(answer.json.catalog.count, 6);
  assert.equal(answer.json.catalog.categories, 3);
});

await rm(workDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }).catch(() => {});
console.log(`\n${passed} checks passed`);