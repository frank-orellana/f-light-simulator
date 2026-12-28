// Lights up the ground under a tall landmark's shadow in the aerial photo. The game draws the landmark and its
// shadow by its own sun: the photo's is a second one, the other way. It is done where the shadow is one clean
// shape whose colours in the sun are known; the shadows of trees are too ragged and too many.
//
// The shadow's outline comes from the landmark's sizes and the photo's sun. Inside, how bright each spot still is in
// the shade says what it is (lawn, path, paving), and so its colour in the sun, with a grain as of grass: the
// shade keeps none. Across the soft edge the colours of both sides meet. It is worked out once, at PATCH_ZOOM, as
// what to add to the photo, and every zoom reads that, so no edge shows between tiles.
import { localToGeo, tileBounds, type TileKey } from './simCore.ts';
import { TILE } from './tiles.ts';

/** Brightness in the shade (the mean of red, green and blue) and the colour in the sun, darkest first. */
type Ramp = readonly (readonly [number, readonly [number, number, number]])[];
interface PhotoShadow {
  /** Its middle in the photo, and how far the shadow of its every metre goes, m east and north. */
  lat: number; lon: number; throws: readonly [number, number];
  /** Half its side at each height, from the foot up: it is square and faces north. */
  sides: readonly (readonly [number, number])[];
  /** Paving goes this far round it, m; past it are lawns and paths. */
  paved: number; paving: Ramp; lawn: Ramp;
}
/** Colours read either side of the shadow's edge in the city's photo of 2025. Another photo needs others. */
const SHADOWS: readonly PhotoShadow[] = [{
  // The Washington Monument, by a sun 50 degrees up in the south-south-east.
  lat: 38.889473, lon: -77.035243, throws: [-0.408, 0.75], sides: [[0, 8.4], [152.4, 5.25], [169.1, 0.05]],
  paved: 37,
  paving: [[47.3, [111, 114, 118]], [56.2, [171, 176, 173]], [75, [240, 240, 238]]],
  lawn: [[38, [73, 81, 75]], [45.5, [89, 96, 85]], [57, [166, 161, 136]], [64, [219, 208, 179]], [80, [245, 240, 225]]],
}];
/** Raise it when the rules above change: the photo tiles that a shadow is on are made again, and no others. */
const VERSION = 1;

const PATCH_ZOOM = 19;
/** Half the width of the shadow's soft edge at the foot, and how much more at the tip, m; and the photo kept round the foot. */
const SOFT = 0.55, SOFTER = 0.85, FOOT_EDGE = 0.2;
/** How far from the edge the colours of its two sides are read, m. */
const BESIDE = 0.25;
/** The grain of grass: its sizes, m, and how much each varies. */
const GRAIN = [[0.5, 14], [1.3, 18], [3, 18], [8, 16]] as const;

type Point = readonly [number, number];
type RawPhoto = (z: number, x: number, y: number) => Promise<Buffer | undefined>;
/** Pixels of PATCH_ZOOM from (x, y) on in the world's own count, and what to add to their red, green and blue. */
interface Patch { x: number; y: number; w: number; h: number; add: Float32Array }

