// The colour of cliffs in the aerial photo. Seen from above a wall is a few pixels wide, often in the shadow it had
// that day, and the game would stretch those down all of it: black, with streaks. So where the ground is steep and
// darker than a share of the ground further round, the photo is lifted to that, with all its own detail: how each
// pixel differs from the rock round it stays, in light and in colour. What the photo cannot see, the wall's ledges and
// clefts, comes from the heights where they are fine enough: what stands out is lighter, what lies back is darker.
//
// How steep the ground is and the colours round it are worked out once per z14 tile, by its pixels (some 8 m), and
// read by every zoom, so no edge shows between tiles.
import { elevation } from './elevation.ts';
import { kept } from './kept.ts';
import { tileBounds, type TileKey } from './simCore.ts';
import { TILE } from './tiles.ts';

const HOME = 14;
/** Raise it when the rules here change: the photo tiles with walls are made again, and no others. */
const VERSION = 3;
/** What a tile's photo says when it has walls. */
export const WALL_NOTE = ` walls ${VERSION}`;
/** Ground is a wall from 41 degrees on, wholly from 57, by how much its normal points up: as in the game's shader. */
const LEVEL = 0.75, WALL = 0.55;
/** The relief comes in with how little the photo sees of the ground: from LEVEL on, wholly from 70 degrees. A slope of 50 has its
 *  detail in the photo, and small ledges all over it: with a cliff's relief it looked like marble. */
const SHEER = 0.35;
/** A z14 tile with less of its ground as wall than this has none (some 60 x 60 m of 2 x 2 km). */
const LEAST = 0.001;
/** A tile is looked at closely only if between places this many pixels apart it rises more than ROUGH (rise over run): 20 m in 60. */
const STRIDE = 8, ROUGH = 0.35;
/** The colour round a wall is over this far, m, and the ground further round, which it is at least a share of as light. */
const NEAR = 24, WIDE = 200, SHARE = 0.85;
/** How much more or less than the rock round it a pixel may be, and what is added to both, so that black's noise is no pattern. */
const MOST = 1.9, FEWEST = 0.45, FAINT = 14;
/** A shadow is lit by the sky: a pixel darker than the ground further round (from the second share of its light on, wholly from the
 *  first) and bluer (by the third) takes that ground's colour, at its own light, or a lifted wall would be purple. */
const SHADOW = [0.5, 0.9] as const, BLUER = 0.25;
/** The relief: from which zoom, how far round a spot the wall's own surface is taken from, m, how much light standing out from it
 *  makes, by how far that is as a share of those metres, and the most it lightens and darkens. More light, and most of a cliff is at
 *  one or the other: black and white teeth, with dots along its edge. */
const RELIEF_ZOOM = 15, ROUND = [5, 14] as const, LIGHTER = 0.8, LIGHTEST = 0.3, DARKEST = 0.35;
/** A pixel's height is the mean of heights this close together, m, or it would be that of the one ledge its middle meets. */
const APART = 2;
/** The samples past the tile's edge, so that any place in it lies between four. */
const EDGE = 1, SIDE = TILE + 2 * EDGE;
/** The ground beside a wall lies in its shadow: it is lifted as the wall is, less and less up to this many pixels away (60 m). */
const BESIDE = 8;

type RawPhoto = (z: number, x: number, y: number) => Promise<Buffer | undefined>;
/** How much of a z14 tile's every pixel is wall, 0..1, is sheer enough for relief, and lies on or beside a wall, with EDGE more each way, rows from the north; none without walls. */
export type Walls = (home: TileKey) => Promise<{ sheer: Float32Array; beside: Float32Array } | undefined>;

const smooth = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
/** A z14 pixel's side, m. */
const cellOf = (home: TileKey) => { const b = tileBounds(home); return (b.east - b.west) * 111320 * Math.cos((b.south + b.north) / 2 * Math.PI / 180) / TILE; };

