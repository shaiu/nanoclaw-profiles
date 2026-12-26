import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCache } from '../src/cache.mjs';

test('caches within the TTL and recomputes after it', async () => {
  let t = 0;
  let calls = 0;
  const cache = createCache({ ttlMs: 1000, now: () => t });
  const compute = () => ++calls;
  assert.equal(await cache.get('k', compute), 1);
  t = 999;
  assert.equal(await cache.get('k', compute), 1);
  t = 1000;
  assert.equal(await cache.get('k', compute), 2);
});

test('failures are not cached', async () => {
  const cache = createCache();
  await assert.rejects(cache.get('k', () => { throw new Error('boom'); }), /boom/);
  assert.equal(await cache.get('k', () => 'ok'), 'ok');
});

test('a value that keep refuses is computed again next time', async () => {
  const cache = createCache();
  const keep = (v) => v.ok;
  assert.deepEqual(await cache.get('k', () => ({ ok: false }), { keep }), { ok: false });
  assert.deepEqual(await cache.get('k', () => ({ ok: true, n: 1 }), { keep }), { ok: true, n: 1 });
  assert.deepEqual(await cache.get('k', () => ({ ok: true, n: 2 }), { keep }), { ok: true, n: 1 });
});