const smooth = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** The shadow's outline, counter-clockwise, m from its middle. */
export function shadowOutline({ throws, sides }: Pick<PhotoShadow, 'throws' | 'sides'>): Point[] {
  const points = sides.flatMap(([h, r]) => [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, z]): Point => [throws[0] * h + x, throws[1] * h + z]));
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const chain = (from: Point[]) => {
    const out: Point[] = [];
    for (const p of from) { while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop(); out.push(p); }
    return out.slice(0, -1);
  };
  return [...chain(points), ...chain(points.reverse())];
}
/** How far a point is inside the outline, m; less than 0 outside. */
const inside = (outline: readonly Point[], p: Point) => {
  let least = Infinity;
  for (const [i, a] of outline.entries()) { const b = outline[(i + 1) % outline.length]; least = Math.min(least, cross(a, b, p) / Math.hypot(b[0] - a[0], b[1] - a[1])); }
  return least;
};
/** The pixels of a zoom that a shadow is on. */
function pixelsOf(s: PhotoShadow, zoom: number, past = 4) {
  const outline = shadowOutline(s), all = TILE * 2 ** zoom, xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
  const pixel = (x: number, z: number) => {
    const [lat, lon] = localToGeo({ lat: s.lat, lon: s.lon, elevation: 0 }, x, z), sin = Math.sin(lat * Math.PI / 180);
    return [(lon + 180) / 360 * all, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * all];
  };
  const [x0, y0] = pixel(Math.min(...xs) - past, Math.max(...zs) + past), [x1, y1] = pixel(Math.max(...xs) + past, Math.min(...zs) - past);
  return { outline, middle: pixel(0, 0), x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1) };
}
const meets = (s: PhotoShadow, { z, x, y }: TileKey) => {
  const p = pixelsOf(s, z);
  return p.x1 > x * TILE && p.x0 < (x + 1) * TILE && p.y1 > y * TILE && p.y0 < (y + 1) * TILE;
};
/** What a cleaned photo tile says of the shadows on it; nothing where there are none. */
export const shadowNote = (tile: TileKey) => (SHADOWS.some((s) => meets(s, tile)) ? ` shadows ${VERSION}` : '');

const noise = (a: number, b: number) => { let h = Math.imul(a, 374761393) + Math.imul(b, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };
/** -0.5..0.5, changing smoothly over size m. */
function cloud(x: number, z: number, size: number) {
  const a = x / size + size * 7, b = z / size, i = Math.floor(a), j = Math.floor(b), f = a - i, g = b - j;
  return (noise(i, j) * (1 - f) + noise(i + 1, j) * f) * (1 - g) + (noise(i, j + 1) * (1 - f) + noise(i + 1, j + 1) * f) * g - 0.5;
}
function inTheSun(ramp: Ramp, light: number, k: number) {
  let i = 0;
  while (i < ramp.length - 2 && light > ramp[i + 1][0]) i++;
  const [[l0, c0], [l1, c1]] = [ramp[i], ramp[i + 1]], t = Math.min(1.1, Math.max(-0.6, (light - l0) / (l1 - l0)));
  return c0[k] + (c1[k] - c0[k]) * t;
}

async function patchOf(s: PhotoShadow, photo: RawPhoto): Promise<Patch> {
  const { outline, middle, x0, y0, x1, y1 } = pixelsOf(s, PATCH_ZOOM), w = x1 - x0, h = y1 - y0, raw = new Float32Array(w * h * 3);
  for (let ty = Math.floor(y0 / TILE); ty * TILE < y1; ty++) for (let tx = Math.floor(x0 / TILE); tx * TILE < x1; tx++) {
    const rgb = await photo(PATCH_ZOOM, tx, ty);
    if (!rgb) throw new Error(`no photo ${PATCH_ZOOM}/${tx}/${ty} of a landmark's shadow`);
    for (let y = Math.max(y0, ty * TILE); y < Math.min(y1, (ty + 1) * TILE); y++) for (let x = Math.max(x0, tx * TILE); x < Math.min(x1, (tx + 1) * TILE); x++) {
      for (let k = 0; k < 3; k++) raw[((y - y0) * w + x - x0) * 3 + k] = rgb[((y - ty * TILE) * TILE + x - tx * TILE) * 3 + k];
    }
  }
  const { north, south } = tileBounds({ z: PATCH_ZOOM, x: Math.floor(x0 / TILE), y: Math.floor(y0 / TILE) }), metres = (north - south) * 111320 / TILE;
  const long = Math.max(...outline.map((p) => Math.hypot(...p))), foot = s.sides[0][1] + FOOT_EDGE;
  const at = (i: number, j: number): Point => [(x0 + i + 0.5 - middle[0]) * metres, (middle[1] - y0 - j - 0.5) * metres];
  const deep = new Float32Array(w * h), soft = new Float32Array(w * h), own = new Uint8Array(w * h);
  for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q++) {
    const p = at(i, j);
    deep[q] = inside(outline, p);
    soft[q] = SOFT + SOFTER * Math.hypot(...p) / long;
    own[q] = Math.abs(p[0]) < foot && Math.abs(p[1]) < foot ? 1 : 0;
  }
  const lit = Float32Array.from(raw);
  for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q++) {
    if (deep[q] < soft[q] || own[q]) continue;
    let sum = 0, n = 0;
    for (let b = Math.max(0, j - 2); b <= Math.min(h - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(w - 1, i + 2); a++) {
      const r = b * w + a;
      if (deep[r] >= soft[r] && !own[r]) { sum += raw[r * 3] + raw[r * 3 + 1] + raw[r * 3 + 2]; n += 3; }
    }
    const [x, z] = at(i, j), ramp = Math.hypot(x, z) < s.paved ? s.paving : s.lawn, c = [0, 1, 2].map((k) => inTheSun(ramp, sum / n, k));
    const grass = 1 - 0.8 * smooth(110, 150, (c[0] + c[1] + c[2]) / 3);
    const grain = GRAIN.reduce((v, [size, much]) => v + cloud(x, z, size) * much, 0) * grass;
    for (let k = 0; k < 3; k++) lit[q * 3 + k] = c[k] + grain * (k === 2 ? 0.8 : 1);
  }
  const add = new Float32Array(w * h * 3);
  const pick = (x: number, z: number, k: number) => lit[(Math.min(h - 1, Math.max(0, Math.floor(middle[1] - y0 - z / metres))) * w + Math.min(w - 1, Math.max(0, Math.floor(middle[0] - x0 + x / metres)))) * 3 + k];
  for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q++) {
    const d = deep[q], half = soft[q];
    if (d <= -half || own[q]) continue;
    if (d >= half) { for (let k = 0; k < 3; k++) add[q * 3 + k] = lit[q * 3 + k] - raw[q * 3 + k]; continue; }
    // In the soft edge: from the colour outside it to the one inside, along the way in.
    const [x, z] = at(i, j), e = 0.2, u = inside(outline, [x + e, z]) - inside(outline, [x - e, z]), v = inside(outline, [x, z + e]) - inside(outline, [x, z - e]), l = Math.hypot(u, v) || 1;
    const t = (d + half) / 2 / half, to = half - d + BESIDE, from = half + d + BESIDE;
    for (let k = 0; k < 3; k++) add[q * 3 + k] = pick(x + u / l * to, z + v / l * to, k) * t + pick(x - u / l * from, z - v / l * from, k) * (1 - t) - raw[q * 3 + k];
  }
  return { x: x0, y: y0, w, h, add };
}

