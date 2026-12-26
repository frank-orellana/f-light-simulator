// Keeps water level in the ground's meshes. A mesh may stray from the ground by metres where it is coarse, and a
// river then climbed its banks: the Charles stood 2 m too high at the Longfellow Bridge. Elevation data has lakes,
// rivers and the sea dead level, and no other ground is, so the heights themselves say where water is. Not the map
// (OpenStreetMap): its data stays out of the terrain (docs/DECISIONS.md).
import { elevation } from './elevation.ts';
import { mercatorPixel } from './tiles.ts';

/** How far a mesh may stray from the water, m. */
export const WATER_TOLERANCE = 0.3;
/** Heights this near to each other are level, m. */
const LEVEL = 0.02;
/** Coarser tiles than this one's are averages, of the banks too: water's height comes from finer ones. */
const FINE_ZOOM = 12;
/** How much finer, at most: 16 times as many of them to fetch. */
const FINER = 2;

/** The samples in a square of four that are level: 1; else 0. */
export function levelSamples(heights: Float32Array, size: number): Uint8Array {
  const level = new Uint8Array(size * size);
  for (let j = 0; j + 1 < size; j++) for (let i = 0; i + 1 < size; i++) {
    const at = j * size + i, four = [at, at + 1, at + size, at + size + 1], h = four.map((n) => heights[n]);
    if (Math.max(...h) - Math.min(...h) <= LEVEL) for (const n of four) level[n] = 1;
  }
  return level;
}

/** What each sample's error counts (core rtin.ts) in a mesh of this tolerance, so that water keeps to its own. */
export const waterWeights = (level: Uint8Array, tolerance: number) =>
  Float32Array.from(level, (is) => is ? Math.max(1, tolerance / WATER_TOLERANCE) : 1);

/** The height of level water at a place, for a tile too coarse to have it itself; none on land. */
export async function waterLevel(lat: number, lon: number, zoom: number): Promise<number | undefined> {
  if (zoom >= FINE_ZOOM) return undefined;
  const fine = Math.min(FINE_ZOOM, zoom + FINER), [x, y] = mercatorPixel(lat, lon, fine);
  const h = await Promise.all([[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => elevation(fine, x + i, y + j)));
  const sea = h.map((v) => Math.max(0, v));
  return Math.max(...sea) - Math.min(...sea) <= LEVEL ? sea[0] : undefined;
}
