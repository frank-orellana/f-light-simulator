// The grass of airfields in the aerial photo. Photos of early spring show it as pale straw, with our trees in leaf
// round it (photoLawns.ts has the lawns). Between runways grass is rough: green in one spot, dry in the next. So the
// photo turns green in patches of some 2 to 60 m, and stays as it is between them.
//
// - Where it turns is the photo's own to say: what is darker or greener than the ground round it is where the water
//   stays, and turns first; what is paler stays dry. An uneven pattern of four sizes, turned and bent so that it never
//   repeats or lines up, does the rest.
// - Beside paving it is worn and dry. The map has the middle of runways and taxiways but not how wide they are, so what is grey in
//   the photo, against the straw round it, is paving: that keeps its photo, and so do markings, ditches, woods and earth.
// - Grass that is green in its photo stays as it is, and so does the ground of a desert's airfield.
//
// All of it is worked out for the z14 tile, or keyed to a place in the world: the same at every zoom, no edge between tiles.
import { decodeLayers, fetchCachedOpenFreeMapPbf } from './openFreeMapBuildings.ts';
import { kept } from './kept.ts';
import { coloursRound, distance, fill, mapLines, mapShapes, meets, metresOf, noise, SIDE, smooth, SQUARE, stroke, type MapLine, type Ring } from './photoMask.ts';
import type { TileKey } from './simCore.ts';
import { TILE } from './tiles.ts';

const HOME = 14;
/** Raise it when the rules here change: the photo tiles with an airfield are made again, and no others. */
const VERSION = 1;
/** What a tile's photo says when it has an airfield. */
export const AIRFIELD_NOTE = ` airfields ${VERSION}`;

/** Half of what is paved at least, m. */
const RUNWAY = 9, TAXIWAY = 4;
/** The ground is read from the photo one zoom finer than the home tile, so many cells a side, and so many past its edge. */
const CELLS = TILE * 2, PAST = 48;
/** The pattern is as large as this, in parts of a z14 tile, 0.6 to 1.2 m each: its sizes, how each is turned, and how much it counts. */
const UNITS = 2048, SIZES = [[61, 0.52, 0.32], [19, 1.31, 0.3], [5.3, 2.24, 0.5], [2.1, 0.93, 0.45]] as const;
/** So much darker than the ground round it (a share), or greener (green less red), is as wet as can be. */
const DARKER = 0.1, GREENER_BY = 7;
/** How much the photo and the pattern count, and from where to where it turns green. */
const PHOTO = 0.5, PATTERN = 1.5, TURN = [-0.42, 0.5] as const;
/** How green the driest and the greenest are. */
const LEAST = 0.22, MOST = 0.95;
/** Grass is mown so far from what the map says is paved, m, from and to: past that an airfield is woods, marsh or fields. */
const MOWN = [100, 160] as const;
/** Paving's edge is worn from and to so far, m; and the edge of other things and of the airfield is soft over this. */
const WORN = [1, 9] as const, SOFT = 4, BORDER = 14;
/** Its red, green and blue from its light, as shares of that: where it is dry and where it is lush. */
const DRY = [0.075, 0.095, -0.17] as const, LUSH = [0.015, 0.15, -0.165] as const;
/** Its light, as a share of the straw's; from and to. How much of the photo's light and dark stays, a power, and of how a spot's colour differs. */
const LIT = 0.76, DARKEST = 80, LIGHTEST = 126, LIGHT = 0.9, OWN = 0.6;
/** Straw is this much redder than blue, a share of its light: less is not told from paving. And what has this share of the straw's is paving. */
const STRAW = [0.05, 0.09] as const, GREY = [0.4, 0.68] as const;
/** Greener than red by so much, a share, it is green already; redder by so much, it is earth or sand; and its light if too pale to be grass. */
const GREEN = [0.05, 0.12] as const, EARTH = [19, 27] as const, PALE = [178, 195] as const;
/** What is so much of the light round it is a ditch, a wood or a shadow, or a marking. */
const DARK = [0.6, 0.78] as const, BRIGHT = [1.18, 1.35] as const;

type RawPhoto = (z: number, x: number, y: number) => Promise<Buffer | undefined>;
/** What the map has on a z14 tile, in 0..1 of it, y from the north. */
export interface AirfieldMap {
  metres: number;
  fields: readonly (readonly Ring[])[];
  /** Runways, taxiways and aprons. */
  paving: readonly (readonly Ring[])[]; lines: readonly MapLine[];
  /** What else lies on it and is no grass. */
  other: readonly (readonly Ring[])[]; roads: readonly MapLine[];
}
export type AirfieldMaps = (home: TileKey) => Promise<AirfieldMap | undefined>;

