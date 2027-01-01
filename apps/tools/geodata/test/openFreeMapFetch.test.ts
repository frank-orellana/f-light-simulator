import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const cache = mkdtempSync(join(tmpdir(), 'geodata-ofm-'));
process.env.F_LIGHT_BUILD_CACHE = cache;
const { fetchCachedOpenFreeMapPbf } = await import('../src/place/openFreeMapBuildings.ts');

const realFetch = globalThis.fetch;
const tileFile = (x: number) => join(cache, 'openfreemap', '14', '7574', `${x}.pbf`);

test('a planet build gone from OpenFreeMap: the TileJSON is fetched again, no empty tile kept', async (t) => {
  // A week-old TileJSON naming an old build.
  mkdirSync(join(cache, 'openfreemap'), { recursive: true });
  writeFileSync(join(cache, 'openfreemap', 'tilejson.json'), JSON.stringify({ tiles: ['https://ofm.test/old/{z}/{x}/{y}.pbf'] }));
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    if (url.endsWith('/planet')) return new Response(JSON.stringify({ tiles: ['https://ofm.test/new/{z}/{x}/{y}.pbf'] }));
    if (url.includes('/old/')) return new Response(null, { status: 404 });
    return new Response(new Uint8Array([1, 2, 3]));
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const buf = await fetchCachedOpenFreeMapPbf({ z: 14, x: 4138, y: 7574 });
  assert.deepEqual([...buf!], [1, 2, 3]);
  assert.deepEqual(asked.map((u) => u.split('/')[3]), ['old', 'planet', 'new']);
});

test('OpenFreeMap failing: an error, and nothing cached to stand for an empty tile', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // it waits 1, 2 and 3 s between its tries
  const passing = setInterval(() => { t.mock.timers.tick(1000); });
  globalThis.fetch = (async () => new Response(null, { status: 503 })) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; clearInterval(passing); });
  await assert.rejects(fetchCachedOpenFreeMapPbf({ z: 14, x: 4139, y: 7574 }), /HTTP 503/);
  assert.equal(existsSync(tileFile(4139)), false);
});

test('no tile there (404 at the current build): kept as empty, null', async (t) => {
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  assert.equal(await fetchCachedOpenFreeMapPbf({ z: 14, x: 4140, y: 7574 }), null);
  assert.equal(existsSync(tileFile(4140)), true);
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
