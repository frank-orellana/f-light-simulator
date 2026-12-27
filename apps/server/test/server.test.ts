import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import { RATE } from '../src/routes/events.ts';
import { memoryStores } from '../src/stores/index.ts';
import { MAX_SKIPPED_TYPES } from '../src/stores/events.ts';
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
  assert.equal((await post(app, body([{ ...seen, vendorId: 'nope' }]))).status, 400);
  assert.equal((await post(app, body([{ ...saved, name: 'x'.repeat(40_000) }]))).status, 413);
  assert.equal(store.rows.length, 0);
});

test('errors are JSON with a stable code', async () => {
  const app = createApp({ stores: memoryStores(), allowedOrigins: [ORIGIN] });
  assert.deepEqual(await (await post(app, '{nope')).json(), { error: 'bad_json' });
  const invalid = await (await post(app, body([{ ...seen, vendorId: 'nope' }]))).json();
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

test('every API response carries the security headers, without blocking the game\'s origin', async () => {
  const app = createApp({ stores: memoryStores(), allowedOrigins: [ORIGIN] });
  for (const res of [
    await app.request('/v1/health', { headers: { origin: ORIGIN } }),
    await post(app, '{nope'),
    await app.request('/v1/nothing-here'),
  ]) {
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(res.headers.get('strict-transport-security') ?? '', /max-age=\d+/);
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(res.headers.get('cross-origin-resource-policy'), null);
    assert.equal(res.headers.get('cross-origin-opener-policy'), null);
    assert.equal(res.headers.get('x-powered-by'), null);
  }
  const preflight = await app.request('/v1/events', {
    method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST' },
  });
  assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(preflight.headers.get('x-content-type-options'), 'nosniff');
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

test('D1 store: the build that sent a batch is kept in each row', async () => {
  const db = sqliteD1();
  const app = createApp({ stores: d1Stores(db), allowedOrigins: [ORIGIN], now: () => 5000 });
  const text = JSON.stringify({ v: 1, installId, appVersion: '0.2.0', runtime: 'electron', events: [seen, {
    type: 'error', at: 4, level: 'error', code: 'x', message: 'y',
  }] });
  assert.equal((await post(app, text)).status, 204);
  assert.equal(JSON.parse(String(db.raw.prepare('SELECT payload FROM events').get()!.payload)).runtime, 'electron');
  assert.equal(JSON.parse(String(db.raw.prepare('SELECT payload FROM errors').get()!.payload)).runtime, 'electron');
  assert.equal((await post(app, body([seen]))).status, 204);
  const last = db.raw.prepare('SELECT payload FROM events ORDER BY id DESC').get()!;
  assert.equal('runtime' in JSON.parse(String(last.payload)), false);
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

test('browser crash reports are stored as fatal errors; other reports are ignored', async () => {
  const stores = memoryStores();
  const app = createApp({ stores, allowedOrigins: [ORIGIN] });
  const send = (reports: unknown) => app.request('/v1/reports', {
    method: 'POST', body: JSON.stringify(reports), headers: { 'content-type': 'application/reports+json', origin: ORIGIN },
  });
  const preflight = await app.request('/v1/reports', {
    method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
  });
  assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal((await send([{ type: 'deprecation', body: {} }])).status, 204);
  assert.equal(stores.events.rows.length, 0);
  assert.equal((await send([{ type: 'crash', url: `${ORIGIN}/`, body: { reason: 'unresponsive', crash_report_api: { version: '1.0' } } }])).status, 204);
  const e = stores.events.rows[0].batch.events[0];
  assert.equal(e.type === 'error' && `${e.level} ${e.code}`, 'fatal crash_unresponsive');
  assert.equal(stores.events.rows[0].batch.appVersion, '1.0');
  assert.equal((await send({ nope: 1 })).status, 400);
});

for (const [name, make] of [['memory', () => memoryStores()], ['D1', () => d1Stores(sqliteD1())]] as const) {
  test(`${name} store: events of unknown types are skipped and counted, not shown by health`, async () => {
    let now = 5000;
    const stores = make();
    const app = createApp({ stores, allowedOrigins: [ORIGIN], now: () => now });
    const newer = { type: 'newer_thing', at: 1, x: 1 };
    assert.equal((await post(app, body([newer, seen, newer]))).status, 204);
    now = 6000;
    assert.equal((await post(app, body([newer]))).status, 204); // nothing known in it
    assert.equal(await stores.events.countSince(installId, 0), 1);
    assert.deepEqual(await (await app.request('/v1/health')).json(), { ok: true });
    // As JSON: D1's rows have no prototype.
    assert.deepEqual(JSON.parse(JSON.stringify(await stores.events.skipped())),
      [{ type: 'newer_thing', count: 3, firstAt: 5000, lastAt: 6000, appVersion: '0.2.0' }]);
  });

  test(`${name} store: at most ${MAX_SKIPPED_TYPES} skipped types are kept`, async () => {
    const stores = make();
    const app = createApp({ stores, allowedOrigins: [ORIGIN] });
    const types = Array.from({ length: MAX_SKIPPED_TYPES + 20 }, (_, i) => ({ type: `t${i}`, at: 1 }));
    for (let i = 0; i < types.length; i += 50) await post(app, body(types.slice(i, i + 50)));
    await post(app, body([{ type: 't0', at: 1 }]));
    const skipped = await stores.events.skipped();
    assert.equal(skipped.length, MAX_SKIPPED_TYPES);
    assert.equal(skipped[0].type, 't0');
    assert.equal(skipped[0].count, 2);
  });

  test(`${name} store: rate limit blocks unknown-only batches before counting skipped events`, async () => {
    const stores = make();
    const app = createApp({ stores, allowedOrigins: [ORIGIN], now: () => 1_000_000 });
    const fifty = body(Array(50).fill(seen));
    for (let i = 0; i < RATE.events / 50; i++) assert.equal((await post(app, fifty)).status, 204);
    const res = await post(app, body([{ type: 'newer_thing', at: 1 }]));
    assert.equal(res.status, 429);
    assert.deepEqual(await stores.events.skipped(), []);
  });
}

for (const [name, make] of [['memory', () => memoryStores()], ['D1', () => d1Stores(sqliteD1())]] as const) {
  test(`${name} store: batches sent at the same moment cannot pass the per-install cap together`, async () => {
    const stores = make();
    const app = createApp({ stores, allowedOrigins: [ORIGIN], now: () => 1_000_000 });
    const fifty = body(Array(50).fill(seen));
    for (let i = 0; i < RATE.events / 50 - 1; i++) assert.equal((await post(app, fifty)).status, 204);
    // 250 stored: each of two batches of 50 alone fits; both at once pass the 300.
    const both = await Promise.all([post(app, fifty), post(app, fifty)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [204, 429]);
    assert.equal(await stores.events.countSince(installId, 0), RATE.events);
    // Counted with errors, which go to their own table.
    const error = { type: 'error', code: 'load', level: 'error', at: 1, message: 'x' };
    assert.equal((await post(app, body([error]))).status, 429);
  });

  test(`${name} store: a capped insert stores all of a batch or none of it`, async () => {
    const { events } = make();
    const batch = (n: number) => ({ v: 1, installId, appVersion: 'a', events: Array(n).fill(seen) }) as never;
    const cap = { since: 0, events: 10 };
    assert.equal(await events.insert(batch(8), 5, cap), true);
    assert.equal(await events.insert(batch(3), 6, cap), false);
    assert.equal(await events.countSince(installId, 0), 8);
    assert.equal(await events.insert(batch(2), 7, cap), true);
    assert.equal(await events.countSince(installId, 0), 10);
    assert.equal(await events.insert(batch(1), 8, { since: 8, events: 10 }), true, 'older ones fall out of the window');
  });
}
