// What the rules for the aerial photo (cleanPhoto.ts, photoLawns.ts, photoYards.ts, photoAirfields.ts) share: shapes of the map
// as cells of a tile, how far a cell is from them, uneven patterns, and the photo's colours evened out over some 50 m, the same on both sides of a tile's edge.
import { decodeMvtGeometryRings, type decodeLayers } from './openFreeMapBuildings.ts';
import { tileBounds, type TileKey } from './simCore.ts';
import { TILE } from './tiles.ts';
import { fillWater } from './waterTiles.ts';

/** Colours are kept for squares of this many pixels of the z14 photo (some 55 m), so many a side of its tile. */
export const SQUARE = 8, SIDE = TILE / SQUARE;
/** The colours beside a tile that go with it, in squares. */
const EDGE = 2;

export type Ring = readonly (readonly [number, number])[];
/** Part of the z14 tile as n x n cells: from (x, y) on it (0..1, y from the north), so many cells a tile. */
export interface Window { n: number; x: number; y: number; cells: number }

export const smooth = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

/** 0..1, the same each time for a pixel of the world. */
export const noise = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };

/** An uneven value, -1..1, that changes over size, at a place in the world: in no direction more than in another. */
export function patch(x: number, y: number, size: number, turn: number) {
  const c = Math.cos(turn) / size, s = Math.sin(turn) / size, u = x * c - y * s, v = x * s + y * c;
  const i = Math.floor(u), j = Math.floor(v), a = smooth(0, 1, u - i), b = smooth(0, 1, v - j);
  return ((noise(i, j) * (1 - a) + noise(i + 1, j) * a) * (1 - b) + (noise(i, j + 1) * (1 - a) + noise(i + 1, j + 1) * a) * b) * 2 - 1;
}
/** Patterns are as large as this, in parts of a z14 tile, 0.6 to 1.2 m each. */
export const UNITS = 2048;
/**
 * An uneven pattern of several sizes, -1..1, at a place in the world (in UNITS), in a photo whose pixels are so large: a spot smaller than a pixel would be
 * speckle. sizes: of each, how it is turned, and how much it counts.
 */
export function pattern(x: number, y: number, pixel: number, sizes: readonly (readonly [number, number, number])[]) {
  // Bent, or the largest size would show its squares.
  const bx = x + patch(x, y, 37, 0.9) * 9, by = y + patch(x + 911, y - 377, 37, 0.2) * 9;
  let sum = 0;
  for (const [size, turn, part] of sizes) if (size > pixel / 2) sum += patch(bx, by, size, turn) * part * smooth(0.5, 1.5, size / pixel);
  return sum;
}

/** How wide a tile is, m. */
export function metresOf(tile: TileKey) {
  const { west, east, south, north } = tileBounds(tile);
  return (east - west) * 111320 * Math.cos((south + north) / 2 * Math.PI / 180);
}
type Layers = ReturnType<typeof decodeLayers>;
type Tags = ReadonlyMap<string, unknown>;
const ringsOf = (geom: number[], extent: number) => decodeMvtGeometryRings(geom).map((r): Ring => r.map(([x, y]) => [x / extent, y / extent] as const));
/** The wanted shapes of one of the map's layers, in 0..1 of its tile, y from the north. */
export function mapShapes(layers: Layers, name: string, wanted: (tags: Tags, rings: Ring[]) => boolean = () => true): Ring[][] {
  const layer = layers.get(name);
  return (layer?.features ?? []).filter((f) => f.type === 3).map((f) => ({ f, rings: ringsOf(f.geom, layer!.extent) })).filter(({ f, rings }) => wanted(f.tags, rings)).map(({ rings }) => rings);
}
export interface MapLine { points: Ring; half: number }
/** Its lines, with half of how wide each is, in the same measure; none that are 0 wide. */
export function mapLines(layers: Layers, name: string, halfOf: (tags: Tags) => number): MapLine[] {
  const layer = layers.get(name);
  return (layer?.features ?? []).flatMap((f) => {
    const half = f.type === 2 ? halfOf(f.tags) : 0;
    return half ? ringsOf(f.geom, layer!.extent).map((points) => ({ points, half })) : [];
  });
}
/** Whether a photo tile meets the shapes of its tile of zoom home, or of those it covers. */
export async function meets({ z, x, y }: TileKey, home: number, shapes: (tile: TileKey) => Promise<readonly (readonly Ring[])[] | undefined>): Promise<boolean> {
  const n = 2 ** Math.abs(home - z);
  if (z < home) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if ((await shapes({ z: home, x: x * n + i, y: y * n + j }))?.length) return true;
    return false;
  }
  const at = { z: home, x: Math.floor(x / n), y: Math.floor(y / n) }, u = x / n - at.x, v = y / n - at.y;
  return !!(await shapes(at))?.some((rings) => rings.some((r) => {
    const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
    return Math.max(...xs) > u && Math.min(...xs) < u + 1 / n && Math.max(...ys) > v && Math.min(...ys) < v + 1 / n;
  }));
}

