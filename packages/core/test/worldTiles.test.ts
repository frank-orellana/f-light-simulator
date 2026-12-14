import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geoToLocal } from '../src/map.ts';
import {
  ancestorTile, sampleSubChunk, tileBounds, tileName, tileOf, tileRect, tilesAround, WORLD_TILES, type TileKey,
} from '../src/worldTiles.ts';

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

test('ancestorTile and sampleSubChunk map quadrants and heights accurately from z3/z6 to z9', () => {
  const z9 = tileOf(33.9425, -118.408, 9); // KLAX
  const z6 = ancestorTile(z9, 6);
  const z3 = ancestorTile(z9, 3);
  assert.deepEqual(z6, { z: 6, x: z9.x >> 3, y: z9.y >> 3 });
  assert.deepEqual(z3, { z: 3, x: z9.x >> 6, y: z9.y >> 6 });

  // Linear ramp on a z3 tile: height = 100 * u + 1000 * v (0 at SW, 1100 at NE).
  const size = 5, heights = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      heights[row * size + col] = 100 * (col / (size - 1)) + 1000 * (row / (size - 1));
    }
  }
  const parent: TileKey = { z: 3, x: 1, y: 3 };
  // North-west quarter at z4 (dx = 0, dy = 0): u in [0, 0.5], v in [0.5, 1.0].
  const nw = sampleSubChunk(parent, { size, heights }, { z: 4, x: 2, y: 6 }, 2);
  assert.equal(nw.size, 5);
  assert.ok(Math.abs(nw.heights[0] - 500) < 1e-4);                         // SW corner: u=0, v=0.5 -> 500
  assert.ok(Math.abs(nw.heights[4] - 550) < 1e-4);                         // SE corner: u=0.5, v=0.5 -> 550
  assert.ok(Math.abs(nw.heights[4 * 5 + 0] - 1000) < 1e-4);                // NW corner: u=0, v=1.0 -> 1000
  assert.ok(Math.abs(nw.heights[4 * 5 + 4] - 1050) < 1e-4);                // NE corner: u=0.5, v=1.0 -> 1050

  // South-east quarter at z4 (dx = 1, dy = 1): u in [0.5, 1.0], v in [0, 0.5].
  const se = sampleSubChunk(parent, { size, heights }, { z: 4, x: 3, y: 7 }, 2);
  assert.ok(Math.abs(se.heights[0] - 50) < 1e-4);                          // SW corner: u=0.5, v=0 -> 50
  assert.ok(Math.abs(se.heights[4 * 5 + 4] - 600) < 1e-4);                 // NE corner: u=1.0, v=0.5 -> 600
});

test('tilesAround splits deeper inside a DetailZone without gaps or overlaps', () => {
  const base = tilesAround(ORIGIN, 0, 0, 100, WORLD_TILES);
  assert.equal(Math.max(...base.map((t) => t.z)), WORLD_TILES.maxZoom);

  const fine = tilesAround(ORIGIN, 0, 0, 100, WORLD_TILES, [
    { name: 'hub', x: 0, z: 0, radius: 2500, maxZoom: 15 },
  ]);
  assert.equal(Math.max(...fine.map((t) => t.z)), 15);
  // Tiles far outside the detail zone still cap at z13 (or coarser by distance).
  const farZooms = fine
    .filter((t) => {
      const r = tileRect(ORIGIN, t);
      return Math.hypot((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2) > 6000;
    })
    .map((t) => t.z);
  assert.ok(farZooms.every((z) => z <= WORLD_TILES.maxZoom));
  // No tile is an ancestor of another (no overlap).
  const keys = new Set(fine.map(tileName));
  for (const t of fine) {
    for (let z = t.z - 1; z >= WORLD_TILES.minZoom; z--) {
      assert.equal(keys.has(tileName(ancestorTile(t, z))), false);
    }
  }
});