/** height: above the sea, at a pixel of zoom 14. */
export const wallsOf = (height = (px: number, py: number) => elevation(HOME, px, py)): Walls => kept(64, async (home) => {
  // Most tiles have none, and a few heights tell.
  const m = TILE / STRIDE + 1, few = await Promise.all(Array.from({ length: m * m }, (_, i) => height(home.x * TILE + i % m * STRIDE, home.y * TILE + Math.floor(i / m) * STRIDE)));
  const most = ROUGH * STRIDE * cellOf(home), rough = few.some((h, i) => (i % m < m - 1 && Math.abs(few[i + 1] - h) > most) || (i + m < few.length && Math.abs(few[i + m] - h) > most));
  if (!rough) return undefined;
  // One after another: 66,000 promises at once keep the garbage collector busier than the heights do the processor.
  const m2 = SIDE + 2 * BESIDE, n = m2 + 2, at = (i: number) => i - EDGE - BESIDE - 1 + 0.5, h = new Float64Array(n * n);
  for (let i = 0; i < h.length; i++) h[i] = await height(home.x * TILE + at(i % n), home.y * TILE + at(Math.floor(i / n)));
  const run = 2 * cellOf(home), sheer = new Float32Array(SIDE * SIDE), beside = new Float32Array(SIDE * SIDE);
  let sum = 0;
  for (let y = 0; y < m2; y++) for (let x = 0; x < m2; x++) {
    const i = (y + 1) * n + x + 1, up = 1 / Math.hypot(1, (h[i + 1] - h[i - 1]) / run, (h[i + n] - h[i - n]) / run);
    const wall = 1 - smooth(WALL, LEVEL, up), u0 = x - BESIDE, v0 = y - BESIDE;
    if (!wall) continue;
    if (u0 >= 0 && v0 >= 0 && u0 < SIDE && v0 < SIDE) {
      sum += wall;
      sheer[v0 * SIDE + u0] = 1 - smooth(SHEER, LEVEL, up);
    }
    for (let v = Math.max(0, y - 2 * BESIDE); v <= Math.min(SIDE - 1, y); v++) for (let u = Math.max(0, x - 2 * BESIDE); u <= Math.min(SIDE - 1, x); u++) {
      const far = Math.hypot(u + BESIDE - x, v + BESIDE - y) / BESIDE, k = v * SIDE + u;
      if (far < 1) beside[k] = Math.max(beside[k], wall * Math.min(1, 1.5 * (1 - far)));
    }
  }
  return sum < LEAST * SIDE * SIDE ? undefined : { sheer, beside };
});
const world = wallsOf();

const answers = new Map<string, boolean>();
/** Whether a photo tile (z12 or finer) is one that the walls change. */
export async function hasWalls({ z, x, y }: TileKey, walls: Walls = world): Promise<boolean> {
  const one = async (home: TileKey) => {
    const key = `${home.x}/${home.y}`;
    if (walls !== world) return !!await walls(home);
    if (!answers.has(key)) answers.set(key, !!await walls(home));
    return answers.get(key)!;
  };
  if (z >= HOME) return one({ z: HOME, x: x >> (z - HOME), y: y >> (z - HOME) });
  const many = 2 ** (HOME - z);
  for (let k = 0; k < many * many; k++) if (await one({ z: HOME, x: x * many + k % many, y: y * many + Math.floor(k / many) })) return true;
  return false;
}

/** The photo's average over a square of `half` pixels each way round every pixel: `add` has the sums from the corner on. */
function average(add: Float64Array, side: number, margin: number, half: number) {
  const out = new Float32Array(SIDE * SIDE * 3);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const cx = x - EDGE + margin, cy = y - EDGE + margin;
    const a = ((cy - half) * side + cx - half) * 4, b = a + (2 * half + 1) * 4, c = ((cy + half + 1) * side + cx - half) * 4, d = c + (2 * half + 1) * 4;
    const all = add[d + 3] - add[b + 3] - add[c + 3] + add[a + 3];
    for (let k = 0; k < 3; k++) out[(y * SIDE + x) * 3 + k] = all ? (add[d + k] - add[b + k] - add[c + k] + add[a + k]) / all : 0;
  }
  return out;
}

