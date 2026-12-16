import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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
  globalThis.fetch = (async () => new Response(null, { status: 503 })) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  await assert.rejects(fetchCachedOpenFreeMapPbf({ z: 14, x: 4139, y: 7574 }), /HTTP 503/);
  assert.equal(existsSync(tileFile(4139)), false);
});

test('no tile there (404 at the current build): kept as empty, null', async (t) => {
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  assert.equal(await fetchCachedOpenFreeMapPbf({ z: 14, x: 4140, y: 7574 }), null);
  assert.equal(existsSync(tileFile(4140)), true);
});
