// Heights above sea level from Terrain Tiles on AWS (Mapzen's terrarium PNGs, free, no key),
// fetched once into the build cache (tiles.ts), the finest zooms' false holes filled and the coarse ones' false peaks
// and holes taken off by finer ones. Where a country has measured its own ground better than
// those tiles know it, the finer zooms take that instead: Switzerland (swissGround.ts), which has 30 m from
// space there, with the roofs and the bridges in it, and the United States (usgsGround.ts), whose data there is old.
// The players' devices never get these tiles.
// Moved here from the simulator's old tools/maps (see git history).
import { swissGround } from './swissGround.ts';
import { tile, TILE } from './tiles.ts';
import { usgsFine } from './usgsFine.ts';
import { usgsGround } from './usgsGround.ts';

/** The sources row these heights come from. */
export const TERRAIN_SOURCE = 'world-terrain-tiles-aws';
const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
/** The finest zoom the tiles have. */
export const MAX_ZOOM = 15;
/** From this zoom on (40 m between a tile's heights) a country's own ground is used. */
const OWN_ZOOM = 12;

/** The finest zoom without false holes, m: the finer ones have some, down to 32 km deep, a pixel to some hundred of them each. */
const WHOLE_ZOOM = 13;
/** A hole goes this far under the sea, m, where the whole zoom has land this much higher than it (real cliffs differ by more, but above the sea),
 *  or is one pixel that much lower than every one around it. */
const UNDER = -20, HIGHER = 40;

/** The pixels that may be the bottom of a false hole. */
function doubtful(heights: Float32Array) {
  const found: number[] = [], around = [-TILE - 1, -TILE, -TILE + 1, -1, 1, TILE - 1, TILE, TILE + 1];
  heights.forEach((h, i) => {
    const x = i % TILE, inside = x > 0 && x < TILE - 1 && i >= TILE && i < TILE * (TILE - 1);
    if (h < UNDER || (inside && around.every((d) => heights[i + d] > h + HIGHER))) found.push(i);
  });
  return found;
}

/** Fills the false holes of a tile's heights with what whole() says of a pixel; the low pixels around a hole belong to it. */
export function fillHoles(heights: Float32Array, whole: (x: number, y: number) => number) {
  const low = (i: number) => Math.max(0, heights[i]) < whole(i % TILE, Math.floor(i / TILE)) - HIGHER;
  const holes = doubtful(heights).filter(low), found = new Set(holes);
  for (const i of holes) {
    const x = i % TILE, y = Math.floor(i / TILE);
    for (let v = Math.max(0, y - 1); v <= Math.min(TILE - 1, y + 1); v++) {
      for (let u = Math.max(0, x - 1); u <= Math.min(TILE - 1, x + 1); u++) {
        const n = v * TILE + u;
        if (!found.has(n) && low(n)) { found.add(n); holes.push(n); } // and on from there
      }
    }
  }
  for (const i of holes) heights[i] = whole(i % TILE, Math.floor(i / TILE));
}

async function read(z: number, x: number, y: number) {
  const data = await tile('terrarium', TERRARIUM, z, x, y);
  const heights = Float32Array.from({ length: TILE * TILE }, (_, i) => data[i * 3] * 256 + data[i * 3 + 1] + data[i * 3 + 2] / 256 - 32768);
  if (z > WHOLE_ZOOM && doubtful(heights).length) {
    const by = 2 ** (z - WHOLE_ZOOM), parent = await terrarium(WHOLE_ZOOM, Math.floor(x / by), Math.floor(y / by));
    const spot = (v: number, t: number) => Math.min(TILE - 1.001, Math.max(0, ((t % by) * TILE + v + 0.5) / by - 0.5));
    fillHoles(heights, (px, py) => {
      const u = spot(px, x), v = spot(py, y), i = Math.floor(v) * TILE + Math.floor(u), tu = u % 1, tv = v % 1;
      return (parent[i] * (1 - tu) + parent[i + 1] * tu) * (1 - tv) + (parent[i + TILE] * (1 - tu) + parent[i + TILE + 1] * tu) * tv;
    });
  }
  return heights;
}

