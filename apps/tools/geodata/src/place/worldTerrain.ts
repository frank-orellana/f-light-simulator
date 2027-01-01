// The world's terrain tiles (the simulator's core worldTiles.ts) around a place: every tile a
// camera within the square radius around it may draw (WORLD_TILES), with their coarser parents,
// each a terrain file of one chunk (core terrain.ts). Heights are metres above sea level (the
// sea clamped to 0), in rows from the south, sampled evenly in latitude and longitude over the
// tile, so they lie evenly in a map's local frame. Each tile keeps the fewest samples that hold
// its ground within a tolerance (the sea takes 3 x 3), simplified like the places' (core
// rtin.ts). Tiles already written are skipped. Shared by every place: written to
// <out>/z/x/y.bin (places/tiles/terrain by default), which the game reads as tiles/terrain/.
// Moved here from the simulator's old tools/maps (see git history).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { COARSE_ZOOMS, elevation, groundRange } from './elevation.ts';
import { levelledIn } from './levelled.ts';
import { levelSamples, waterLevel, waterWeights } from './levelWater.ts';
import {
  decodeTerrain, encodeTerrain, flattenToMesh, TILE_K, tileBounds, tileName, tileRect, tilesAround, WORLD_TILES,
  type GeoPoint, type TerrainChunk, type TileKey,
} from './simCore.ts';
import { mercatorPixel } from './tiles.ts';

/** How far the mesh may stray from the ground, as a share of the samples' spacing. */
const TOLERANCE = 1 / 16;

/** How far it may stray from ground levelled by hand, m: a road goes on to it. */
const LEVELLED_TOLERANCE = 0.1;

