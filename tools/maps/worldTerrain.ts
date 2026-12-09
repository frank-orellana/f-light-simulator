// The world's terrain tiles (core worldTiles.ts) around a place: every tile a camera within
// the square radius around it may draw (WORLD_TILES), with their coarser parents, each a terrain file of
// one chunk (core terrain.ts). Heights are metres above sea level (the sea clamped to 0), in
// rows from the south, sampled evenly in latitude and longitude over the tile, so they lie
// evenly in a map's local frame. Each tile keeps the fewest samples that hold its ground
// within a tolerance (the sea takes 3 x 3), simplified like the maps' (core rtin.ts).
// Tiles already written are skipped. Writes apps/web/public/tiles/terrain/z/x/y.bin, not kept
// in git: served from our host, never from the data providers.
//   pnpm world-terrain [map id | lat,lon] [radius km; default: the map's worldReach, or 10]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GeoPoint } from '../../packages/core/src/map.ts';
import { MAPS } from '../../packages/core/src/maps.ts';
import { flattenToMesh } from '../../packages/core/src/rtin.ts';
import { encodeTerrain } from '../../packages/core/src/terrain.ts';
import {
  TILE_K, tileBounds, tileName, tileRect, tilesAround, WORLD_TILES, type TileKey,
} from '../../packages/core/src/worldTiles.ts';
import { elevation } from './elevation.ts';
import { mercatorPixel } from './tiles.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'public', 'tiles', 'terrain');
/** How far the mesh may stray from the ground, as a share of the samples' spacing. */
const TOLERANCE = 1 / 16;

/** The tiles cameras within the square radius m around the origin may draw, and their parents. */
function tilesNear(origin: GeoPoint, radius: number) {
  const found = new Map<string, TileKey>();
  const add = (t: TileKey) => {
    for (; t.z >= WORLD_TILES.minZoom && !found.has(tileName(t)); t = { z: t.z - 1, x: t.x >> 1, y: t.y >> 1 }) {
      found.set(tileName(t), t);
    }
  };
  const step = 1000;
  for (let x = -radius; x <= radius; x += step) {
    for (let z = -radius; z <= radius; z += step) {
      for (const t of tilesAround(origin, x, z, 0, WORLD_TILES)) add(t);
    }
  }
  return [...found.values()].sort((a, b) => a.z - b.z || a.y - b.y || a.x - b.x);
}

/** Largest gap between a grid and the one made of every step-th sample, read between them. */
function coarseError(heights: Float32Array, size: number, step: number) {
  let worst = 0;
  for (let j = 0; j < size; j++) {
    const j0 = Math.min(size - 1 - step, Math.floor(j / step) * step), tz = (j - j0) / step;
    for (let i = 0; i < size; i++) {
      const i0 = Math.min(size - 1 - step, Math.floor(i / step) * step), tx = (i - i0) / step;
      const h = (r: number, c: number) => heights[r * size + c];
      const south = h(j0, i0) + (h(j0, i0 + step) - h(j0, i0)) * tx;
      const north = h(j0 + step, i0) + (h(j0 + step, i0 + step) - h(j0 + step, i0)) * tx;
      worst = Math.max(worst, Math.abs(south + (north - south) * tz - h(j, i)));
    }
  }
  return worst;
}

/** Every step-th sample, as a grid of its own. */
function every(heights: Float32Array, size: number, step: number) {
  const n = (size - 1) / step + 1, out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[j * n + i] = heights[j * step * size + i * step];
  return { size: n, heights: out };
}

async function bake(tile: TileKey, tolerance: number) {
  const { west, east, south, north } = tileBounds(tile);
  const size = 2 ** TILE_K + 1, heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    const lat = south + (north - south) * j / (size - 1);
    for (let i = 0; i < size; i++) {
      const [px, py] = mercatorPixel(lat, west + (east - west) * i / (size - 1), tile.z);
      heights[j * size + i] = Math.max(0, await elevation(tile.z, px, py));
    }
  }
  // The fewest samples that still hold the ground.
  let step = size - 1;
  while (step > 1 && coarseError(heights, size, step) > tolerance) step /= 2;
  const chunk = every(heights, size, step);
  const triangles = flattenToMesh(chunk.heights, chunk.size, tolerance).triangles.length / 3;
  return { chunk, triangles };
}

function where(arg: string | undefined): { name: string; origin: GeoPoint; reach?: number } {
  const map = MAPS.find((m) => m.id === (arg ?? 'marshfield'));
  if (map?.origin) return { name: map.id, origin: map.origin, reach: map.worldReach };
  const [lat, lon] = (arg ?? '').split(',').map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('usage: world-terrain [map id | lat,lon] [radius km]');
  return { name: `${lat},${lon}`, origin: { lat, lon, elevation: 0 } };
}

const { name, origin, reach } = where(process.argv[2]);
const radius = process.argv[3] ? Number(process.argv[3]) * 1000 : reach ?? 10000;
const tiles = tilesNear(origin, radius);
let written = 0, bytes = 0, triangles = 0;
for (const [n, tile] of tiles.entries()) {
  const file = join(OUT, `${tileName(tile)}.bin`);
  if (existsSync(file)) continue;
  const r = tileRect(origin, tile);
  const made = await bake(tile, (r.x1 - r.x0) / 2 ** TILE_K * TOLERANCE);
  const data = encodeTerrain(1, r.x1 - r.x0, [made.chunk]);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  written++;
  bytes += data.length;
  triangles += made.triangles;
  process.stdout.write(`\r${name}: ${n + 1}/${tiles.length} tiles`);
}
console.log(`\n${name}: ${tiles.length} tiles within ${radius / 1000} km, ${written} written, `
  + `${(bytes / 1e6).toFixed(2)} MB, ${triangles} triangles`);
