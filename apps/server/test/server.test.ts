import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import { RATE } from '../src/routes/events.ts';
import { memoryStores } from '../src/stores/index.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const installId = '3f2c1a9e-8b7d-4c6e-9f10-112233445566';
const seen = {
  type: 'controller_seen', at: 1, key: '1209:4f54', id: '1209-4f54-Radiomaster Pocket Joystick',
  vendorId: '1209', productId: '4f54', detectedType: 'radio',
};
const saved = { type: 'controller_saved', at: 2, key: '1209:4f54', controllerType: 'radio', name: 'Pocket' };
const body = (events: unknown[]) => JSON.stringify({ v: 1, installId, appVersion: '0.2.0', events });
const post = (app: ReturnType<typeof createApp>, text: string, origin = ORIGIN) =>
  app.request('/v1/events', { method: 'POST', body: text, headers: { 'content-type': 'text/plain', origin } });

test('stores a valid batch', async () => {
  const stores = memoryStores();
  const store = stores.events;
  const app = createApp({ stores, allowedOrigins: [ORIGIN] });
  const res = await post(app, body([seen, saved]));
  assert.equal(res.status, 204);
  assert.equal(store.rows[0].batch.events.length, 2);
});

test('rejects bad json, invalid batches and oversize bodies', async () => {
  const stores = memoryStores();
  const store = stores.events;
  const app = createApp({ stores, allowedOrigins: [ORIGIN] });
  assert.equal((await post(app, '{nope')).status, 400);
  assert.equal((await post(app, body([{ ...seen, type: 'x' }]))).status, 400);
  assert.equal((await post(app, body([{ ...saved, name: 'x'.repeat(40_000) }]))).status, 413);
  assert.equal(store.rows.length, 0);
});

test('errors are JSON with a stable code', async () => {
  const app = createApp({ stores: memoryStores(), allowedOrigins: [ORIGIN] });
  assert.deepEqual(await (await post(app, '{nope')).json(), { error: 'bad_json' });
  const invalid = await (await post(app, body([{ ...seen, type: 'x' }]))).json();
  assert.equal(invalid.error, 'invalid');
  const missing = await app.request('/v1/nothing-here');
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'not_found' });
});

test('CORS allows listed origins only', async () => {
  const app = createApp({ stores: memoryStores(), allowedOrigins: [ORIGIN] });
  const ok = await post(app, body([seen]));
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  const other = await post(app, body([seen]), 'https://evil.example');
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('rate limits per install', async () => {
  let now = 1_000_000;
  const app = createApp({ stores: memoryStores(), allowedOrigins: [ORIGIN], now: () => now });
  const fifty = body(Array(50).fill(seen));
  for (let i = 0; i < RATE.events / 50; i++) assert.equal((await post(app, fifty)).status, 204);
  assert.equal((await post(app, body([seen]))).status, 429);
  now += RATE.windowMs + 1;
  assert.equal((await post(app, body([seen]))).status, 204);
});

test('D1 store: real SQL against SQLite', async () => {
  const db = sqliteD1();
  const stores = d1Stores(db);
  const store = stores.events;
  const app = createApp({ stores, allowedOrigins: [ORIGIN], now: () => 5000 });
  assert.equal((await post(app, body([seen, saved, {
    type: 'session_start', at: 3, aircraft: 'cadet', mode: 'freeflight', locale: 'en', touch: false,
  }]))).status, 204);

  const rows = db.raw.prepare('SELECT type, controller_key, install_id, payload FROM events ORDER BY id').all();
  assert.deepEqual(rows.map((r) => [r.type, r.controller_key]), [
    ['controller_seen', '1209:4f54'], ['controller_saved', '1209:4f54'], ['session_start', null],
  ]);
  assert.equal(JSON.parse(String(rows[1].payload)).name, 'Pocket');
  assert.equal(await store.countSince(installId, 0), 3);
  assert.equal(await store.deleteOlderThan(6000), 3);
  assert.equal(await store.countSince(installId, 0), 0);
});

test('D1 store: errors go to their own table and count toward the rate limit', async () => {
  const db = sqliteD1();
  const stores = d1Stores(db);
  const store = stores.events;
  const app = createApp({ stores, allowedOrigins: [ORIGIN], now: () => 5000 });
  assert.equal((await post(app, body([seen, {
    type: 'error', at: 4, level: 'fatal', code: 'shader_compile', message: 'syntax error',
    source: 'default', browser: 'Firefox 146 Windows',
  }]))).status, 204);

  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM events').get()!.n, 1);
  const row = db.raw.prepare('SELECT level, code, message, payload FROM errors').get()!;
  assert.deepEqual([row.level, row.code, row.message], ['fatal', 'shader_compile', 'syntax error']);
  assert.equal(JSON.parse(String(row.payload)).browser, 'Firefox 146 Windows');
  assert.equal(await store.countSince(installId, 0), 2);
  assert.equal(await store.deleteOlderThan(6000), 2);
});

test('platform rate limit blocks events before storing, not health', async () => {
  const stores = memoryStores();
  const store = stores.events;
  const checked: string[] = [];
  const app = createApp({
    stores, allowedOrigins: [ORIGIN],
    allowRequest: async (req) => { checked.push(new URL(req.url).pathname); return false; },
  });
  assert.equal((await post(app, body([seen]))).status, 429);
  assert.equal(store.rows.length, 0);
  assert.equal((await app.request('/v1/health')).status, 200);
  assert.deepEqual(checked, ['/v1/events']);
});