/** The tiles cameras within the square radius m around the origin may draw, and their parents. */
export function tilesNear(origin: GeoPoint, radius: number) {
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

/** Largest gap between a grid and the one made of every step-th sample, read between them; weights: how many times each one's counts (once each, none given). */
export function coarseError(heights: Float32Array, size: number, step: number, weights?: Float32Array) {
  const h = (r: number, c: number) => heights[r * size + c];
  let worst = 0;
  for (let j = 0; j < size; j++) {
    const j0 = Math.min(size - 1 - step, Math.floor(j / step) * step), tz = (j - j0) / step;
    for (let i = 0; i < size; i++) {
      const i0 = Math.min(size - 1 - step, Math.floor(i / step) * step), tx = (i - i0) / step;
      const south = h(j0, i0) + (h(j0, i0 + step) - h(j0, i0)) * tx;
      const north = h(j0 + step, i0) + (h(j0 + step, i0 + step) - h(j0 + step, i0)) * tx;
      const gap = Math.abs(south + (north - south) * tz - h(j, i));
      worst = Math.max(worst, weights ? gap * weights[j * size + i] : gap);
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
  const size = 2 ** TILE_K + 1, heights = new Float32Array(size * size), level = new Uint8Array(size * size);
  const byHand = new Set<number>(), levelled = levelledIn(tile, tileWidth(tile) / (size - 1));
  // All at once, so what has to be downloaded is asked for together.
  await Promise.all(Array.from(heights, async (_, n) => {
    const i = n % size, j = (n - i) / size;
    const lat = south + (north - south) * j / (size - 1), lon = west + (east - west) * i / (size - 1);
    const water = await waterLevel(lat, lon, tile.z);
    if (water !== undefined) level[n] = 1;
    const ground = water ?? Math.max(0, await elevation(tile.z, ...mercatorPixel(lat, lon, tile.z)));
    heights[n] = levelled?.(lat, lon, ground) ?? ground;
    if (Math.abs(heights[n] - ground) > 0.01) byHand.add(n);
  }));
  levelSamples(heights, size).forEach((is, n) => { level[n] |= is; });
  const weights = waterWeights(level, tolerance);
  for (const n of byHand) weights[n] = Math.max(weights[n], tolerance / LEVELLED_TOLERANCE);
  // The fewest samples that still hold the ground.
  let step = size - 1;
  while (step > 1 && coarseError(heights, size, step, weights) > tolerance) step /= 2;
  const chunk = every(heights, size, step);
  const triangles = flattenToMesh(chunk.heights, chunk.size, tolerance, every(weights, size, step).heights).triangles.length / 3;
  return { chunk, triangles };
}

/** A tile's width at its middle, m. */
function tileWidth(tile: TileKey) {
  const { south, north } = tileBounds(tile);
  const midLat = ((south + north) / 2) * Math.PI / 180;
  return Math.max(200, (40075017 * Math.cos(midLat)) / 2 ** tile.z);
}

/** Bakes a single origin-independent world terrain tile (z/x/y -> FLTR .bin bytes). */
export async function bakeSingleTerrainTile(tile: TileKey, width = tileWidth(tile)): Promise<Uint8Array> {
  const made = await bake(tile, (width / 2 ** TILE_K) * TOLERANCE);
  return encodeTerrain(1, width, [made.chunk]);
}

/** Bakes the world tiles within radius m of origin into outDir/z/x/y.bin, skipping those there unless force is set. */
export async function bakeWorldTiles(
  name: string,
  origin: GeoPoint,
  radius: number,
  outDir: string,
  options?: { force?: boolean },
) {
  const tiles = tilesNear(origin, radius);
  let written = 0, bytes = 0, triangles = 0;
  for (const [n, tile] of tiles.entries()) {
    const file = join(outDir, `${tileName(tile)}.bin`);
    if (!options?.force && existsSync(file)) continue;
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
  console.log(`\n${name}: ${tiles.length} world tiles within ${radius / 1000} km, ${written} written, `
    + `${(bytes / 1e6).toFixed(2)} MB, ${triangles} triangles`);
}

/** A baked height this far over or under all the ground a finer zoom has there is false, m. */
const FALSE_BY = 40;

/** How far a coarse baked tile's heights stand over and under the finer zoom's ground at most, m. */
export async function offGround(tile: TileKey, { size, heights }: TerrainChunk) {
  const { west, east, south, north } = tileBounds(tile);
  let over = 0, under = 0;
  await Promise.all(Array.from(heights, async (h, n) => {
    const i = n % size, j = (n - i) / size;
    const [px, py] = mercatorPixel(south + (north - south) * j / (size - 1), west + (east - west) * i / (size - 1), tile.z);
    const x = Math.floor(px - 0.5), y = Math.floor(py - 0.5); // the pixels it was read between, as elevation() does
    const near = (await Promise.all([[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => groundRange(tile.z, x + u, y + v)))).filter((r) => r !== undefined);
    if (!near.length) return;
    over = Math.max(over, h - Math.max(0, ...near.map((r) => r.high)));
    under = Math.max(under, Math.max(0, Math.min(...near.map((r) => r.low))) - h);
  }));
  return { over, under };
}

/** Looks for false peaks and holes in the coarse tiles baked in a folder, and with `fix` bakes those that have any again. */
export async function checkWorldTiles(dir: string, fix: boolean) {
  let tiles = 0, bad = 0;
  for (const z of COARSE_ZOOMS) {
    const folder = join(dir, String(z));
    if (!existsSync(folder)) continue;
    for (const name of readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.bin'))) {
      const [x, y] = name.replace('.bin', '').split(/[\\/]/).map(Number), tile = { z, x, y }, file = join(folder, name);
      const read = (data: Uint8Array) => decodeTerrain(Uint8Array.from(data).buffer);
      const old = read(readFileSync(file)), { over, under } = await offGround(tile, old.chunks[0]);
      tiles++;
      if (Math.max(over, under) <= FALSE_BY) continue;
      bad++;
      let line = `${tileName(tile)}: ${over.toFixed()} m over the ground, ${under.toFixed()} m under it`;
      if (fix) {
        const data = await bakeSingleTerrainTile(tile, old.chunk), now = await offGround(tile, read(data).chunks[0]);
        writeFileSync(file, data);
        line += `; baked again: ${now.over.toFixed()} and ${now.under.toFixed()} m`;
      }
      console.log(line);
    }
  }
  console.log(`${dir}: ${tiles} coarse tiles, ${bad} with false heights${fix ? ', baked again' : ''}`);
}
