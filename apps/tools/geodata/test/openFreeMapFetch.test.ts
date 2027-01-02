import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { madeUpPlanet, planetSite } from './madeUpPlanet.ts';

const cache = mkdtempSync(join(tmpdir(), 'geodata-ofm-')), planets = join(cache, 'planets');
Object.assign(process.env, { F_LIGHT_BUILD_CACHE: cache, F_LIGHT_PLANETS: planets }); // no copy of the planet here at first
const { fetchCachedOpenFreeMapPbf } = await import('../src/place/openFreeMapBuildings.ts');
const { tileNumber } = await import('../src/planetFile.ts');
const { network } = await import('../src/place/tiles.ts');

const realFetch = globalThis.fetch;
const tileFile = (x: number) => join(cache, 'openfreemap', '14', '7574', `${x}.pbf`);
const planet = (data: string) => madeUpPlanet([4137, 4138, 4139].map((x) => ({ tile: tileNumber(14, x, 7574), data: `${data} ${x}` })).sort((a, b) => a.tile - b.tile));
/** OpenFreeMap's site with those weeks on it; what was asked, by the week or the list. */
function site(t: TestContext, files: Record<string, Buffer>) {
  const asked: string[] = [];
  globalThis.fetch = (async (url: string, how?: RequestInit) => {
    asked.push(url.split('/')[5] ?? 'list');
    return planetSite(files, url, how);
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  return asked;
}
/** It waits 1 and 2 s between its tries: not here. */
function noWaits(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const passing = setInterval(() => { t.mock.timers.tick(1000); });
  t.after(() => { clearInterval(passing); });
}

test('a week of the planet gone from OpenFreeMap: the list is read again, no empty tile kept', async (t) => {
  noWaits(t);
  const weeks: Record<string, Buffer> = { '20261220_080001_pt': planet('old') }, asked = site(t, weeks);
  assert.equal(String(await fetchCachedOpenFreeMapPbf({ z: 14, x: 4137, y: 7574 })), 'old 4137');
  assert.deepEqual([...new Set(asked)], ['list', '20261220_080001_pt']);
  delete weeks['20261220_080001_pt'];
  weeks['20270103_080001_pt'] = planet('new');
  assert.equal(String(await fetchCachedOpenFreeMapPbf({ z: 14, x: 4138, y: 7574 })), 'new 4138');
  assert.equal(readFileSync(tileFile(4138), 'utf8'), 'new 4138');
});

test('OpenFreeMap failing: an error, and nothing cached to stand for an empty tile', async (t) => {
  noWaits(t);
  let tries = 0;
  globalThis.fetch = (async () => { tries++; return new Response(null, { status: 503 }); }) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  await assert.rejects(fetchCachedOpenFreeMapPbf({ z: 14, x: 4139, y: 7574 }), /14\/4139\/7574: .*HTTP 503/);
  assert.equal(tries, 3);
  assert.equal(existsSync(tileFile(4139)), false);
});

test('no tile there: kept as empty, null', async (t) => {
  site(t, { '20270103_080001_pt': planet('new') });
  assert.equal(await fetchCachedOpenFreeMapPbf({ z: 14, x: 4140, y: 7574 }), null);
  assert.equal(readFileSync(tileFile(4140)).length, 0);
});

test('offline: a kept tile or an error, until this computer has a planet of its own, which is then read and not the site', async (t) => {
  const asked = site(t, {}), tile = { z: 14, x: 4139, y: 7574 };
  network.offline = true;
  t.after(() => { network.offline = false; });
  assert.equal(String(await fetchCachedOpenFreeMapPbf({ ...tile, x: 4138 })), 'new 4138');
  await assert.rejects(fetchCachedOpenFreeMapPbf(tile), /offline/);
  mkdirSync(join(planets, '20261227_080001_pt'), { recursive: true });
  writeFileSync(join(planets, '20261227_080001_pt', 'tiles.pmtiles'), planet('mine'));
  assert.equal(String(await fetchCachedOpenFreeMapPbf(tile)), 'mine 4139');
  assert.deepEqual(asked, []);
});

test('a buildings tile kept in a format of before is baked again, one of today is served as it is', async () => {
  const { getOrBakeWorldTile } = await import('../src/place/onDemandTiles.ts');
  const places = mkdtempSync(join(tmpdir(), 'geodata-tiles-')), tile = { z: 14, x: 4140, y: 7574 }; // empty, as kept above
  const file = join(places, 'tiles', 'buildings', '14', '4140', '7574.bin');
  mkdirSync(join(file, '..'), { recursive: true });
  const today = Buffer.from([0x46, 0x4c, 0x57, 0x42, 2, 0, 0, 0]), before = Buffer.from(today);
  before[4] = 1;
  writeFileSync(file, before);
  const db = undefined as unknown as Parameters<typeof getOrBakeWorldTile>[0]; // only photos ask it
  assert.deepEqual(await getOrBakeWorldTile(db, 'buildings', tile, places), today);
  assert.deepEqual(readFileSync(file), today);
});
