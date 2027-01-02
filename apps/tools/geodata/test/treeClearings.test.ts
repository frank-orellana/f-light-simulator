import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

// The cache folder is read when the modules load.
const cache = mkdtempSync(join(tmpdir(), 'clearings-'));
Object.assign(process.env, { F_LIGHT_BUILD_CACHE: cache, F_LIGHT_PLANETS: '' }); // not this computer's own planet
after(() => rmSync(cache, { recursive: true, force: true }));
const { clearTileTrees, streetsIn } = await import('../src/place/treeClearings.ts');
const { network } = await import('../src/place/tiles.ts');
const { tileOf, tileRect } = await import('../src/place/simCore.ts');

const origin = { lat: 42.36294444, lon: -71.00638888, elevation: 0 };
const tile = tileOf(origin.lat, origin.lon, 14);

test('trees whose streets could not be read are an error, not trees on the streets', async () => {
  network.offline = true;
  await assert.rejects(clearTileTrees(tile, [{ u: 0.5, v: 0.5, height: 10, kind: 0 }]), /not cached/);
  assert.deepEqual(await clearTileTrees(tile, []), [], 'no trees need no streets');
});

test('the server makes its own old tree tiles again, and leaves a place\'s', async () => {
  const { keptWorldTile } = await import('../src/place/onDemandTiles.ts');
  const { encodeWorldTrees } = await import('../src/place/simCore.ts');
  const file = join(cache, 'trees.bin');
  const kept = async (own: boolean, rules?: number) => {
    const bytes = encodeWorldTrees([], own);
    if (rules !== undefined) bytes[5] = rules;
    writeFileSync(file, bytes);
    return await keptWorldTile('trees', file) !== undefined;
  };
  assert.deepEqual([await kept(false), await kept(true), await kept(false, 0), await kept(true, 0)], [true, true, false, true]);
});

test('streetsIn: a street over two tiles is whole and there once, a railway is none', () => {
  const next = { ...tile, x: tile.x + 1 };
  const road = (line: [number, number][], kind = 'minor') => ({ line, half: 10, paved: 8, kind, bridge: false });
  const tiles = [
    { tile, clearings: { extent: 4096, buildings: [], green: [], water: [], roads: [road([[2048, 2048], [4160, 2048]]), road([[0, 0], [4096, 4096]], 'rail')] } },
    { tile: next, clearings: { extent: 4096, buildings: [], green: [], water: [], roads: [road([[-64, 2048], [2048, 2048]])] } },
  ];
  const r = tileRect(origin, tile), z = (r.z0 + r.z1) / 2, side = r.x1 - r.x0;
  const streets = streetsIn(origin, tiles, { x: r.x1, z, half: 3000 });
  assert.deepEqual(streets.map((s) => s.kind), ['minor', 'minor']);
  assert.ok(Math.abs(streets[0].points[1][0] - streets[1].points[0][0]) < 1e-6, 'they meet at the edge');
  const length = streets.reduce((n, s) => n + s.points[1][0] - s.points[0][0], 0);
  assert.ok(Math.abs(length - side) < 0.01, `${length} m`);
  const near = streetsIn(origin, tiles, { x: r.x1, z, half: 100 });
  assert.ok(near.every((s) => s.points.every(([x]) => Math.abs(x - r.x1) <= 100.001)), 'cut at the square');
});

test('a street is unpaved only where the map says so', () => {
  const road = (unpaved: boolean) => ({ line: [[0, 2048], [4096, 2048]] as [number, number][], half: 10, paved: 8, drawn: 4, kind: 'minor', bridge: unpaved, unpaved });
  const tiles = [{ tile, clearings: { extent: 4096, buildings: [], green: [], water: [], roads: [road(false), road(true)] } }];
  const r = tileRect(origin, tile), streets = streetsIn(origin, tiles, { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, half: 3000 });
  assert.deepEqual(streets.map(({ bridge, unpaved }) => [bridge, unpaved]), [[undefined, undefined], [true, true]]);
});

test('the server keeps street tiles of today\'s format only', async () => {
  const { isValidDynamicTile, keptWorldTile } = await import('../src/place/onDemandTiles.ts');
  const { encodeStreetTile } = await import('../src/place/simCore.ts');
  const file = join(cache, 'streets.bin'), bytes = encodeStreetTile([]);
  writeFileSync(file, bytes);
  assert.ok(await keptWorldTile('streets', file));
  bytes[4]++;
  writeFileSync(file, bytes);
  assert.equal(await keptWorldTile('streets', file), undefined);
  assert.deepEqual([isValidDynamicTile('streets', tile), isValidDynamicTile('streets', { z: 13, x: 1, y: 1 })], [true, false]);
});
