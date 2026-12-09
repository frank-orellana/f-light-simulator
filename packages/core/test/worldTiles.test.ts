import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geoToLocal } from '../src/map.ts';
import { tileBounds, tileName, tileOf, tileRect, tilesAround, type TileKey } from '../src/worldTiles.ts';

const ORIGIN = { lat: 42.0984, lon: -70.6722, elevation: 3 }; // Marshfield

test('a place is inside its tile, at every zoom', () => {
  for (let z = 0; z <= 16; z++) {
    const t = tileOf(ORIGIN.lat, ORIGIN.lon, z);
    const b = tileBounds(t);
    assert.ok(b.west <= ORIGIN.lon && ORIGIN.lon < b.east && b.south <= ORIGIN.lat && ORIGIN.lat < b.north, tileName(t));
  }
  assert.deepEqual(tileOf(0.1, 0.1, 1), { z: 1, x: 1, y: 0 }); // north-east quarter
  assert.deepEqual(tileOf(89.9, -180, 3), { z: 3, x: 0, y: 0 }); // clamped to Mercator's edge
  assert.equal(tileOf(10, 180, 3).x, 0); // the antimeridian wraps
});

test('tiles are about square on the ground, and their children split them in four', () => {
  const t = tileOf(ORIGIN.lat, ORIGIN.lon, 12);
  const r = tileRect(ORIGIN, t);
  const w = r.x1 - r.x0, h = r.z1 - r.z0;
  assert.ok(Math.abs(w / h - 1) < 0.01, `${w} x ${h}`);
  assert.ok(Math.abs(w - 7257) < 50, `${w} m`); // 40 075 km / 4096 x cos(42.1°)
  const child = tileRect(ORIGIN, { z: 13, x: t.x * 2 + 1, y: t.y * 2 + 1 }); // south-east
  assert.ok(Math.abs(child.x1 - r.x1) < 1e-6 && Math.abs(child.z0 - r.z0) < 1e-6);
});

test('tiles around a camera: no gaps or overlaps, fine under it, coarse far away', () => {
  const choice = { minZoom: 8, maxZoom: 14, reach: 30000, split: 1.5 };
  const tiles = tilesAround(ORIGIN, 0, 0, 100, choice);
  const rects = tiles.map((t) => ({ t, ...tileRect(ORIGIN, t) }));
  // Sample points on a grid within reach: each in exactly one tile.
  for (let x = -20000; x <= 20000; x += 1234) {
    for (let z = -20000; z <= 20000; z += 1234) {
      const holding = rects.filter((r) => r.x0 <= x && x < r.x1 && r.z0 <= z && z < r.z1);
      assert.equal(holding.length, 1, `${x}, ${z}: ${holding.map((r) => tileName(r.t))}`);
    }
  }
  const zoomAt = (x: number, z: number) => rects.find((r) => r.x0 <= x && x < r.x1 && r.z0 <= z && z < r.z1)!.t.z;
  assert.equal(zoomAt(0, 0), 14);
  assert.ok(zoomAt(15000, 15000) <= 12, `${zoomAt(15000, 15000)}`);
  assert.ok(tiles.length < 200, `${tiles.length} tiles`);
  // High up, the ground under the camera is coarser.
  const high = tilesAround(ORIGIN, 0, 0, 8000, choice);
  const under = (list: TileKey[]) => list.find((t) => {
    const r = tileRect(ORIGIN, t);
    return r.x0 <= 0 && 0 < r.x1 && r.z0 <= 0 && 0 < r.z1;
  })!.z;
  assert.ok(under(high) < 14);
  assert.deepEqual(geoToLocal(ORIGIN, ORIGIN.lat, ORIGIN.lon), [0, 0]);
});
