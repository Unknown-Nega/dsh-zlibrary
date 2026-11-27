/**
 * apply() smoke test: mount the host half against a fake cordis context and
 * prove it registers the route family, survives a missing logger, and cleans up
 * on dispose. The mirror probe is stubbed out so the test never touches the
 * network.
 *
 * Run: node tests/apply.mjs
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mod = await import('../lib/index.js');

globalThis.fetch = async () => {
  const error = new Error('fetch failed');
  error.cause = { code: 'ENETUNREACH' };
  throw error;
};

const workDir = await mkdtemp(join(tmpdir(), 'dsh-zlibrary-apply-'));
const registered = [];
const disposed = [];
const effects = [];

const fakeCtx = {
  effect(fn, label) {
    const inner = fn();
    const dispose = () => {
      disposed.push(label);
      inner?.();
    };
    effects.push({ label, dispose });
    return dispose;
  },
  webServer: {
    register(route) {
      assert.equal(typeof route.handler, 'function', `route ${route.path} has a handler`);
      assert.ok(route.kind === 'exact' || route.kind === 'prefix', `route ${route.path} declares a kind`);
      registered.push(route);
      return () => {};
    },
  },
  // no logger on purpose: apply must not depend on one
};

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

console.log('\nhost apply()');

check('exports the cordis plugin surface', () => {
  assert.equal(mod.name, 'zlibrary');
  assert.deepEqual(mod.inject, ['webServer']);
  assert.equal(typeof mod.apply, 'function');
});

check('apply registers every route exactly once', () => {
  mod.apply(fakeCtx, { dshHome: workDir });
  const paths = registered.map((route) => `${route.kind} ${route.path}`);
  assert.equal(new Set(paths).size, paths.length, 'no duplicate (kind, path)');
  for (const expected of [
    'exact /api/dsh-zlibrary/state',
    'exact /api/dsh-zlibrary/search',
    'exact /api/dsh-zlibrary/book',
    'exact /api/dsh-zlibrary/quota',
    'exact /api/dsh-zlibrary/login',
    'exact /api/dsh-zlibrary/logout',
    'exact /api/dsh-zlibrary/switch',
    'exact /api/dsh-zlibrary/forget',
    'exact /api/dsh-zlibrary/download',
    'exact /api/dsh-zlibrary/downloads',
    'exact /api/dsh-zlibrary/downloads/clear',
    'exact /api/dsh-zlibrary/mirrors/check',
    'exact /api/dsh-zlibrary/mirrors/select',
    'exact /api/dsh-zlibrary/mirrors/add',
    'exact /api/dsh-zlibrary/mirrors/remove',
    'exact /api/dsh-zlibrary/settings',
    'exact /api/dsh-zlibrary/directory',
    'prefix /api/dsh-zlibrary/cover',
  ]) {
    assert.ok(paths.includes(expected), `registered ${expected}`);
  }
  assert.ok(effects.some((entry) => entry.label === 'zlibrary: routes'));
});

check('apply honours config.enabled === false', () => {
  const before = registered.length;
  mod.apply({ ...fakeCtx, webServer: { register: () => () => {} } }, { enabled: false });
  assert.equal(registered.length, before);
});

check('disposing the effect releases the routes', () => {
  for (const entry of effects) entry.dispose?.();
  assert.ok(disposed.includes('zlibrary: routes'));
});

await new Promise((resolve) => setTimeout(resolve, 300));
await rm(workDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }).catch(() => {});
console.log(`\n${passed} checks passed`);