/** Numbers a spot that wallPainter keeps: three colours. */
const ROCK = 9;
const light = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;

/** The average over a square of `half` samples each way, of a grid n a side: that much smaller each way. */
function smoothed(h: Float32Array, n: number, half: number) {
  const add = new Float64Array((n + 1) ** 2), m = n - 2 * half, wide = 2 * half + 1, out = new Float32Array(m * m);
  for (let j = 0; j < n; j++) for (let i = 0, row = 0; i < n; i++) add[(j + 1) * (n + 1) + i + 1] = add[j * (n + 1) + i + 1] + (row += h[j * n + i]);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const a = j * (n + 1) + i, b = a + wide * (n + 1);
    out[j * m + i] = (add[b + wide] - add[b] - add[a + wide] + add[a]) / wide ** 2;
  }
  return out;
}

/** How light the relief makes every pixel of a photo tile, 1 where the ground is even. height: above the sea at a zoom's pixel. */
export async function reliefOf({ z, x, y }: TileKey, height = (at: number, px: number, py: number) => elevation(at, px, py, true, true)) {
  const cell = cellOf({ z, x, y }), halves = ROUND.map((m) => Math.max(1, Math.round(m / cell))), margin = Math.max(...halves), n = TILE + 2 * margin, h = new Float32Array(n * n);
  const parts = Math.max(1, Math.round(cell / APART)), all = n * parts;
  for (let j = 0; j < all; j++) {
    const row = await Promise.all(Array.from({ length: all }, (_, i) => height(z, x * TILE - margin + (i + 0.5) / parts, y * TILE - margin + (j + 0.5) / parts)));
    row.forEach((v, i) => { h[Math.floor(j / parts) * n + Math.floor(i / parts)] += v / parts ** 2; });
  }
  const means = halves.map((half) => smoothed(h, n, half)), out = new Float32Array(TILE * TILE);
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
    const at = (j + margin) * n + i + margin, up = 1 / Math.hypot(1, (h[at + 1] - h[at - 1]) / (2 * cell), (h[at + n] - h[at - n]) / (2 * cell));
    let light = 0;
    halves.forEach((half, k) => { light += (h[at] - means[k][(j + margin - half) * (n - 2 * half) + i + margin - half]) * up * LIGHTER / ROUND[k]; });
    out[j * TILE + i] = 1 + (light > 0 ? LIGHTEST * Math.tanh(light / LIGHTEST) : DARKEST * Math.tanh(light / DARKEST));
  }
  return out;
}

