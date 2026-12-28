// Takes out of the aerial photo what the game has itself. A photo shows a bridge flat on the river, its
// shadow and the boats of that day beside it: under the game's own bridge that is a second one. Every
// photo tile passes here as it is made, a place's own and the world's alike, so it goes for any place.
//
// - Water, away from its shore, takes the colour of the water round it, spread over some 50 m: shallow and deep
//   stay, bridges and boats go. A bridge or a pier that the game has no model of keeps its photo.
// - Ground under one of our own bridges takes the colour of the ground round it, a little darker: its shade.
// - The shadow of a tall landmark goes (photoShadows.ts).
//
// Where water, bridges and piers are comes from OpenStreetMap, where our bridges are from the cities' own models.
// The colours are worked out once per z14 tile and read by every zoom, so no edge shows between tiles.
import { decodeLayers, decodeMvtGeometryRings, fetchCachedOpenFreeMapPbf } from './openFreeMapBuildings.ts';
import { shadowLifter, shadowNote } from './photoShadows.ts';
import { decodeTerrain, tileBounds, WORLD_PHOTO_VERSION, type TileKey } from './simCore.ts';
import type { Solid } from './solid.ts';
import { TILE } from './tiles.ts';
import { isWater, ROAD_HALF_M } from './treeClearings.ts';
import { fillWater } from './waterTiles.ts';

/** The zoom the map and our bridges are read at, and the coarsest photo that is cleaned (its two by two parts are one finer). */
const HOME = 14;
export const CLEAN_FROM = 12;
/** Water is all ours this far (m) from its shore, and none of it this near: the map's shore is some metres off the photo's. */
const SHORE = [2, 10] as const;
/** The photo beside a bridge or a pier that keeps it comes back over this, m; and how much wider than its road that is. */
const KEPT = 5, WIDER = 4, PATH_HALF = 4;
/** The map's bridges are looked at this often, and a gap in ours up to this long is none, m. */
const STEP = 5, GAP = 40;
/** How far our own bridge's photo reaches past its deck, m, and how high a deck must be for its shade. */
const PAST = [2, 5] as const, HIGH = 3;
/** How dark the ground under a bridge is, and how much it varies. */
const SHADE = 0.78, GRAIN = 10;
/**
 * Water's colour is read this far from its shore and from bridges, m: a bridge leans in the photo, and has a shadow.
 * Where it is nowhere so wide, what there is counts, this much.
 */
const OPEN = [8, 20] as const, APART = [6, 24] as const, NARROW = 0.1;
/** What is this much brighter than the middle of its square is a boat or a wave (red, green and blue together). */
const BRIGHT = 45;
/** Colours are kept for squares of this many pixels of the z14 photo (some 55 m), so many a side of its tile. */
const SQUARE = 8, SIDE = TILE / SQUARE;
/** The colours beside a tile that go with it, in squares. */
const EDGE = 2;

type Ring = readonly (readonly [number, number])[];
/** Part of the z14 tile as n x n cells: from (x, y) on it (0..1, y from the north), so many cells a tile. */
interface Window { n: number; x: number; y: number; cells: number }
interface Line { points: Ring; half: number }
/** What the map has, in 0..1 of its z14 tile, y from the north. */
interface Drawn {
  metres: number;
  water: Ring[][];
  /** Its bridges and piers. */
  lines: Line[]; areas: Ring[][];
  buildings: Ring[][];
}
/** Its bridges and piers that the game has no model of, and the decks of our own high over the ground. */
interface Bridges { keptLines: Line[]; keptAreas: Ring[][]; high: Ring[] }
/** Part of a bridge that the game has: its corners from a place on the ground, m, heights from the sea. */
export interface Bridge { centre: { lat: number; lon: number }; solid: Solid }
/** What the photos are cleaned with: the bridges that a z14 tile meets and its ground, if there are any. */
export interface PhotoWorld {
  bridges(tile: TileKey): Promise<Bridge[]>;
  terrain(tile: TileKey): Promise<Uint8Array | null>;
}
/** A z14 tile's photo, 256 x 256 RGB. */
export type PhotoAt = (z: number, x: number, y: number) => Promise<Buffer | undefined>;

const smooth = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