/** Marks a window's cells whose middle is in the shape (holes too). */
export function fill(mask: Uint8Array, w: Window, rings: readonly Ring[]) {
  const at = rings.map((r) => r.map(([x, y]) => [(x - w.x) * w.cells, (y - w.y) * w.cells] as const));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const r of at) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 > 0 && y1 > 0 && x0 < w.n && y0 < w.n) fillWater(mask, w.n, at, w.n);
}
/** Marks those within half of a line; mask rows from the south, as fill's. */
export function stroke(mask: Uint8Array, { n, x, y, cells }: Window, points: Ring, half: number) {
  const r = Math.max(half * cells, 0.7), at = points.map(([a, b]) => [(a - x) * cells, (b - y) * cells] as const);
  for (let i = 0; i + 1 < at.length; i++) {
    const [ax, ay] = at[i], [bx, by] = at[i + 1], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1;
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx) - r)), i1 = Math.min(n - 1, Math.ceil(Math.max(ax, bx) + r));
    const j0 = Math.max(0, Math.floor(Math.min(ay, by) - r)), j1 = Math.min(n - 1, Math.ceil(Math.max(ay, by) + r));
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
      const px = k + 0.5 - ax, py = j + 0.5 - ay, t = Math.min(1, Math.max(0, (px * dx + py * dy) / l));
      if (Math.hypot(px - t * dx, py - t * dy) <= r) mask[(n - 1 - j) * n + k] = 1;
    }
  }
}
/** How far each cell is from the nearest marked one, in cells; far: from the nearest that is not. */
export function distance(mask: Uint8Array, n: number, not = false): Float32Array {
  const d = new Float32Array(n * n), DIAGONAL = Math.SQRT2;
  for (let i = 0; i < d.length; i++) d[i] = (mask[i] !== 0) !== not ? 0 : 1e6;
  const near = (i: number, j: number, step: number) => { if (d[j] + step < d[i]) d[i] = d[j] + step; };
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) {
    if (x) near(i, i - 1, 1);
    if (y) { near(i, i - n, 1); if (x) near(i, i - n - 1, DIAGONAL); if (x < n - 1) near(i, i - n + 1, DIAGONAL); }
  }
  for (let y = n - 1, i = n * n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--, i--) {
    if (x < n - 1) near(i, i + 1, 1);
    if (y < n - 1) { near(i, i + n, 1); if (x < n - 1) near(i, i + n + 1, DIAGONAL); if (x) near(i, i + n - 1, DIAGONAL); }
  }
  return d;
}

/** The colours of side x side squares: each its own as far as it has any, the rest from ever larger ones round it. */
export function spread(sum: Float32Array, side: number): Float32Array {
  const out = new Float32Array(side * side * 3), half = side >> 1;
  let wider: Float32Array | undefined;
  if (side % 2 === 0) {
    const four = new Float32Array(half * half * 4);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) for (let k = 0; k < 4; k++) four[((y >> 1) * half + (x >> 1)) * 4 + k] += sum[(y * side + x) * 4 + k] / 4;
    wider = spread(four, half);
  }
  const mean = [0, 0, 0, 0];
  if (!wider) for (let i = 0; i < sum.length; i++) mean[i % 4] += sum[i];
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const at = (y * side + x) * 4, all = sum[at + 3], own = Math.min(1, all / (SQUARE * SQUARE) * 4);
    for (let k = 0; k < 3; k++) {
      const rest = own === 1 ? 0 : wider ? between(wider, half, (x + 0.5) / 2, (y + 0.5) / 2, k) : mean[3] ? mean[k] / mean[3] : 0;
      out[(y * side + x) * 3 + k] = (all ? own * sum[at + k] / all : 0) + (1 - (all ? own : 0)) * rest;
    }
  }
  return out;
}
/** The colour at (x, y) in squares, between the middles of the four round it. */
function between(c: Float32Array, side: number, x: number, y: number, k: number) {
  const u = Math.min(side - 1, Math.max(0, x - 0.5)), v = Math.min(side - 1, Math.max(0, y - 0.5)), i = Math.min(side - 2, Math.floor(u)), j = Math.min(side - 2, Math.floor(v));
  if (side < 2) return c[k];
  const a = u - i, b = v - j, at = (j * side + i) * 3 + k;
  return (c[at] * (1 - a) + c[at + 3] * a) * (1 - b) + (c[at + side * 3] * (1 - a) + c[at + side * 3 + 3] * a) * b;
}

