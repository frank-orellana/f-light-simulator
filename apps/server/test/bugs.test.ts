import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { KeptBug } from '@f-light/core/bugReport';
import { folderPrivateFiles } from '../node/folderFiles.ts';
import { createApp } from '../src/app.ts';
import { cleanUp } from '../src/cleanUp.ts';
import { d1Stores, r2PrivateFiles } from '../src/d1/index.ts';
import { BUGS_A_DAY } from '../src/routes/bugs.ts';
import { sqliteD1 } from './sqliteD1.ts';
import type { Stores } from '../src/stores/index.ts';
import { memoryFiles, testStores } from './stores.ts';

const report = {
  v: 1, id: '1226-K7FQ2', kind: 'bug', at: 5, description: 'The wing is gone', appVersion: '0.2.0', stage: 'dev', runtime: 'web', browser: 'Firefox 146 Windows', info: { map: 'kbos' },
};
const picture = new Blob([new Uint8Array([1, 2, 255])], { type: 'image/webp' });
const form = (json: unknown, files: Record<string, Blob> = {}) => {
  const data = new FormData();
  data.set('report', JSON.stringify(json));
  for (const [name, blob] of Object.entries(files)) data.set(name, blob);
  return data;
};
const TOKEN = 'the-owner', owner = { authorization: `Bearer ${TOKEN}` };
const appOf = (stores: Stores, now = () => 1000, more = {}) =>
  createApp({ stores, allowedOrigins: [], now, ownerAccess: { adminToken: TOKEN }, ...more });
const send = (app: ReturnType<typeof appOf>, body: FormData | string) => app.request('/v1/bugs', { method: 'POST', body });

const folder = mkdtempSync(join(tmpdir(), 'f-light-bugs-'));
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
const bucket = memoryFiles();
const r2 = r2PrivateFiles({
  async put(key, value) { bucket.kept.set(key, new Uint8Array(value)); },
  async get(key) { const b = bucket.kept.get(key); return b ? { arrayBuffer: async () => b.buffer } : null; },
  async delete(keys) { for (const key of keys) bucket.kept.delete(key); },
});

for (const [name, stores] of [
  ['D1 and a bucket', d1Stores(sqliteD1(), undefined, r2)], ['SQLite and a folder', d1Stores(sqliteD1(), undefined, folderPrivateFiles(folder))],
] as const) {
  test(`${name}: a report is taken once, read by the owner only, marked done and cleaned up`, async () => {
    const app = appOf(stores), get = (path: string) => app.request(`/v1/bugs${path}`, { headers: owner });
    const first = await send(app, form(report, { screenshot: picture, screenshot5: picture, log: new Blob(['Zürich'], { type: 'text/plain' }), odd: picture }));
    assert.equal(first.status, 201);
    assert.deepEqual(await first.json(), { id: report.id });
    assert.equal((await send(app, form(report))).status, 200); // sent again: still the first

    for (const path of ['', `/${report.id}`, `/${report.id}/screenshot`]) assert.equal((await app.request(`/v1/bugs${path}`)).status, 403, path);
    assert.equal((await app.request(`/v1/bugs/${report.id}`, { method: 'DELETE' })).status, 403);
    const files = [{ name: 'screenshot', type: 'image/webp', bytes: 3 }, { name: 'screenshot5', type: 'image/webp', bytes: 3 }, { name: 'log', type: 'text/plain', bytes: 7 }];
    const kept = { report, receivedAt: 1000, status: 'open', note: '', files };
    assert.deepEqual(await (await get('?status=open')).json(), { bugs: [kept] });
    assert.deepEqual(await (await get(`/${report.id}`)).json(), kept);
    const shot = await get(`/${report.id}/screenshot`);
    assert.deepEqual([shot.headers.get('content-type'), shot.headers.get('cache-control'), [...new Uint8Array(await shot.arrayBuffer())]], ['image/webp', 'private, no-store', [1, 2, 255]]);
    assert.equal(await (await get(`/${report.id}/log`)).text(), 'Zürich');
    assert.equal((await get(`/${report.id}/flight`)).status, 404);

    const patch = (id: string, body: object) => app.request(`/v1/bugs/${id}`, { method: 'PATCH', headers: owner, body: JSON.stringify(body) });
    assert.equal((await patch(report.id, { status: 'done', note: 'abc123' })).status, 204);
    assert.equal((await patch(report.id, { status: 'lost' })).status, 400);
    assert.equal((await patch('1226-AAAAA', { status: 'done' })).status, 404);
    assert.deepEqual(await (await get('?status=open')).json(), { bugs: [] });
    assert.equal(((await (await get(`/${report.id}`)).json()) as KeptBug).note, 'abc123');

    await cleanUp(stores, 1000 + 179 * 86_400_000);
    assert.equal((await get(`/${report.id}`)).status, 200);
    await cleanUp(stores, 1001 + 180 * 86_400_000);
    assert.equal((await get(`/${report.id}`)).status, 404);
    for (const name of ['screenshot', 'screenshot5']) assert.equal(await stores.bugFiles!.get(`${report.id}/${name}.webp`), undefined);
  });
}

test('a folder of a deleted report goes too', async () => {
  const files = folderPrivateFiles(folder);
  await files.put('a/x.txt', new Uint8Array([1]), 'text/plain');
  await files.remove(['a/x.txt', 'b/none.txt']);
  assert.equal(existsSync(join(folder, 'a')), false);
});

test('what is no report is refused, and floods are held back', async () => {
  const stores = testStores(), app = appOf(stores);
  assert.equal((await send(app, 'x')).status, 400);
  assert.equal((await send(app, form({ ...report, id: '../../etc' }))).status, 400);
  assert.equal((await send(app, form(report, { screenshot: new Blob(['<svg/>'], { type: 'image/svg+xml' }) }))).status, 400);
  assert.equal((await send(app, form(report, { log: new Blob(['x'.repeat(600_000)], { type: 'text/plain' }) }))).status, 400);
  assert.equal((await send(app, form(report, { log: new Blob(['x'.repeat(17_000_000)], { type: 'text/plain' }) }))).status, 413);
  assert.equal(stores.bugFiles.kept.size, 0);
  assert.equal((await send(appOf(stores, undefined, { allowBugs: async () => false }), form(report))).status, 429);
  assert.equal((await send(appOf({ ...stores, bugFiles: undefined } as never), form(report))).status, 503);
  for (let i = 0; i < BUGS_A_DAY; i++) await stores.bugs.insert({ report: { ...report, id: `${i}` } as never, receivedAt: 900, files: [] });
  assert.equal((await send(app, form(report))).status, 429);
});
