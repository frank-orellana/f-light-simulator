// Real ground heights for a place (the simulator's FieldMap.terrainFile, its core terrain.ts):
// elevation tiles (elevation.ts) resampled onto square chunks around the place's origin, finer
// near its places that matter (the manifest's flatten) and coarser far away. Airports are
// levelled; the sea is clamped to sea level. Each chunk is then simplified to as few triangles
// as its tolerance allows, and the grid made to match (core rtin.ts), so the physics flies over
// what is drawn. The players' devices get this file, never the tiles.
// Moved here from the simulator's old tools/maps (see git history).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { elevation, MAX_ZOOM } from './elevation.ts';
import { levelSamples, waterWeights } from './levelWater.ts';
import { encodeTerrain, flattenToMesh, localToGeo, type GeoPoint, type Poi, type TerrainChunk } from './simCore.ts';
import { mercatorPixel, zoomFor } from './tiles.ts';

/** Chunk side, m, and how many a side: 28 x 512 m covers the 14 km the scenery draws. */
const CHUNK = 512;
const COUNT = 28;
/** Half the side of the square the terrain covers, m. */
export const TERRAIN_HALF = COUNT * CHUNK / 2;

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

/** Writes the terrain file at outDir/file. */
export async function buildTerrain(origin: GeoPoint, pois: readonly Poi[], outDir: string, file: string) {
  const reach = TERRAIN_HALF;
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
      triangles += flattenToMesh(heights, size, tolerance, waterWeights(levelSamples(heights, size), tolerance)).triangles.length / 3;
      samples += heights.length;
      chunks.push({ size, heights });
    }
    process.stdout.write(`\rterrain: ${cj + 1}/${COUNT} rows`);
  }
  const path = join(outDir, file);
  mkdirSync(dirname(path), { recursive: true });
  const bytes = encodeTerrain(COUNT, CHUNK, chunks);
  writeFileSync(path, bytes);
  console.log(`\n${file}: ${samples} heights, ${triangles} triangles, ${(bytes.length / 1e6).toFixed(2)} MB`);
}