/** The colour at a place on a tile (0..1, y from the north), one of red, green and blue. */
export type ColourAt = (x: number, y: number, k: number) => number;
/**
 * A z14 tile's colours, from what of gives for it and the eight round it: red, green, blue and how much there is of
 * them for each square, rows from the north. Each square is evened out with its neighbours, so none
 * shows; not so with even = false, which keeps what is one square wide.
 */
export async function coloursRound(tile: TileKey, of: (tile: TileKey) => Promise<Float32Array>, even = true): Promise<ColourAt> {
  const all = SIDE * 3, sum = new Float32Array(all * all * 4);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const part = await of({ z: tile.z, x: tile.x + i - 1, y: tile.y + j - 1 });
    for (let y = 0; y < SIDE; y++) sum.set(part.subarray(y * SIDE * 4, (y + 1) * SIDE * 4), ((j * SIDE + y) * all + i * SIDE) * 4);
  }
  const c = spread(sum, all), side = SIDE + 2 * EDGE, from = SIDE - EDGE, out = new Float32Array(side * side * 3);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) for (let k = 0; k < 3; k++) {
    let v = even ? 0 : c[((from + y) * all + from + x) * 3 + k];
    if (even) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) v += c[((from + y + b) * all + from + x + a) * 3 + k] * (2 - Math.abs(a)) * (2 - Math.abs(b)) / 16;
    out[(y * side + x) * 3 + k] = v;
  }
  return (x, y, k) => between(out, side, x * SIDE + EDGE, y * SIDE + EDGE, k);
}

export type RawPhoto = (z: number, x: number, y: number) => Promise<Buffer | undefined>;
/**
 * The ground's own colour for each square of a z14 tile and how much there is of it, as coloursRound takes it, from the photo one zoom finer.
 * cells: the ground's, 2 TILE a side, rows from the south; wanted: whether a colour there is one of it.
 */
export async function groundColours(photo: RawPhoto, home: TileKey, cells: Uint8Array, wanted?: (r: number, g: number, b: number) => boolean): Promise<Float32Array> {
  const out = new Float32Array(SIDE * SIDE * 4), n = TILE * 2, size = SQUARE * 2;
  const parts = await Promise.all([0, 1, 2, 3].map((k) => photo(home.z + 1, home.x * 2 + k % 2, home.y * 2 + (k >> 1))));
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const found: [number, number, number, number][] = [];
    for (let j = y * size; j < (y + 1) * size; j++) for (let i = x * size; i < (x + 1) * size; i++) {
      if (!cells[(n - 1 - j) * n + i]) continue;
      const part = parts[(j >= TILE ? 2 : 0) + (i >= TILE ? 1 : 0)], at = (j % TILE * TILE + i % TILE) * 3;
      if (part && (!wanted || wanted(part[at], part[at + 1], part[at + 2]))) found.push([part[at], part[at + 1], part[at + 2], part[at] + part[at + 1] + part[at + 2]]);
    }
    // Not its trees' shadows, nor what is bright on it.
    const middle = found.map((p) => p[3]).sort((a, b) => a - b)[found.length >> 1], to = (y * SIDE + x) * 4;
    for (const p of found) if (p[3] > middle * 0.75 && p[3] < middle * 1.2) {
      for (let k = 0; k < 3; k++) out[to + k] += p[k] / 4;
      out[to + 3] += 1 / 4;
    }
  }
  return out;
}

/** Works on a part of a photo, 256 x 256 RGB: size pixels from (px, py) on, which lie on the z14 tile home. */
export type PaintPart = (rgb: Buffer, z: number, x: number, y: number, home: TileKey, px: number, py: number, size: number) => Promise<void>;
/** That for a photo tile of any zoom: once for each tile of zoom home that it covers, or the one that it is on. */
export const byHome = (zoom: number, part: PaintPart) => async (rgb: Buffer, z: number, x: number, y: number) => {
  if (z >= zoom) return part(rgb, z, x, y, { z: zoom, x: x >> (z - zoom), y: y >> (z - zoom) }, 0, 0, TILE);
  const many = 2 ** (zoom - z), size = TILE / many;
  for (let j = 0; j < many; j++) for (let i = 0; i < many; i++) await part(rgb, z, x, y, { z: zoom, x: x * many + i, y: y * many + j }, i * size, j * size, size);
};
