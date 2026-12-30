// The ground tiles round a camera are chosen from a tree that stays (tileTree.ts). This checks it against how they were
// chosen before (copied below, each tile made anew every time): the same tiles in the same order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TileTree } from '../src/tileTree.ts';
import { ancestorTile, detailCap, tileName, tileOf, tileRect, WORLD_TILES, type DetailAreas, type TileChoice, type TileKey } from '../src/worldTiles.ts';
import { localToGeo, type GeoPoint } from '../src/map.ts';

function chosenBefore(origin: GeoPoint, x: number, z: number, height: number, { minZoom, maxZoom, reach, split }: TileChoice, areas: DetailAreas) {
  const out: TileKey[] = [];
  const visit = (tile: TileKey) => {
    const r = tileRect(origin, tile), dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
    if (Math.hypot(dx, dz) > reach) return;
    if (tile.z < detailCap(areas, tile, r, maxZoom) && Math.hypot(dx, dz, height) < split * (r.x1 - r.x0)) {
      for (let k = 0; k < 4; k++) visit({ z: tile.z + 1, x: tile.x * 2 + (k & 1), y: tile.y * 2 + (k >> 1) });
    } else out.push(tile);
  };
  const centre = tileOf(...localToGeo(origin, x, z), minZoom), n = 2 ** minZoom, side = tileRect(origin, centre);
  const across = Math.ceil(reach / Math.min(side.x1 - side.x0, side.z1 - side.z0)) + 1;
  for (let j = -across; j <= across; j++) {
    const y = centre.y + j;
    if (y >= 0 && y < n) for (let i = -across; i <= across; i++) visit({ z: minZoom, x: (((centre.x + i) % n) + n) % n, y });
  }
  return out.map(tileName);
}

const BOSTON = { lat: 42.36294444, lon: -71.00638888, elevation: 5.8 }, FIJI = { lat: -17.75, lon: 179.98, elevation: 5 }; // beside the antimeridian
const strip = [[2700, -1500], [3300, -1500], [3300, 1500], [2700, 1500]] as [number, number][];
const FLIGHTS: [string, GeoPoint, TileChoice, DetailAreas][] = [
  ['a plain place', BOSTON, WORLD_TILES, {}],
  ['detail of every kind', BOSTON, WORLD_TILES, {
    zones: [{ x: 74, z: 56, radius: 3750, maxZoom: 15 }, { x: -4000, z: 500, radius: 1200, maxZoom: 17 }], polygons: [{ points: strip, maxZoom: 16 }],
    tiles: [{ ...tileOf(BOSTON.lat - 0.03, BOSTON.lon, 15), maxZoom: 15 }],
  }],
  ['Ultra', BOSTON, { ...WORLD_TILES, split: 2.4 }, { zones: [{ x: 0, z: 0, radius: 3000, maxZoom: 15 }] }],
  ['the antimeridian', FIJI, WORLD_TILES, {}],
];

test('along a flight, up and down, the tiles are those of before', () => {
  for (const [name, origin, choice, areas] of FLIGHTS) {
    const tree = new TileTree(origin, choice, areas);
    for (let i = 0; i < 300; i++) {
      const x = 40 * i - 6000 + 7.3 * Math.sin(i), z = 5000 * Math.sin(i / 40), height = Math.max(0, 900 * Math.sin(i / 25));
      assert.deepEqual(tree.around(x, z, height).map((t) => t.name), chosenBefore(origin, x, z, height, choice, areas), `${name}, ${i}`);
    }
  }
});

test('a tile knows its name, its place and those it is in', () => {
  for (const tile of new TileTree(BOSTON, WORLD_TILES, FLIGHTS[1][3]).around(0, 0, 50)) {
    assert.equal(tile.name, tileName(tile));
    assert.deepEqual(tile.rect, tileRect(BOSTON, tile));
    assert.deepEqual(tile.chain.map((t) => t.name), Array.from({ length: tile.z - WORLD_TILES.minZoom + 1 }, (_, i) => tileName(ancestorTile(tile, WORLD_TILES.minZoom + i))));
    assert.ok(tile.chain.at(-1) === tile);
  }
});

test('asked again, nothing is made anew, and a long way round the world does not pile up', () => {
  const tree = new TileTree(BOSTON, WORLD_TILES), first = [...tree.around(0, 0, 50)];
  tree.around(20_000, 0, 50);
  tree.around(0, 0, 50).forEach((tile, i) => { assert.ok(tile === first[i], tile.name); });
  for (let i = 0; i < 2000; i++) tree.around(i * 3000, 0, 0); // a fresh piece of ground each time
  const again = tree.around(0, 0, 50);
  assert.deepEqual(again.map((t) => t.name), first.map((t) => t.name));
  assert.ok(again.some((tile, i) => tile !== first[i]), 'those of long ago were let go');
});