/** Takes the landmarks' shadows out of one 256 x 256 RGB part of the photo, in place. photo: as it came, at any zoom. */
export function shadowLifter(photo: RawPhoto, shadows: readonly PhotoShadow[] = SHADOWS) {
  const patches = new Map<PhotoShadow, Promise<Patch>>();
  return async (rgb: Buffer, z: number, x: number, y: number) => {
    for (const s of shadows) {
      if (!meets(s, { z, x, y })) continue;
      let one = patches.get(s);
      if (!one) { patches.set(s, one = patchOf(s, photo)); one.catch(() => patches.delete(s)); } // asked again next time
      const p = await one, many = 2 ** (PATCH_ZOOM - z), n = Math.max(1, many);
      for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
        const a = Math.floor((x * TILE + i) * many) - p.x, b = Math.floor((y * TILE + j) * many) - p.y;
        if (a + n <= 0 || b + n <= 0 || a >= p.w || b >= p.h) continue;
        const sum = [0, 0, 0];
        for (let v = Math.max(0, b); v < Math.min(p.h, b + n); v++) for (let u = Math.max(0, a); u < Math.min(p.w, a + n); u++) for (let k = 0; k < 3; k++) sum[k] += p.add[(v * p.w + u) * 3 + k];
        const to = (j * TILE + i) * 3;
        for (let k = 0; k < 3; k++) rgb[to + k] = Math.min(255, Math.max(0, Math.round(rgb[to + k] + sum[k] / (n * n))));
      }
    }
  };
}