/** Marks a window's cells whose middle is in the shape (holes too). */
function fill(mask: Uint8Array, w: Window, rings: readonly Ring[]) {
  const at = rings.map((r) => r.map(([x, y]) => [(x - w.x) * w.cells, (y - w.y) * w.cells] as const));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const r of at) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 > 0 && y1 > 0 && x0 < w.n && y0 < w.n) fillWater(mask, w.n, at, w.n);
}
/** Marks those within half of a line; mask rows from the south, as fill's. */
function stroke(mask: Uint8Array, { n, x, y, cells }: Window, points: Ring, half: number) {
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

/** The faces of a bridge that face up, as triangles of (x, y) on the tile and their middle's height above the sea. */
function decksOf({ centre, solid }: Bridge, tile: TileKey, metres: number): { ring: Ring; height: number }[] {
  const { west, east, south, north } = tileBounds(tile), u = (centre.lon - west) / (east - west), v = (north - centre.lat) / (north - south);
  return solid.triangles.flatMap((t) => {
    const [a, b, c] = t.map((i) => solid.points[i]);
    // The game's winding: seen from above a face that is up goes clockwise.
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    return up < 0.02 ? [] : [{ ring: [a, b, c].map(([x, , z]) => [u + x / metres, v - z / metres] as const), height: (a[1] + b[1] + c[1]) / 3 }];
  });
}

async function drawn(tile: TileKey): Promise<Drawn> {
  const { west, east, south, north } = tileBounds(tile), metres = (east - west) * 111320 * Math.cos((south + north) / 2 * Math.PI / 180);
  const pbf = await fetchCachedOpenFreeMapPbf(tile), layers = pbf ? decodeLayers(pbf, ['transportation', 'water', 'building']) : new Map<string, never>();
  const extent = layers.get('water')?.extent ?? layers.get('transportation')?.extent ?? 4096;
  const rings = (geom: number[]): Ring[] => decodeMvtGeometryRings(geom).map((r) => r.map(([x, y]) => [x / extent, y / extent] as const));
  const water = (layers.get('water')?.features ?? []).filter(isWater).map((f) => rings(f.geom));
  const buildings = (layers.get('building')?.features ?? []).filter((f) => f.type === 3).map((f) => rings(f.geom));
  const lines: Line[] = [], areas: Ring[][] = [];
  for (const f of layers.get('transportation')?.features ?? []) {
    const kind = String(f.tags.get('class'));
    if (kind !== 'pier' && f.tags.get('brunnel') !== 'bridge') continue;
    if (f.type === 3) areas.push(rings(f.geom));
    else if (f.type === 2) for (const points of rings(f.geom)) lines.push({ points, half: ((ROAD_HALF_M[kind]?.paved ?? PATH_HALF) + WIDER) / metres });
  }

  return { metres, water, lines, areas, buildings };
}

async function bridgesOf(tile: TileKey, { metres, lines, areas }: Drawn, world: PhotoWorld): Promise<Bridges> {
  // Our own are where the map has some: elsewhere the models need not be read.
  const decks = lines.length || areas.length ? (await world.bridges(tile)).flatMap((b) => decksOf(b, tile, metres)) : [];
  const here = decks.filter(({ ring }) => ring.some(([x]) => x > -0.05) && ring.some(([x]) => x < 1.05) && ring.some(([, y]) => y > -0.05) && ring.some(([, y]) => y < 1.05));
  let high = here;
  const ground = here.length ? await world.terrain(tile) : null;
  if (ground) {
    const { size, heights } = decodeTerrain(ground.buffer.slice(ground.byteOffset, ground.byteOffset + ground.byteLength) as ArrayBuffer).chunks[0];
    const at = (v: number) => Math.min(size - 1, Math.max(0, Math.round(v * (size - 1))));
    high = here.filter(({ ring, height }) => {
      const x = (ring[0][0] + ring[1][0] + ring[2][0]) / 3, y = (ring[0][1] + ring[1][1] + ring[2][1]) / 3;
      return height - heights[at(1 - y) * size + at(x)] > HIGH;
    });
  }

  // The map's bridges that stand where ours do need no photo.
  const n = 512, whole = { n, x: 0, y: 0, cells: n }, ours = new Uint8Array(n * n);
  for (const { ring } of here) fill(ours, whole, [ring]);
  const off = here.length ? distance(ours, n) : undefined, reach = 12 / metres * n;
  const has = (x: number, y: number) => off !== undefined && off[(n - 1 - Math.min(n - 1, Math.max(0, Math.floor(y * n)))) * n + Math.min(n - 1, Math.max(0, Math.floor(x * n)))] < reach;
  const keptLines = lines.flatMap(({ points, half }) => {
    const out: Line[] = [];
    let run: [number, number][] = [], broken = false;
    // A short gap in ours is one in its model, not another bridge.
    const end = () => { if (run.length && (!broken || run.length * STEP > GAP)) out.push({ points: run.length > 1 ? run : [run[0], run[0]], half }); run = []; };
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * metres / STEP));
      for (let k = i ? 1 : 0; k <= steps; k++) {
        const x = a[0] + (b[0] - a[0]) * k / steps, y = a[1] + (b[1] - a[1]) * k / steps;
        if (has(x, y)) { broken = true; end(); } else run.push([x, y]);
      }
    }
    end();
    return out;
  });
  const keptAreas = !off ? areas : areas.filter((shape) => {
    const mask = new Uint8Array(n * n);
    fill(mask, whole, shape);
    let all = 0, in_ = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) { all++; if (off[i] < reach) in_++; }
    return in_ < all / 2;
  });
  return { keptLines, keptAreas, high: high.map((d) => d.ring) };
}