const decoded = new Map<string, Promise<Float32Array>>();
/** A tile's heights as they come, m over the sea, row by row from the north-west (its false holes filled past z13). */
export const terrarium = (z: number, x: number, y: number): Promise<Float32Array> => {
  const key = `${z}/${x}/${y}`;
  let data = decoded.get(key);
  if (!data) {
    data = read(z, x, y);
    decoded.set(key, data);
    if (decoded.size > 512) decoded.delete(decoded.keys().next().value!); // the oldest: memory stays bounded
  }
  return data;
};

/** The zooms with false peaks and holes, up to kilometres high, and the finer one without them that they are held to. */
export const COARSE_ZOOMS = [9, 10, 11];
const TRUE_ZOOM = 12;
/** Heights past these are no ground, m: z11 has a block of 32,767 near Boston. */
const DEEPEST = -500, HIGHEST = 9000;
export const isGround = (h: number) => h >= DEEPEST && h <= HIGHEST;

/** The lowest and the highest ground in each square of `by` pixels of a tile and in those around it; none: low over high. */
export function groundRanges(heights: Float32Array, by: number) {
  const n = TILE / by, low = new Float32Array(n * n).fill(Infinity), high = new Float32Array(n * n).fill(-Infinity);
  heights.forEach((h, i) => {
    if (!isGround(h)) return;
    const u = Math.floor(i % TILE / by), v = Math.floor(i / TILE / by);
    for (let y = Math.max(0, v - 1); y <= Math.min(n - 1, v + 1); y++) for (let x = Math.max(0, u - 1); x <= Math.min(n - 1, u + 1); x++) {
      const k = y * n + x;
      low[k] = Math.min(low[k], h);
      high[k] = Math.max(high[k], h);
    }
  });
  return { low, high };
}

const ranges = new Map<string, Promise<ReturnType<typeof groundRanges>>>();
/** The lowest and highest ground, by the finer zoom, about a pixel of a coarse one. undefined: a zoom that is not checked, or no ground there. */
export async function groundRange(z: number, x: number, y: number): Promise<{ low: number; high: number } | undefined> {
  if (!COARSE_ZOOMS.includes(z)) return undefined;
  // A pixel's own finer tile is enough, though its neighbours may lie in the next: that would be more to download.
  const by = 2 ** (TRUE_ZOOM - z), n = TILE / by, tx = Math.floor(x / n) % 2 ** TRUE_ZOOM, ty = Math.floor(y / n), key = `${tx}/${ty}/${by}`;
  let range = ranges.get(key);
  if (!range) {
    range = terrarium(TRUE_ZOOM, tx, ty).then((heights) => groundRanges(heights, by));
    ranges.set(key, range);
    if (ranges.size > 512) ranges.delete(ranges.keys().next().value!);
  }
  const { low, high } = await range, k = (y % n) * n + (x % n);
  return low[k] <= high[k] ? { low: low[k], high: high[k] } : undefined;
}

/**
 * Height above sea level (m) at a Web Mercator pixel of zoom z, between the tiles' pixels. A coarse zoom's stays
 * within what a finer one has there, so no false peak is left and no real one lost; `checked` false: as it comes.
 * `cell`: steep ground by the finest measure there is, its mean over this many metres, for what is seen from close by: it
 * is much to download. 0: without it.
 */
export async function elevation(z: number, px: number, py: number, checked = true, cell = 0) {
  const n = TILE * 2 ** z;
  if (z >= OWN_ZOOM) {
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * py / n))) * 180 / Math.PI, lon = px / n * 360 - 180;
    const own = await swissGround(lat, lon) ?? await usgsGround(lat, lon);
    const fine = own !== undefined && cell ? await usgsFine(lat, lon, cell) : undefined;
    if (own !== undefined) return fine ? own + (fine.height - own) * fine.share : own;
  }
  const x0 = Math.floor(px - 0.5), y0 = Math.min(n - 2, Math.max(0, Math.floor(py - 0.5)));
  const tx = px - 0.5 - x0, ty = Math.min(1, Math.max(0, py - 0.5 - y0));
  const at = async (x: number, y: number) => {
    x = ((x % n) + n) % n; // across the antimeridian
    const data = await terrarium(z, Math.floor(x / TILE), Math.floor(y / TILE));
    const h = data[(y % TILE) * TILE + (x % TILE)], range = checked ? await groundRange(z, x, y) : undefined;
    return range ? Math.min(range.high, Math.max(range.low, h)) : h;
  };
  const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