/** The map's airfields and what lies on them; none where there is none. */
export async function airfieldMap(home: TileKey): Promise<AirfieldMap | undefined> {
  const pbf = await fetchCachedOpenFreeMapPbf(home);
  if (!pbf) return undefined;
  const air = decodeLayers(pbf, ['aeroway']), of = (...kinds: string[]) => (tags: ReadonlyMap<string, unknown>) => kinds.includes(String(tags.get('class')));
  const fields = mapShapes(air, 'aeroway', of('aerodrome'));
  if (!fields.length) return undefined;
  const layers = decodeLayers(pbf, ['landcover', 'landuse', 'transportation', 'water', 'building']), metres = metresOf(home);
  return {
    metres, fields,
    paving: mapShapes(air, 'aeroway', of('runway', 'taxiway', 'apron', 'helipad')),
    lines: mapLines(air, 'aeroway', (tags) => (tags.get('class') === 'runway' ? RUNWAY : tags.get('class') === 'taxiway' ? TAXIWAY : 0) / metres),
    roads: mapLines(layers, 'transportation', (tags) => (tags.get('brunnel') === 'tunnel' || of('transit', 'ferry')(tags) ? 0 : of('path', 'track')(tags) ? 1.5 : 4) / metres),
    other: [
      ...mapShapes(layers, 'transportation'), ...mapShapes(layers, 'water'), ...mapShapes(layers, 'building'),
      ...mapShapes(layers, 'landcover', (tags) => of('sand', 'rock', 'wetland', 'wood', 'farmland')(tags) || tags.get('subclass') === 'golf_course'),
      ...mapShapes(layers, 'landuse', of('playground', 'pitch', 'cemetery')),
    ],
  };
}
const world = kept(128, airfieldMap);

/** Whether a photo tile (z12 or finer) is one that an airfield changes. */
export const hasAirfields = (tile: TileKey, maps: AirfieldMaps = world) => meets(tile, HOME, async (home) => (await maps(home))?.fields);

/** An uneven value, -1..1, that changes over size, at a place in the world: in no direction more than in another. */
function patch(x: number, y: number, size: number, turn: number) {
  const c = Math.cos(turn) / size, s = Math.sin(turn) / size, u = x * c - y * s, v = x * s + y * c;
  const i = Math.floor(u), j = Math.floor(v), a = smooth(0, 1, u - i), b = smooth(0, 1, v - j);
  return ((noise(i, j) * (1 - a) + noise(i + 1, j) * a) * (1 - b) + (noise(i, j + 1) * (1 - a) + noise(i + 1, j + 1) * a) * b) * 2 - 1;
}
/** How green it is where the photo says nothing, -1..1, at a place in the world (in UNITS), in a photo whose pixels are so large: a spot smaller than a pixel would be speckle. */
function pattern(x: number, y: number, pixel: number) {
  // Bent, or the largest size would show its squares.
  const bx = x + patch(x, y, 37, 0.9) * 9, by = y + patch(x + 911, y - 377, 37, 0.2) * 9;
  let sum = 0;
  for (const [size, turn, part] of SIZES) if (size > pixel / 2) sum += patch(bx, by, size, turn) * part * smooth(0.5, 1.5, size / pixel);
  return sum;
}

/** What the photo shows of a tile's ground, rows from the north: red, green and blue of each cell, and whether it is grass by the map (1), or paving (2). */
interface Ground { rgb: Uint8Array; what: Uint8Array }
/** How far paving is, m, and that of the map alone, and how wet it looks, -1..1, at a place on the tile. */
type Read = (u: number, v: number) => { paving: number; known: number; wet: number };

/** The straw's red less blue, as a share of its light. */
const strawOf = (r: number, g: number, b: number) => (r - b) * 3 / Math.max(1, r + g + b);

