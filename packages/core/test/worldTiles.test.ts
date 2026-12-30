import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geoToLocal } from '../src/map.ts';
import { tilesAround } from '../src/tileTree.ts';
import {
  ancestorTile, MAX_DETAIL_ZOOM, polygonMeetsRect, sampleSubChunk, skirtDepth, tileBounds, tileName, tileOf, tileRect,
  tilesNest, WORLD_TILES, WorldGround, type TileKey,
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

/** No tile is an ancestor of another: no overlaps. */
function noOverlaps(tiles: TileKey[]) {
  const keys = new Set(tiles.map(tileName));
  for (const t of tiles) {
    for (let z = t.z - 1; z >= WORLD_TILES.minZoom; z--) assert.equal(keys.has(tileName(ancestorTile(t, z))), false);
  }
}

test('polygonMeetsRect: inside, around, crossing and apart', () => {
  const square = [[0, 0], [100, 0], [100, 100], [0, 100]] as [number, number][];
  assert.ok(polygonMeetsRect(square, { x0: 40, z0: 40, x1: 60, z1: 60 }));      // the rect inside
  assert.ok(polygonMeetsRect(square, { x0: -50, z0: -50, x1: 150, z1: 150 }));  // the polygon inside
  assert.ok(polygonMeetsRect(square, { x0: 90, z0: -10, x1: 110, z1: 10 }));    // a corner in each
  assert.ok(polygonMeetsRect(square, { x0: 40, z0: -50, x1: 60, z1: 150 }));    // crossing, no corner in either
  assert.ok(!polygonMeetsRect(square, { x0: 101, z0: 0, x1: 200, z1: 100 }));   // beside it
  // An L: the rect in its notch meets nothing, though inside its bounding box.
  const ell = [[0, 0], [100, 0], [100, 30], [30, 30], [30, 100], [0, 100]] as [number, number][];
  assert.ok(!polygonMeetsRect(ell, { x0: 50, z0: 50, x1: 90, z1: 90 }));
  assert.ok(polygonMeetsRect(ell, { x0: 50, z0: 10, x1: 90, z1: 20 }));
});

test('tilesNest: a tile holds its children and grandchildren, not its neighbours\'', () => {
  const t = { z: 13, x: 2468, y: 3029 };
  assert.ok(tilesNest(t, t));
  assert.ok(tilesNest({ z: 15, x: 2468 * 4 + 3, y: 3029 * 4 }, t));
  assert.ok(tilesNest(t, { z: 15, x: 2468 * 4 + 3, y: 3029 * 4 }));
  assert.ok(!tilesNest({ z: 15, x: 2469 * 4, y: 3029 * 4 }, t));
});

test('tilesAround splits deeper where a detail polygon is, and not in the open beside it', () => {
  // A strip 3 km east, 600 m wide: the camera between it and a matching strip west that has no polygon.
  const strip = [[2700, -1500], [3300, -1500], [3300, 1500], [2700, 1500]] as [number, number][];
  const tiles = tilesAround(ORIGIN, 0, 0, 100, WORLD_TILES, { polygons: [{ points: strip, maxZoom: 15 }] });
  noOverlaps(tiles);
  const mirrored = strip.map(([x, z]) => [-x, z] as [number, number]);
  const meeting = (points: [number, number][]) => tiles.filter((t) => polygonMeetsRect(points, tileRect(ORIGIN, t))).map((t) => t.z);
  // Close to the camera, tiles split past z13 only where they meet the polygon.
  assert.ok(meeting(strip).some((z) => z > WORLD_TILES.maxZoom));
  assert.ok(meeting(mirrored).every((z) => z <= WORLD_TILES.maxZoom));
  assert.ok(tiles.filter((t) => t.z > WORLD_TILES.maxZoom).every((t) => polygonMeetsRect(strip, tileRect(ORIGIN, ancestorTile(t, t.z - 1)))));
  // A circle or polygon list given as before still works: an array is DetailZones.
  assert.deepEqual(tilesAround(ORIGIN, 0, 0, 100, WORLD_TILES, []), tilesAround(ORIGIN, 0, 0, 100, WORLD_TILES));
});

test('tilesAround streams a painted tile down to its own zoom, and nowhere else deeper', () => {
  const [lat, lon] = [ORIGIN.lat, ORIGIN.lon];
  const painted = tileOf(lat, lon, 15);
  const tiles = tilesAround(ORIGIN, 0, 0, 100, WORLD_TILES, { tiles: [{ ...painted, maxZoom: painted.z }] });
  noOverlaps(tiles);
  const deep = tiles.filter((t) => t.z > WORLD_TILES.maxZoom);
  assert.ok(deep.some((t) => tileName(t) === tileName(painted)));
  // Deeper tiles only on the way down to it: each is the painted tile or holds it... or a sibling split off on the way.
  for (const t of deep) assert.ok(tilesNest(ancestorTile(t, t.z - 1), painted), tileName(t));
  const z20 = tileOf(lat, lon, 20);
  const capped = tilesAround(ORIGIN, 0, 0, 0, WORLD_TILES, { tiles: [{ ...z20, maxZoom: 20 }] });
  noOverlaps(capped);
  assert.equal(Math.max(...capped.map((t) => t.z)), MAX_DETAIL_ZOOM);
  // Its maxZoom holds it back: 14 stops there.
  const held = tilesAround(ORIGIN, 0, 0, 100, WORLD_TILES, { tiles: [{ ...painted, maxZoom: 14 }] });
  assert.equal(Math.max(...held.map((t) => t.z)), 14);
});

test('the ground under a rectangle changes only with the tiles that meet it', () => {
  const ground = new WorldGround(ORIGIN), chunk = () => ({ size: 2, heights: new Float32Array(4) });
  const here = tileOf(ORIGIN.lat, ORIGIN.lon, 13), beside = { ...here, x: here.x + 1 }, r = tileRect(ORIGIN, here);
  const a = chunk(), b = chunk();
  assert.deepEqual(ground.chunksIn(r), []);
  ground.show(here, a);
  ground.show({ ...here, x: here.x + 5 }, b); // far away
  const inside = { x0: r.x0 + 1, z0: r.z0 + 1, x1: r.x1 - 1, z1: r.z1 - 1 };
  assert.equal(ground.chunksIn(inside).length, 1);
  assert.equal(ground.chunksIn(inside)[0], a);
  ground.show(beside, b);
  assert.equal(ground.chunksIn({ ...inside, x1: r.x1 + 1 }).length, 2);
  ground.hide(here);
  assert.deepEqual(ground.chunksIn(inside), []);
});

test('a level tile stored as two heights a side has no deeper skirt than a full one', () => {
  assert.equal(skirtDepth(3880, 2), skirtDepth(3880, 129));
  assert.ok(skirtDepth(3880, 2) < 10);
  assert.equal(skirtDepth(3880, 33), 3880 / 32 / 4); // coarse ground keeps a deep one
  assert.equal(skirtDepth(480, 129), 6);
});