/** Red, green, blue and how much there is of each, for a tile's squares, rows from the north: of its water and of its ground. */
interface Sums { water: Float32Array; ground: Float32Array }
function sums(photo: Buffer | undefined, s: Drawn): Sums {
  const out = { water: new Float32Array(SIDE * SIDE * 4), ground: new Float32Array(SIDE * SIDE * 4) };
  if (!photo) return out;
  const n = TILE, w = { n, x: 0, y: 0, cells: n }, cell = s.metres / n, wet = new Uint8Array(n * n), bridge = new Uint8Array(n * n), built = new Uint8Array(n * n);
  for (const shape of s.water) fill(wet, w, shape);
  for (const shape of s.areas) fill(bridge, w, shape);
  for (const l of s.lines) stroke(bridge, w, l.points, l.half);
  for (const shape of s.buildings) fill(built, w, shape);
  const add = (sum: Float32Array, to: number, at: number, share: number) => {
    for (let k = 0; k < 3; k++) sum[to + k] += share * photo[at + k];
    sum[to + 3] += share;
  };
  const shore = distance(wet, n, true), clear = distance(bridge, n);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const found: { at: number; share: number; light: number }[] = [], to = (y * SIDE + x) * 4;
    for (let j = y * SQUARE; j < (y + 1) * SQUARE; j++) for (let i = x * SQUARE; i < (x + 1) * SQUARE; i++) {
      const c = (n - 1 - j) * n + i, at = (j * n + i) * 3, light = photo[at] + photo[at + 1] + photo[at + 2];
      if (light < 6) continue; // no photo there
      if (wet[c]) {
        const near = smooth(...SHORE, shore[c] * cell), open = smooth(...OPEN, shore[c] * cell) * smooth(...APART, clear[c] * cell);
        const share = NARROW * near * smooth(1, APART[0], clear[c] * cell) + (1 - NARROW) * open;
        if (share > 0) found.push({ at, share, light });
      } else if (!built[c]) add(out.ground, to, at, smooth(1, 14, clear[c] * cell));
    }
    if (!found.length) continue;
    const middle = found.map((p) => p.light).sort((a, b) => a - b)[found.length >> 1];
    for (const { at, share, light } of found) if (light < middle + BRIGHT) add(out.water, to, at, share);
  }
  return out;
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

/** Keeps the last so many answers. */
function kept<T>(most: number, make: (tile: TileKey) => Promise<T>) {
  const found = new Map<string, Promise<T>>();
  return (tile: TileKey) => {
    const key = `${tile.x}/${tile.y}`;
    let one = found.get(key);
    if (one) found.delete(key); else (one = make(tile)).catch(() => found.delete(key)); // asked again next time
    found.set(key, one);
    if (found.size > most) found.delete(found.keys().next().value!);
    return one;
  };
}

/** Cleans one 256 x 256 RGB part of the photo (a tile of zoom z, CLEAN_FROM + 1 or finer) in place. */
export type PhotoCleaner = (rgb: Buffer, z: number, x: number, y: number) => Promise<void>;

