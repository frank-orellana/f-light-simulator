import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import { memoryStores } from '../src/stores/index.ts';
import { IMAGE_BYTES, SHIPPED_MAX_AGE } from '../src/routes/controllers.ts';
import { SEED_DB } from '@f-light/core/controllers/seed';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const TOKEN = 'owner-token';
const installId = '3f2c1a9e-8b7d-4c6e-9f10-112233445566';
const other = '9f2c1a9e-8b7d-4c6e-9f10-112233445566';
const json = (body: unknown) => ({ body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

for (const [name, make] of [['memory', () => memoryStores()], ['D1', () => d1Stores(sqliteD1())]] as const) {
  /** The app as its owner calls it: the admin token on every request, unless one says otherwise. */
  const setup = (access: { adminToken?: string } = { adminToken: TOKEN }) => {
    const stores = make();
    let now = 1_000;
    const raw = createApp({ stores, allowedOrigins: [ORIGIN], now: () => now, ownerAccess: access });
    const request = (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (!headers.has('authorization')) headers.set('authorization', `Bearer ${TOKEN}`);
      return raw.request(path, { ...init, headers });
    };
    return { app: { request }, stores, tick: () => (now += 1000) };
  };

  test(`${name}: the error report separates versions and excludes messages and identifiers`, async () => {
    const { app, stores } = setup();
    for (const appVersion of ['a', 'a', 'b']) {
      await stores.events.insert({ v: 1, installId, appVersion, events: [
        { type: 'error', code: 'load', level: 'error', at: 1, message: 'private details' },
      ] }, 10);
    }
    assert.deepEqual(await (await app.request('/v1/controllers/reports/errors')).json(),
      [['load', 'a', 2], ['load', 'b', 1]]);
  });

  test(`${name}: skipped event types are an owner's report; the shipped layouts are cached briefly`, async () => {
    const { app, stores } = setup();
    await stores.events.countSkipped({ newer_thing: 2 }, 'a', 10);
    const skipped = await (await app.request('/v1/controllers/reports/skipped')).json() as { type: string; count: number }[];
    assert.deepEqual(skipped.map((s) => [s.type, s.count]), [['newer_thing', 2]]);
    assert.equal((await setup({}).app.request('/v1/controllers/reports/skipped')).status, 403);
    const shipped = await app.request('/v1/controllers/shipped');
    assert.equal(shipped.status, 200);
    assert.equal(shipped.headers.get('cache-control'), `public, max-age=${SHIPPED_MAX_AGE}`);
  });

  test(`${name}: session starts count flights, including older sessions without an assist`, async () => {
    const { app, stores } = setup();
    const start = { type: 'session_start', at: 1, aircraft: 'cadet', mode: 'freeflight', locale: 'en', touch: false } as const;
    await stores.events.insert({ v: 1, installId, appVersion: 'a', events: [
      start, { ...start, assist: 'easy' }, { ...start, assist: 'easy' }, { ...start, aircraft: 'tourer', assist: 'acro' },
    ] }, 10);
    assert.deepEqual(await (await app.request('/v1/controllers/reports/flights')).json(),
      [['cadet', 'easy', 2], ['cadet', null, 1], ['tourer', 'acro', 1]]);
  });

  test(`${name}: view reports weight FPS by duration and costs by frames without inventing GPU samples`, async () => {
    const { app, stores } = setup();
    const perf = { type: 'performance', at: 1, seconds: 30, fps: { avg: 40, min: 30, max: 60 },
      slow: 0, preset: 'low', autoPreset: true, radioScreen: 0, width: 800, height: 600,
      browser: 'Browser', cores: 8, gpu: 'Test GPU' } as const;
    const cost = { seconds: 10, fps: 60, cpu: 5, draws: 50, triangles: 2000 };
    await stores.events.insert({ v: 1, installId, appVersion: 'a', events: [
      perf, { ...perf, views: { chase: cost, ground: cost } },
      { ...perf, views: { chase: { ...cost, seconds: 20, fps: 30, cpu: 15, gpu: 12 } } },
    ] }, 10);
    const labels = ['Browser', 8, null, 'Test GPU', 'low', 'a'];
    assert.deepEqual(await (await app.request('/v1/controllers/reports/performance')).json(), [
      [...labels, 'chase', 30, 40, 10, 12, 50, 2000],
      [...labels, 'ground', 10, 60, 5, null, 50, 2000],
    ]);
  });

  test(`${name}: the owner's checks are kept beside the database, and never ship`, async () => {
    const { app } = setup();
    const put = (kind: string, body: unknown) => app.request(`/v1/controllers/checks/${kind}`, { method: 'PUT', ...json(body) });
    const all = async () => (await app.request('/v1/controllers/checks')).json();
    await app.request('/v1/controllers/seed', { method: 'POST' });
    const before = await (await app.request('/v1/controllers')).json();
    assert.deepEqual(await all(), { checks: [], answers: [], owned: [] });
    const tested = { by: 'me', browser: 'firefox 162', os: 'windows', platform: 'web', at: '2026-12-27' };
    const check = { id: 'radiomaster-pocket/usb/firefox-windows', layoutId: 'radiomaster-pocket/usb', system: 'firefox-windows',
      inputs: [{ input: 'radiomaster-pocket/right-y', result: 'right', mapped: [{ channel: 1 }], tested }] };
    assert.equal((await put('check', check)).status, 200);
    assert.equal((await put('owned', { id: 'radiomaster-pocket', have: true })).status, 200);
    assert.equal((await put('answer', { id: 'some-question', answer: 'note', note: 'axis 5', tested })).status, 200);
    assert.deepEqual(await all(), { checks: [{ ...check, updatedAt: 1000 }], owned: [{ id: 'radiomaster-pocket', have: true, updatedAt: 1000 }],
      answers: [{ id: 'some-question', answer: 'note', note: 'axis 5', tested, updatedAt: 1000 }] });
    // What is not a check, or about nothing here, is refused.
    assert.equal((await put('check', { ...check, layoutId: 'gone/usb', id: 'gone/usb/firefox-windows' })).status, 400);
    assert.equal((await put('check', { ...check, inputs: [{ input: 'radiomaster-pocket/right-y', result: 'fine' }] })).status, 400);
    assert.equal((await put('owned', { id: 'gone', have: true })).status, 400);
    assert.equal((await put('model', {})).status, 404);
    assert.deepEqual(await (await app.request('/v1/controllers')).json(), before, 'the database is as it was');
    assert.ok(!(await (await app.request('/v1/controllers/shipped')).text()).includes('firefox-windows'));
    // Another check of the same layout there takes its place; it can be taken back.
    await put('check', { ...check, inputs: [] });
    assert.equal((await all() as { checks: unknown[] }).checks.length, 1);
    const drop = () => app.request(`/v1/controllers/checks/check?id=${encodeURIComponent(check.id)}`, { method: 'DELETE' });
    assert.deepEqual([(await drop()).status, (await drop()).status], [200, 404]);
    const outsider = createApp({ stores: make(), allowedOrigins: [ORIGIN], ownerAccess: { adminToken: 'another' } });
    assert.equal((await outsider.request('/v1/controllers/checks')).status, 403);
  });

  test(`${name}: only the admin token can read everything and write, as in dev`, async () => {
    const { request } = createApp({ stores: make(), allowedOrigins: [ORIGIN], ownerAccess: { adminToken: 's3cret' } });
    assert.equal((await request('/v1/controllers')).status, 403);
    const report = '/v1/controllers/reports/controllers';
    assert.equal((await request(report)).status, 403);
    const result = await request(report, { headers: { authorization: 'Bearer s3cret' } });
    assert.equal(result.status, 200);
    assert.match(result.headers.get('cache-control') ?? '', /no-store/);
    assert.equal((await request('/v1/controllers/seed', { method: 'POST' })).status, 403);
    assert.equal((await request('/v1/controllers/seed', { method: 'POST', headers: { authorization: 'Bearer nope' } })).status, 403);
    assert.equal((await request('/v1/controllers/seed', { method: 'POST', headers: { authorization: 'Bearer s3cret' } })).status, 200);
    assert.equal((await request('/v1/controllers/shipped')).status, 200, 'what shipped is public');
    const none = createApp({ stores: make(), allowedOrigins: [ORIGIN], ownerAccess: {} });
    assert.equal((await none.request('/v1/controllers', { headers: { authorization: 'Bearer ' } })).status, 403);
  });

  test(`${name}: the seed loads, and loading it again keeps the owner's edits`, async () => {
    const { app, tick } = setup();
    const first = await (await app.request('/v1/controllers/seed', { method: 'POST' })).json();
    assert.equal(first.kept, 0);
    const db = await (await app.request('/v1/controllers')).json();
    assert.equal(db.models.length, SEED_DB.models.length);
    assert.equal(db.inputs.length, SEED_DB.inputs.length);

    tick();
    const pocket = db.models.find((m: { id: string }) => m.id === 'radiomaster-pocket');
    const put = await app.request('/v1/controllers/records/model', { method: 'PUT', ...json({ ...pocket, name: 'My Pocket', editedBy: 'seed', updatedAt: 1 }) });
    assert.equal(put.status, 200);
    const saved = await put.json();
    assert.equal(saved.editedBy, 'owner', 'the server, not the client, says who edited');
    assert.equal(saved.updatedAt, 2000);

    const again = await (await app.request('/v1/controllers/seed', { method: 'POST' })).json();
    assert.equal(again.kept, 1);
    const after = await (await app.request('/v1/controllers')).json();
    assert.equal(after.models.find((m: { id: string }) => m.id === 'radiomaster-pocket').name, 'My Pocket');
  });

  test(`${name}: records are checked whole, and removing a model removes what hangs on it`, async () => {
    const { app } = setup();
    await app.request('/v1/controllers/seed', { method: 'POST' });
    const orphan = { id: 'ghost/x', modelId: 'ghost', label: 'X', kind: 'button', actions: [], status: 'guessed', sources: [] };
    const bad = await app.request('/v1/controllers/records/input', { method: 'PUT', ...json(orphan) });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).detail, /input\.modelId/);
    assert.equal((await app.request('/v1/controllers/records/nope', { method: 'PUT', ...json({}) })).status, 404);
    assert.equal((await app.request('/v1/controllers/records/input', { method: 'PUT', body: '{nope' })).status, 400);

    // The owner tests an input and ships a mapping: owner statuses are fine from the owner.
    const input = SEED_DB.inputs.find((i) => i.id === 'nintendo-switch-pro/a')!;
    const tested = { ...input, status: 'tested', tested: { by: 'owner', browser: 'edge 143', os: 'windows', platform: 'web', at: '2026-12-14' } };
    assert.equal((await app.request('/v1/controllers/records/input', { method: 'PUT', ...json(tested) })).status, 200);
    const layout = SEED_DB.mappings.find((l) => l.id === 'nintendo-switch-pro/bluetooth/chromium')!;
    assert.equal((await app.request('/v1/controllers/records/mapping', { method: 'PUT', ...json({ ...layout, status: 'shipped' }) })).status, 200);
    const shipped = await (await app.request('/v1/controllers/shipped')).json();
    assert.deepEqual(shipped.models.map((m: { id: string }) => m.id), ['nintendo-switch-pro']);
    assert.deepEqual([shipped.layouts.length, shipped.mappings.length], [1, 1]);

    const del = await app.request(`/v1/controllers/records/model?id=${encodeURIComponent('radiomaster-pocket')}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    const db = await (await app.request('/v1/controllers')).json();
    assert.equal(db.inputs.some((i: { modelId: string }) => i.modelId === 'radiomaster-pocket'), false);
    assert.equal(db.mappings.some((l: { layoutId: string }) => l.layoutId.startsWith('radiomaster-pocket/')), false);
    assert.equal((await app.request('/v1/controllers/records/model?id=radiomaster-pocket', { method: 'DELETE' })).status, 404);
  });

  test(`${name}: a model's image, uploaded by the owner, read by anyone`, async () => {
    const { app } = setup();
    await app.request('/v1/controllers/seed', { method: 'POST' });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 250]);
    const up = await app.request('/v1/controllers/images/radiomaster-pocket', { method: 'PUT', body: png, headers: { 'content-type': 'image/png' } });
    assert.equal(up.status, 200);
    assert.equal((await up.json()).image.mime, 'image/png');
    const got = await app.request('/v1/controllers/images/radiomaster-pocket');
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.deepEqual(new Uint8Array(await got.arrayBuffer()), png);
    // Never sniffed as a page or script, and still loadable by the game from its own origin.
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(got.headers.get('cross-origin-resource-policy'), null);
    assert.equal((await app.request('/v1/controllers/images/radiomaster-pocket', { method: 'PUT', body: png, headers: { 'content-type': 'text/html' } })).status, 415);
    assert.equal((await app.request('/v1/controllers/images/ghost', { method: 'PUT', body: png, headers: { 'content-type': 'image/png' } })).status, 404);
    const big = new Uint8Array(IMAGE_BYTES + 1);
    assert.equal((await app.request('/v1/controllers/images/radiomaster-pocket', { method: 'PUT', body: big, headers: { 'content-type': 'image/png' } })).status, 413);

    // Editing the model keeps its image; the image routes alone change it.
    const db = await (await app.request('/v1/controllers')).json();
    const m = db.models.find((x: { id: string }) => x.id === 'radiomaster-pocket');
    const edited = await (await app.request('/v1/controllers/records/model', { method: 'PUT', ...json({ ...m, image: undefined, notes: 'x' }) })).json();
    assert.equal(edited.image.mime, 'image/png');
    assert.equal((await app.request('/v1/controllers/images/radiomaster-pocket', { method: 'DELETE' })).status, 200);
    assert.equal((await app.request('/v1/controllers/images/radiomaster-pocket')).status, 404);
  });

  test(`${name}: controllers players connected, by key, with the setups saved and the model they match`, async () => {
    const { app } = setup();
    await app.request('/v1/controllers/seed', { method: 'POST' });
    const post = (id: string, events: unknown[]) => app.request('/v1/events', {
      method: 'POST', body: JSON.stringify({ v: 1, installId: id, appVersion: '0.2.0', events }), headers: { origin: ORIGIN },
    });
    const pocket = { type: 'controller_seen', at: 1, key: '1209:4f54', id: 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)', vendorId: '1209', productId: '4f54', detectedType: 'radio' };
    const odd = { type: 'controller_seen', at: 1, key: 'abcd:0001', id: 'Odd Pad', vendorId: 'abcd', productId: '0001', detectedType: null };
    const saved = { type: 'controller_saved', at: 2, key: 'abcd:0001', controllerType: 'gamepad', browser: 'Chrome 143 Windows', standard: false, axes: 6, buttons: 12,
      layout: { roll: { channel: 0, sign: 1 } } };
    assert.equal((await post(installId, [pocket, odd, saved])).status, 204);
    assert.equal((await post(other, [odd, { ...saved, name: 'My pad' }])).status, 204);
    const seen = await (await app.request('/v1/controllers/seen')).json();
    assert.deepEqual(seen.map((s: { key: string; installs: number; modelId: string | null }) => [s.key, s.installs, s.modelId]),
      [['abcd:0001', 2, null], ['1209:4f54', 1, 'radiomaster-pocket']]);
    const oddRow = seen[0];
    assert.deepEqual(await (await app.request('/v1/controllers/reports/controllers')).json(),
      [['abcd:0001', 2, 1], ['1209:4f54', 1, 0]]);
    assert.deepEqual(oddRow.ids, ['Odd Pad']);
    assert.equal(oddRow.saved.length, 1);
    assert.equal(oddRow.saved[0].installs, 2);
    assert.deepEqual(oddRow.saved[0].names, ['My pad'], 'the same setup, with the names given');
    assert.ok(oddRow.saved[0].lastAt > 0);
    assert.equal(oddRow.saved[0].standard, false);
    assert.equal(oddRow.saved[0].axes, 6);
    assert.deepEqual(oddRow.saved[0].layout, { roll: { channel: 0, sign: 1 } });
    assert.equal('installId' in oddRow, false, 'only counts, never which installs');
  });
}