/** Gives the walls in a 256 x 256 RGB photo tile (z13 or finer) their colour, in place. photo: the same at any zoom. */
export function wallPainter(photo: RawPhoto, walls: Walls = world, relief: (tile: TileKey) => Promise<Float32Array> = (tile) => reliefOf(tile)) {
  /** The rock's colour as it is to be, as the photo has it, and the ground's further round. */
  const rocks = kept(64, async (home) => {
    const cell = cellOf(home), half = (m: number) => Math.max(1, Math.round((m / cell - 1) / 2)), margin = half(WIDE) + EDGE, side = TILE + 2 * margin + 1;
    const add = new Float64Array(side * side * 4), parts: (Buffer | undefined)[] = [];
    for (let k = 0; k < 9; k++) parts.push(await photo(HOME, home.x + k % 3 - 1, home.y + Math.floor(k / 3) - 1));
    for (let y = 1; y < side; y++) for (let x = 1; x < side; x++) {
      const px = x - 1 - margin + TILE, py = y - 1 - margin + TILE, part = parts[Math.floor(py / TILE) * 3 + Math.floor(px / TILE)];
      const from = ((py % TILE) * TILE + px % TILE) * 3, to = (y * side + x) * 4;
      const there = part && part[from] + part[from + 1] + part[from + 2] >= 6; // black: no photo
      for (let k = 0; k < 4; k++) add[to + k] = (there ? k < 3 ? part[from + k] : 1 : 0) + add[to - 4 + k] + add[to - side * 4 + k] - add[to - side * 4 - 4 + k];
    }
    const near = average(add, side, margin, half(NEAR)), wide = average(add, side, margin, half(WIDE)), out = new Float32Array(SIDE * SIDE * ROCK);
    for (let i = 0; i < SIDE * SIDE; i++) {
      const [r, g, b] = near.subarray(i * 3), [r2, g2, b2] = wide.subarray(i * 3), mean = light(r, g, b);
      const share = smooth(0.4, 1, mean / Math.max(SHARE * light(r2, g2, b2), 1));
      for (let k = 0; k < 3; k++) {
        out[i * ROCK + k] = SHARE * wide[i * 3 + k] * (1 - share) + near[i * 3 + k] * share;
        out[i * ROCK + 3 + k] = near[i * 3 + k];
        out[i * ROCK + 6 + k] = wide[i * 3 + k];
      }
    }
    return out;
  });
  return async (rgb: Buffer, z: number, x: number, y: number) => {
    const many = Math.max(1, 2 ** (HOME - z)), size = TILE / many, scale = 2 ** (HOME - z);
    let ledges: Float32Array | undefined;
    for (let part = 0; part < many * many; part++) {
      const px = (part % many) * size, py = Math.floor(part / many) * size;
      const home = { z: HOME, x: Math.floor((x + px / TILE) * scale), y: Math.floor((y + py / TILE) * scale) }, wall = await walls(home);
      if (!wall) continue;
      const rock = await rocks(home);
      if (z >= RELIEF_ZOOM) ledges ??= await relief({ z, x, y });
      for (let j = py; j < py + size; j++) for (let i = px; i < px + size; i++) {
        // Between the middles of the four z14 pixels round it.
        const u = (x * TILE + i + 0.5) * scale - home.x * TILE + EDGE - 0.5, v = (y * TILE + j + 0.5) * scale - home.y * TILE + EDGE - 0.5;
        const a = Math.floor(u), b = Math.floor(v), s = u - a, t = v - b, at = b * SIDE + a;
        const between = (c: Float32Array, n: number, k: number) =>
          (c[at * n + k] * (1 - s) + c[(at + 1) * n + k] * s) * (1 - t) + (c[(at + SIDE) * n + k] * (1 - s) + c[(at + SIDE + 1) * n + k] * s) * t;
        const share = between(wall.beside, 1, 0);
        if (share <= 0) continue;
        const to = (j * TILE + i) * 3, ledge = ledges ? 1 + (ledges[j * TILE + i] - 1) * between(wall.sheer, 1, 0) : 1;
        const own = [rgb[to], rgb[to + 1], rgb[to + 2]], ground = [6, 7, 8].map((k) => between(rock, ROCK, k)), lit = Math.max(1, light(ground[0], ground[1], ground[2]));
        const seen = own.map((c, k) => between(rock, ROCK, k) * Math.min(MOST, Math.max(FEWEST, (c + FAINT) / (between(rock, ROCK, 3 + k) + FAINT))));
        const bright = light(seen[0], seen[1], seen[2]), bluer = seen[2] / Math.max(1, bright) / Math.max(0.01, ground[2] / lit) - 1;
        const shadow = (1 - smooth(...SHADOW, light(own[0], own[1], own[2]) / lit)) * smooth(0, BLUER, bluer);
        for (let k = 0; k < 3; k++) {
          const rocky = seen[k] * (1 - shadow) + ground[k] * bright / lit * shadow;
          rgb[to + k] = Math.min(255, Math.round((own[k] * (1 - share) + rocky * share) * ledge));
        }
      }
    }
  };
}