/** photo: what is cleaned, at any zoom; the same everywhere, or the colours have edges. */
export function photoCleaner(world: PhotoWorld, photo: PhotoAt): PhotoCleaner {
  const map = kept(128, drawn), bridges = kept(64, async (t) => bridgesOf(t, await map(t), world));
  const summed = kept(256, async (t) => sums(await photo(t.z, t.x, t.y), await map(t)));
  const colours = kept(64, async (tile) => {
    const all = SIDE * 3, water = new Float32Array(all * all * 4), ground = new Float32Array(all * all * 4);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const part = await summed({ z: HOME, x: tile.x + i - 1, y: tile.y + j - 1 });
      for (let y = 0; y < SIDE; y++) for (const [from, to] of [[part.water, water], [part.ground, ground]]) to.set(from.subarray(y * SIDE * 4, (y + 1) * SIDE * 4), ((j * SIDE + y) * all + i * SIDE) * 4);
    }
    const side = SIDE + 2 * EDGE;
    const middle = (c: Float32Array) => {
      const out = new Float32Array(side * side * 3), from = SIDE - EDGE;
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) for (let k = 0; k < 3; k++) {
        let v = 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) v += c[((from + y + b) * all + from + x + a) * 3 + k] * (2 - Math.abs(a)) * (2 - Math.abs(b)) / 16;
        out[(y * side + x) * 3 + k] = v;
      }
      return out;
    };
    return { side, water: middle(spread(water, all)), ground: middle(spread(ground, all)) };
  });

  /** One z14 tile's part of it, or all when the part is finer: to pixels (px, py) on, size of them. */
  async function part(rgb: Buffer, z: number, x: number, y: number, home: TileKey, px: number, py: number, size: number) {
    const s = { ...await map(home), ...await bridges(home) };
    if (!s.water.length && !s.high.length) return;
    // Cells are the photo's pixels, with enough past the edge to know how far the shore is.
    const cells = TILE * 2 ** (z - HOME), cell = s.metres / cells, edge = Math.ceil(12 / cell), n = size + 2 * edge;
    const x0 = z >= HOME ? (x * TILE) / cells - home.x : 0, y0 = z >= HOME ? (y * TILE) / cells - home.y : 0;
    const w: Window = { n, x: x0 - edge / cells, y: y0 - edge / cells, cells };
    const wet = new Uint8Array(n * n), keep = new Uint8Array(n * n), deck = new Uint8Array(n * n);
    for (const shape of s.water) fill(wet, w, shape);
    for (const ring of s.high) fill(deck, w, [ring]);
    if (!wet.includes(1) && !deck.includes(1)) return;
    for (const shape of s.keptAreas) fill(keep, w, shape);
    for (const l of s.keptLines) stroke(keep, w, l.points, l.half);
    const shore = distance(wet, n, true), beside = distance(keep, n), under = distance(deck, n), c = await colours(home);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const at = (n - 1 - edge - j) * n + edge + i, is = wet[at] === 1;
      const share = is
        ? Math.max(smooth(...SHORE, (shore[at] - 0.5) * cell), 1 - smooth(...PAST, under[at] * cell)) * smooth(0, KEPT, beside[at] * cell)
        : 1 - smooth(...PAST, under[at] * cell);
      if (share <= 0) continue;
      const u = (x0 + (i + 0.5) / cells) * SIDE + EDGE, v = (y0 + (j + 0.5) / cells) * SIDE + EDGE, to = ((py + j) * TILE + px + i) * 3;
      const grain = is ? 0 : (noise(x * TILE + px + i, y * TILE + py + j) - 0.5) * GRAIN;
      for (let k = 0; k < 3; k++) {
        const colour = is ? between(c.water, c.side, u, v, k) : between(c.ground, c.side, u, v, k) * SHADE + grain;
        rgb[to + k] = Math.min(255, Math.max(0, Math.round(rgb[to + k] * (1 - share) + colour * share)));
      }
    }
  }
  const lift = shadowLifter(photo);
  return async (rgb, z, x, y) => {
    if (z <= CLEAN_FROM) return;
    await lift(rgb, z, x, y);
    if (z >= HOME) return part(rgb, z, x, y, { z: HOME, x: x >> (z - HOME), y: y >> (z - HOME) }, 0, 0, TILE);
    const many = 2 ** (HOME - z), size = TILE / many;
    for (let j = 0; j < many; j++) for (let i = 0; i < many; i++) await part(rgb, z, x, y, { z: HOME, x: x * many + i, y: y * many + j }, i * size, j * size, size);
  };
}
/** 0..1, the same each time for a pixel of the world. */
const noise = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };

// A JPEG says that it was cleaned, and by which rules, in a comment at its start: one of before is made again.
const noteOf = (tile?: TileKey) => {
  const rules = `f-light photo ${WORLD_PHOTO_VERSION}${tile ? shadowNote(tile) : ''}`;
  return Buffer.concat([Buffer.from([0xff, 0xfe, 0, rules.length + 2]), Buffer.from(rules)]);
};
export const markClean = (jpeg: Buffer, tile?: TileKey) => Buffer.concat([jpeg.subarray(0, 2), noteOf(tile), jpeg.subarray(2)]);
export const isClean = (jpeg: Uint8Array, tile?: TileKey) => { const note = noteOf(tile); return note.equals(jpeg.subarray(2, 2 + note.length)); };
