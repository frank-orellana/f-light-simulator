// Real ground heights for the maps (FieldMap.terrainFile, core terrain.ts): elevation tiles
// from Terrain Tiles on AWS (Mapzen's terrarium PNGs, free, no key), resampled onto square
// chunks around each map's origin, finer near its places that matter (FieldMap.pois) and
// coarser far away. Airports are levelled; the sea is clamped to sea level. Each chunk is
// then simplified to as few triangles as its tolerance allows, and the grid made to match
// (core rtin.ts), so the physics flies over what is drawn. Writes a terrain file into the web
// app's public folder. The players' devices get our file, never the tiles.
//   pnpm --filter @f-light/tools terrain [map id]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localToGeo, type FieldMap, type Poi } from '../../packages/core/src/map.ts';
import { MAPS } from '../../packages/core/src/maps.ts';
import { flattenToMesh } from '../../packages/core/src/rtin.ts';
import { encodeTerrain, type TerrainChunk } from '../../packages/core/src/terrain.ts';
import { mercatorPixel, tile, TILE, zoomFor } from './tiles.ts';

const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const MAX_ZOOM = 15;

/** Chunk side, m, and how many a side: 28 x 512 m covers the 14 km the scenery draws. */
const CHUNK = 512;
const COUNT = 28;

/**
 * How fine a chunk is, by how far it is from the nearest place that matters (0 when it
 * overlaps one): samples a side (2^k + 1) and how far the mesh may stray from the ground (m).
 */
function detail(distance: number): { k: number; tolerance: number } {
  if (distance <= 0) return { k: 7, tolerance: 0.3 }; // 4 m apart
  if (distance < 1500) return { k: 6, tolerance: 0.3 + distance / 1500 }; // 8 m
  if (distance < 4000) return { k: 5, tolerance: 2 }; // 16 m
  return { k: 4, tolerance: 4 }; // 32 m
}

/** Distance from a chunk (its square) to the edge of the nearest place, 0 if they overlap. */
function nearest(pois: readonly Poi[], x0: number, z0: number) {
  let best = Infinity;
  for (const p of pois) {
    const dx = Math.max(x0 - p.x, 0, p.x - (x0 + CHUNK)), dz = Math.max(z0 - p.z, 0, p.z - (z0 + CHUNK));
    best = Math.min(best, Math.max(0, Math.hypot(dx, dz) - p.radius));
  }
  return best;
}

const decoded = new Map<string, Promise<Buffer>>();
const terrarium = (z: number, x: number, y: number) => {
  const key = `${z}/${x}/${y}`;
  let data = decoded.get(key);
  if (!data) {
    data = tile('terrarium', TERRARIUM, z, x, y);
    decoded.set(key, data);
  }
  return data;
};

/** Height above sea level (m) at a Web Mercator pixel, between the tiles' pixels. */
async function elevation(z: number, px: number, py: number) {
  const x0 = Math.floor(px - 0.5), y0 = Math.floor(py - 0.5);
  const tx = px - 0.5 - x0, ty = py - 0.5 - y0;
  const at = async (x: number, y: number) => {
    const data = await terrarium(z, Math.floor(x / TILE), Math.floor(y / TILE));
    const i = ((y % TILE) * TILE + (x % TILE)) * 3;
    return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
  };
  const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/** Levels the airports: their height within radius, blending into the land over blend m. */
function level(pois: readonly Poi[], x: number, z: number, h: number) {
  for (const p of pois) {
    if (p.flatten === undefined) continue;
    const blend = p.blend ?? 300;
    const t = Math.min(1, Math.max(0, (Math.hypot(x - p.x, z - p.z) - p.radius) / blend));
    const keep = t * t * (3 - 2 * t);
    h = p.flatten + (h - p.flatten) * keep;
  }
  return h;
}

async function build(map: FieldMap) {
  const origin = map.origin!, pois = map.pois ?? [];
  const reach = COUNT * CHUNK / 2;
  const chunks: TerrainChunk[] = [];
  let triangles = 0, samples = 0;
  for (let cj = 0; cj < COUNT; cj++) {
    for (let ci = 0; ci < COUNT; ci++) {
      const x0 = -reach + ci * CHUNK, z0 = -reach + cj * CHUNK;
      const { k, tolerance } = detail(nearest(pois, x0, z0));
      const size = 2 ** k + 1, spacing = CHUNK / (size - 1);
      const zoom = zoomFor(origin.lat, spacing, MAX_ZOOM);
      const heights = new Float32Array(size * size);
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const x = x0 + i * spacing, z = z0 + j * spacing;
          const [px, py] = mercatorPixel(...localToGeo(origin, x, z), zoom);
          // Above the origin; the sea (and its floor) at sea level.
          const h = Math.max(0, await elevation(zoom, px, py)) - origin.elevation;
          heights[j * size + i] = level(pois, x, z, h);
        }
      }
      triangles += flattenToMesh(heights, size, tolerance).triangles.length / 3;
      samples += heights.length;
      chunks.push({ size, heights });
    }
    process.stdout.write(`\r${map.id}: ${cj + 1}/${COUNT} rows`);
  }
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'web', 'public', map.terrainFile!);
  mkdirSync(dirname(file), { recursive: true });
  const bytes = encodeTerrain(COUNT, CHUNK, chunks);
  writeFileSync(file, bytes);
  console.log(`\n${map.terrainFile}: ${samples} heights, ${triangles} triangles, ${(bytes.length / 1e6).toFixed(2)} MB`);
}

const only = process.argv[2];
for (const map of MAPS) {
  if (map.terrainFile && map.origin && (!only || only === map.id)) await build(map);
}
