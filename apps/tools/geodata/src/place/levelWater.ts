// Keeps water level in the ground's meshes. A mesh may stray from the ground by metres where it is coarse, and a
// river then climbed its banks: the Charles stood 2 m too high at the Longfellow Bridge. Elevation data has lakes,
// rivers and the sea dead level, and no other ground is, so the heights themselves say where water is. Not the map
// (OpenStreetMap): its data stays out of the terrain (docs/DECISIONS.md).
import { elevation, isGround } from './elevation.ts';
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

/** How wide water is at least, m, to be told from an apron, which has level spots too. */
export const WIDE = 24;
/** The samples of open water: those in any square WIDE across that is level all over and, at its middle sample, water by `isWater`. */
export function openWater(heights: Float32Array, size: number, spacing: number, isWater: (i: number, j: number) => boolean): Uint8Array {
  const n = Math.max(1, Math.ceil(WIDE / spacing)), wet = new Uint8Array(size * size);
  for (let j = 0; j + n < size; j++) for (let i = 0; i + n < size; i++) {
    const h = heights[j * size + i];
    let low = h, high = h;
    for (let v = 0; v <= n && high - low <= LEVEL; v++) for (let u = 0; u <= n; u++) {
      const at = heights[(j + v) * size + i + u];
      low = Math.min(low, at); high = Math.max(high, at);
    }
    if (high - low <= LEVEL && isWater(i + n / 2, j + n / 2)) for (let v = 0; v <= n; v++) wet.fill(1, (j + v) * size + i, (j + v) * size + i + n + 1);
  }
  return wet;
}

/** What each sample's error counts (core rtin.ts) in a mesh of this tolerance, so that water keeps to its own. */
export const waterWeights = (level: Uint8Array, tolerance: number) =>
  Float32Array.from(level, (is) => is ? Math.max(1, tolerance / WATER_TOLERANCE) : 1);

/** The height of level water at a place, for a tile too coarse to have it itself; none on land. */
export async function waterLevel(lat: number, lon: number, zoom: number): Promise<number | undefined> {
  if (zoom >= FINE_ZOOM) return undefined;
  const fine = Math.min(FINE_ZOOM, zoom + FINER), [x, y] = mercatorPixel(lat, lon, fine);
  const h = await Promise.all([[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => elevation(fine, x + i, y + j, false)));
  const sea = h.map((v) => Math.max(0, v));
  return isGround(sea[0]) && Math.max(...sea) - Math.min(...sea) <= LEVEL ? sea[0] : undefined;
}

/** The water this near a bank this high may stray this much from its height, all m. */
const BANK_SIDE = 12, BANK = 1.5, BANK_TOLERANCE = 1.5;
/**
 * Lets the mesh stray at the banks that levelling an airport leaves round its water: followed as closely as
 * the rest, they cost several times the airport's whole ground. `water`: the samples left at its height. Not the land, whose
 * roads would sink with it, nor the grid's edges, which the next one shares.
 */
export function easeBanks(weights: Float32Array, heights: Float32Array, water: Uint8Array, size: number, spacing: number, tolerance: number): Float32Array {
  const n = Math.max(1, Math.floor(BANK_SIDE / spacing));
  return weights.map((weight, k) => {
    const i = k % size, j = (k - i) / size;
    if (!water[k] || !i || !j || i === size - 1 || j === size - 1) return weight;
    let low = Infinity, high = -Infinity;
    for (let v = Math.max(0, j - n); v <= Math.min(size - 1, j + n); v++) for (let u = Math.max(0, i - n); u <= Math.min(size - 1, i + n); u++) {
      const h = heights[v * size + u];
      low = Math.min(low, h); high = Math.max(high, h);
    }
    return high - low > BANK ? Math.min(weight, tolerance / BANK_TOLERANCE) : weight;
  });
}