/** Turns the grass of airfields in one 256 x 256 RGB part of the photo (a tile of zoom z, 13 or finer) green in patches, in place. photo: before it is cleaned. */
export function airfieldPainter(photo: RawPhoto, maps: AirfieldMaps = world) {
  const ground = kept(24, async (home): Promise<Ground | undefined> => {
    const map = await maps(home);
    if (!map) return undefined;
    const n = CELLS, w = { n, x: 0, y: 0, cells: n }, mask = new Uint8Array(n * n), off = new Uint8Array(n * n), paved = new Uint8Array(n * n);
    for (const rings of map.fields) fill(mask, w, rings);
    for (const rings of map.other) fill(off, w, rings);
    for (const { points, half } of map.roads) stroke(off, w, points, half);
    for (const rings of map.paving) fill(paved, w, rings);
    for (const { points, half } of map.lines) stroke(paved, w, points, half);
    const rgb = new Uint8Array(n * n * 3), what = new Uint8Array(n * n);
    const parts = await Promise.all([0, 1, 2, 3].map((k) => photo(HOME + 1, home.x * 2 + k % 2, home.y * 2 + (k >> 1))));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const part = parts[(j >= TILE ? 2 : 0) + (i >= TILE ? 1 : 0)], from = (j % TILE * TILE + i % TILE) * 3, to = j * n + i, c = (n - 1 - j) * n + i;
      if (!part) continue;
      for (let k = 0; k < 3; k++) rgb[to * 3 + k] = part[from + k];
      what[to] = paved[c] ? 2 : mask[c] && !off[c] ? 1 : 0;
    }
    return { rgb, what };
  });
  /** The straw's own colour for each square and how much there is of it (photoMask.ts). */
  const straw = kept(256, async (home) => {
    const out = new Float32Array(SIDE * SIDE * 4), g = await ground(home), size = SQUARE * 2;
    if (!g) return out;
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const found: [number, number, number, number][] = [], to = (y * SIDE + x) * 4;
      for (let j = y * size; j < (y + 1) * size; j++) for (let i = x * size; i < (x + 1) * size; i++) {
        const at = j * CELLS + i, [r, gr, b] = [g.rgb[at * 3], g.rgb[at * 3 + 1], g.rgb[at * 3 + 2]];
        if (g.what[at] === 1 && strawOf(r, gr, b) > STRAW[1]) found.push([r, gr, b, r + gr + b]);
      }
      const middle = found.map((p) => p[3]).sort((a, b) => a - b)[found.length >> 1];
      for (const p of found) if (p[3] > middle * 0.8 && p[3] < middle * 1.2) {
        const much = smooth(STRAW[1], STRAW[1] * 2, strawOf(p[0], p[1], p[2])) / 4; // yellowish concrete is hardly any
        for (let k = 0; k < 3; k++) out[to + k] += p[k] * much;
        out[to + 3] += much;
      }
    }
    return out;
  });
  const colours = kept(32, (home) => coloursRound(home, straw));

  const read = kept(16, async (home): Promise<Read> => {
    const n = CELLS + 2 * PAST, paved = new Uint8Array(n * n), mapped = new Uint8Array(n * n), light = new Float32Array(n * n), green = new Float32Array(n * n), own = await colours(home), metres = metresOf(home);
    const round = await Promise.all(Array.from({ length: 9 }, (_, k) => ground({ z: HOME, x: home.x + k % 3 - 1, y: home.y + Math.floor(k / 3) - 1 })));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = x - PAST + CELLS, j = y - PAST + CELLS, g = round[Math.floor(j / CELLS) * 3 + Math.floor(i / CELLS)], at = (j % CELLS) * CELLS + i % CELLS, to = y * n + x;
      if (!g) continue;
      const u = (x - PAST + 0.5) / CELLS, v = (y - PAST + 0.5) / CELLS, [r, gr, b] = [g.rgb[at * 3], g.rgb[at * 3 + 1], g.rgb[at * 3 + 2]], o = [own(u, v, 0), own(u, v, 1), own(u, v, 2)];
      const sum = o[0] + o[1] + o[2], grey = strawOf(r, gr, b) < strawOf(o[0], o[1], o[2]) * (GREY[0] + GREY[1]) / 2 && r + gr + b > sum * DARK[1];
      if (g.what[at] === 2) mapped[to] = 1;
      if (g.what[at] === 2 || (g.what[at] === 1 && grey)) paved[to] = 1;
      else if (g.what[at] === 1 && sum > 0) {
        light[to] = Math.min(1.5, Math.max(-1.5, (1 - (r + gr + b) / sum) / DARKER));
        green[to] = Math.min(1.5, Math.max(-1.5, (gr - r - o[1] + o[0]) / GREENER_BY));
      }
    }
    // A single grey cell is a pale tuft, not paving.
    const lone = (x: number, y: number) => { let c = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) c += paved[(y + b) * n + x + a]; return c < 5; };
    const real = paved.slice(), wet = new Float32Array(n * n);
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const at = y * n + x;
      if (paved[at] && lone(x, y)) real[at] = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) wet[at] += (light[at + b * n + a] * 0.65 + green[at + b * n + a] * 0.35) * (2 - Math.abs(a)) * (2 - Math.abs(b)) / 16;
    }
    const off = distance(real, n), far = distance(mapped, n), cell = metres / CELLS;
    const between = (of: Float32Array, x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, at = j * n + i; return (of[at] * (1 - a) + of[at + 1] * a) * (1 - b) + (of[at + n] * (1 - a) + of[at + n + 1] * a) * b; };
    return (u, v) => { const x = u * CELLS + PAST - 0.5, y = v * CELLS + PAST - 0.5; return { paving: between(off, x, y) * cell, known: between(far, x, y) * cell, wet: Math.min(1, Math.max(-1, between(wet, x, y))) }; };
  });

  async function part(rgb: Buffer, z: number, x: number, y: number, home: TileKey, px: number, py: number, size: number) {
    const map = await maps(home);
    if (!map) return;
    const cells = TILE * 2 ** (z - HOME), cell = map.metres / cells, edge = Math.ceil(BORDER / cell) + 1, n = size + 2 * edge;
    const x0 = z >= HOME ? (x * TILE) / cells - home.x : 0, y0 = z >= HOME ? (y * TILE) / cells - home.y : 0, w = { n, x: x0 - edge / cells, y: y0 - edge / cells, cells };
    const field = new Uint8Array(n * n), off = new Uint8Array(n * n), core = new Uint8Array(n * n);
    for (const rings of map.fields) fill(field, w, rings);
    if (!field.includes(1)) return;
    for (const rings of map.other) fill(off, w, rings);
    for (const { points, half } of map.roads) stroke(off, w, points, half);
    for (const rings of map.paving) fill(core, w, rings);
    for (const { points, half } of map.lines) stroke(core, w, points, half);
    const inside = distance(field, n, true), beside = distance(off, n), own = await colours(home), at14 = await read(home);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const at = (n - 1 - edge - j) * n + edge + i;
      if (!field[at] || off[at] || core[at]) continue;
      const u = x0 + (i + 0.5) / cells, v = y0 + (j + 0.5) / cells, to = ((py + j) * TILE + px + i) * 3;
      const o = [own(u, v, 0), own(u, v, 1), own(u, v, 2)], light = (o[0] + o[1] + o[2]) / 3, hue = strawOf(o[0], o[1], o[2]);
      const kind = smooth(...STRAW, hue) * (1 - smooth(...GREEN, (o[1] - o[0]) / Math.max(1, light))) * (1 - smooth(...EARTH, o[0] - o[1])) * (1 - smooth(...PALE, light));
      if (kind <= 0) continue;
      const [r, g, b] = [rgb[to], rgb[to + 1], rgb[to + 2]], here = Math.max(1, (r + g + b) / 3), times = here / light;
      const X = (home.x + u) * UNITS, Y = (home.y + v) * UNITS, uneven = pattern(X, Y, UNITS / cells), edges = uneven * 0.66, ragged = patch(X, Y, 4.1, 0.6);
      const { paving, known, wet } = at14(u, v);
      const worn = smooth(...WORN, paving + ragged * 1.5 + edges * 2);
      const share = kind * (1 - smooth(...MOWN, known + edges * 25)) * smooth(...GREY, strawOf(r, g, b) / hue) * smooth(...DARK, times) * (1 - smooth(...BRIGHT, times)) * (1 - smooth(...GREEN, (g - r) / here)) * (1 - smooth(8, 18, r - g - Math.max(4, o[0] - o[1])))
        * smooth(0, SOFT, (beside[at] - 0.5) * cell + ragged) * smooth(1, BORDER, (inside[at] - 0.5) * cell + ragged * 2 + edges * 4);
      if (share <= 0) continue;
      const lush = smooth(...TURN, wet * PHOTO + uneven * PATTERN) * worn, much = share * (LEAST + (MOST - LEAST) * lush);
      const lit = Math.min(LIGHTEST, Math.max(DARKEST, light * LIT)) * (1.18 - 0.18 * lush) * times ** LIGHT;
      for (let k = 0; k < 3; k++) {
        // Where the straw has less blue still, so has the green.
        const tone = DRY[k] + (LUSH[k] - DRY[k]) * lush, colour = (1 + (k === 2 ? Math.min(tone, o[2] / light - 1) : tone)) * lit + (rgb[to + k] - o[k] - (here - light)) * OWN;
        rgb[to + k] = Math.min(255, Math.max(0, Math.round(rgb[to + k] * (1 - much) + colour * much)));
      }
    }
  }
  return async (rgb: Buffer, z: number, x: number, y: number) => {
    if (z >= HOME) return part(rgb, z, x, y, { z: HOME, x: x >> (z - HOME), y: y >> (z - HOME) }, 0, 0, TILE);
    const many = 2 ** (HOME - z), size = TILE / many;
    for (let j = 0; j < many; j++) for (let i = 0; i < many; i++) await part(rgb, z, x, y, { z: HOME, x: x * many + i, y: y * many + j }, i * size, j * size, size);
  };
}
