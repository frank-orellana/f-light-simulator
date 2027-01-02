// What the built tiles have on a piece of ground, on the same grid as the laser scan (scanSeen.ts), to hold the two against each other: the
// ground, the city's model with the open map's buildings where the game shows them, bridges, water. And what of it hangs in the air.
import { restsOf, standsAt } from '@f-light/core/citySolids';
import { decodeWorldBuildings } from '@f-light/core/worldBuildings';
import { decodeWorldPiers, pierBoxes } from '@f-light/core/worldPiers';
import { SEA_LEVEL } from '@f-light/core/worldTiles';
import { decodeWorldWater, WATER_SIDE, WORLD_WATER_ZOOM, wetCell } from '@f-light/core/worldWater';
import { landOf } from './deckCheck.ts';
import type { Frame } from './scanSeen.ts';
import { decodeCityTile, isScanned, localToGeo, tileOf, tileRect, WORLD_BUILDING_ZOOM, type TileKey } from './simCore.ts';
import { heights } from './solid.ts';

type Point = readonly [x: number, y: number, z: number];
export type Surface = readonly [Point, Point, Point];
export type TileKind = 'city' | 'terrain' | 'buildings' | 'water' | 'piers';
/** A tile's bytes, if it is there. */
export type ReadTile = (kind: TileKind, tile: TileKey) => Uint8Array | undefined;
/** A piece that touches neither the ground nor anything that stands on it: its middle, how high its lowest point is over the ground or the water, and its size from above, m. */
export interface Loose { x: number; z: number; over: number; y: number; area: number; wide: number; long: number; bridge: boolean }
export interface Ours extends Frame {
  /** m from the sea: the ground; the highest of the buildings and of the bridges and piers, NaN: none. */
  land: Float32Array; roof: Float32Array; deck: Float32Array;
  wet: Uint8Array;
  /** The open map's buildings, newer than most scans: their tops, whether the game shows them or the city's model in their stead; and where it does show them. */
  mapped: Float32Array; shown: Uint8Array;
  /** A pier of a harbour. */
  pier: Uint8Array;
  loose: Loose[];
  /** The bridges' and the buildings' faces, if asked for. */
  faces?: { deck: Surface[]; roof: Surface[] };
}

/** A piece's points are looked at this far apart, m; what is nearer to each other than about twice that touches. */
const NEAR = 2;
/** Lower than this over the ground is on it, m. A building whose lowest point is higher hangs, unless it touches another. */
const LANDS = 2;
/** Loose pieces smaller than this, m, are not told. */
const LEAST = 6;

export function readOurs(read: ReadTile, frame: Frame, withFaces = false): Ours {
  const { origin, x0, z0, width: W, height: H, cell } = frame, n = W * H, x1 = x0 + W * cell, z1 = z0 + H * cell;
  const landAt = landOf(origin, read), land = new Float32Array(n), wet = new Uint8Array(n), mapped = new Float32Array(n).fill(NaN), shown = new Uint8Array(n), pier = new Uint8Array(n);
  // The ground's own samples lie nearly 4 m apart: every second cell, and between them straight.
  const w = (W >> 1) + 2, rough = new Float32Array(w * ((H >> 1) + 2));
  for (let j = 0; j < (H >> 1) + 2; j++) for (let i = 0; i < w; i++) rough[j * w + i] = landAt(x0 + (2 * i + 0.5) * cell, z0 + (2 * j + 0.5) * cell);
  for (let j = 0, o = 0; j < H; j++) for (let i = 0; i < W; i++, o++) {
    const p = (j >> 1) * w + (i >> 1), u = (i & 1) / 2, v = (j & 1) / 2;
    land[o] = (rough[p] * (1 - u) + rough[p + 1] * u) * (1 - v) + (rough[p + w] * (1 - u) + rough[p + w + 1] * u) * v;
  }
  const each = (ax: number, az: number, bx: number, bz: number, to: (o: number, x: number, z: number) => void) => {
    for (let j = Math.max(0, Math.floor((az - z0) / cell)); j < Math.min(H, (bz - z0) / cell); j++) for (let i = Math.max(0, Math.floor((ax - x0) / cell)); i < Math.min(W, (bx - x0) / cell); i++) to(j * W + i, x0 + (i + 0.5) * cell, z0 + (j + 0.5) * cell);
  };
  /** The tiles of a zoom that meet the grid, and those round them. */
  const tilesAt = (z: number, round: number) => {
    const a = tileOf(...localToGeo(origin, x0, z1), z), b = tileOf(...localToGeo(origin, x1, z0), z), out: TileKey[] = [];
    for (let y = a.y - round; y <= b.y + round; y++) for (let x = a.x - round; x <= b.x + round; x++) out.push({ z, x, y });
    return out;
  };
  for (const tile of tilesAt(WORLD_WATER_ZOOM, 0)) {
    const bytes = read('water', tile);
    if (!bytes) continue;
    const water = decodeWorldWater(new Uint8Array(bytes).buffer), r = tileRect(origin, tile);
    each(r.x0, r.z0, r.x1, r.z1, (o, x, z) => { if (wetCell(water, Math.floor((x - r.x0) / (r.x1 - r.x0) * WATER_SIDE), Math.floor((z - r.z0) / (r.z1 - r.z0) * WATER_SIDE))) wet[o] = 1; });
  }

  const roofs: Surface[] = [], decks: Surface[] = [], parts: Part[] = [], open = new Float32Array(n).fill(NaN);
  const box = (to: Float32Array, b: { x: number; z: number; width: number; length: number; heading?: number; top: number }, mark?: Uint8Array) => {
    const sin = Math.sin(b.heading ?? 0), cos = Math.cos(b.heading ?? 0), far = Math.hypot(b.width, b.length) / 2;
    each(b.x - far, b.z - far, b.x + far, b.z + far, (o, x, z) => {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx * cos - dz * sin) > b.width / 2 || Math.abs(dx * sin + dz * cos) > b.length / 2) return;
      if (!(to[o] >= b.top)) to[o] = b.top;
      if (mark) mark[o] = 1;
    });
  };
  for (const tile of tilesAt(WORLD_BUILDING_ZOOM, 1)) {
    const r = tileRect(origin, tile), east = r.x1 - r.x0, north = r.z1 - r.z0, bytes = read('city', tile), city = bytes && decodeCityTile(bytes);
    for (const b of city?.buildings ?? []) {
      const x = r.x0 + b.u * east, z = r.z0 + b.v * north, part: Part = { bridge: !!b.sea, low: Infinity, box: [Infinity, Infinity, -Infinity, -Infinity], surfaces: [] };
      let reach = 0;
      for (let i = 0; i < b.points.length; i += 3) reach = Math.max(reach, Math.abs(b.points[i]), Math.abs(b.points[i + 2]));
      if (x + reach < x0 || x - reach > x1 || z + reach < z0 || z - reach > z1) continue;
      const foot = b.sea ? 0 : landAt(x, z), at = (k: number): Point => [x + b.points[3 * k], foot + b.points[3 * k + 1], z + b.points[3 * k + 2]];
      for (let f = 0; f < b.own; f++) { const c = b.faces[f].corners; for (let i = 0; i < c.length; i += 3) part.surfaces.push([at(c[i]), at(c[i + 1]), at(c[i + 2])]); }
      for (let i = 0; i < b.points.length; i += 3) {
        const px = x + b.points[i], pz = z + b.points[i + 2];
        part.low = Math.min(part.low, b.points[i + 1]);
        part.box = [Math.min(part.box[0], px), Math.min(part.box[1], pz), Math.max(part.box[2], px), Math.max(part.box[3], pz)];
      }
      for (const s of part.surfaces) (b.sea ? decks : roofs).push(s);
      parts.push(part);
    }
    const others = read('buildings', tile);
    for (const b of others ? decodeWorldBuildings(others) : []) {
      const x = r.x0 + b.u * east, z = r.z0 + b.v * north, top = landAt(x, z) + Math.max(b.eave, (b.eave + b.ridge) / 2), one = { ...b, x, z, top };
      if (x < x0 - 200 || x > x1 + 200 || z < z0 - 200 || z > z1 + 200) continue;
      box(mapped, one);
      if (!(city && standsAt(city.cover, b.u, b.v, b.width, b.length, b.heading, east, north))) box(open, one, shown);
      else if (isScanned(tile)) for (const rest of restsOf(city.cover, b, east, north)) box(open, { ...rest, x: r.x0 + rest.u * east, z: r.z0 + rest.v * north, top: landAt(x, z) + rest.eave }, shown);
    }
  }
  const roof = heights(roofs, x0, z0, W, H, cell), deck = heights(decks, x0, z0, W, H, cell);
  open.forEach((y, o) => { if (y === y && !(roof[o] >= y)) roof[o] = y; else if (roof[o] === roof[o]) shown[o] = 0; });
  for (const tile of tilesAt(WORLD_BUILDING_ZOOM, 0)) {
    const bytes = read('piers', tile);
    if (bytes) for (const b of pierBoxes(decodeWorldPiers(new Uint8Array(bytes).buffer), tileRect(origin, tile), landAt, (y) => y <= SEA_LEVEL)) box(deck, b, pier);
  }
  return { ...frame, land, roof, deck, wet, mapped, shown, pier, loose: looseOf(parts, landAt), ...(withFaces && { faces: { deck: decks, roof: roofs } }) };
}

interface Part { bridge: boolean; low: number; box: [west: number, south: number, east: number, north: number]; surfaces: Surface[] }

/** The pieces that hang: each bridge, each building that starts in the air and what is beside them, as places a few metres apart; those that touch are one, and one of them has to be on the ground. */
function looseOf(parts: readonly Part[], land: (x: number, z: number) => number): Loose[] {
  const maybe = parts.filter((p) => p.bridge || p.low > LANDS), meets = (a: Part, b: Part) => a.box[0] < b.box[2] + NEAR && a.box[2] > b.box[0] - NEAR && a.box[1] < b.box[3] + NEAR && a.box[3] > b.box[1] - NEAR;
  const places = new Map<number, { x: number; y: number; z: number; lands: boolean; maybe: boolean; bridge: boolean; seen?: true }>(), BIG = 1 << 16;
  const key = (i: number, j: number, k: number) => ((i + BIG / 2) * BIG + k + BIG / 2) * 4096 + j + 512;
  for (const part of parts) {
    const own = maybe.includes(part);
    if (!own && !maybe.some((m) => meets(m, part))) continue;
    for (const [a, b, c] of part.surfaces) {
      const steps = (p: Point, q: Point) => Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / NEAR)), m = Math.max(steps(a, b), steps(a, c)), l = Math.max(1, steps(b, c));
      for (let s = 0; s <= m; s++) for (let t = 0, all = Math.max(1, Math.ceil(l * s / m)); t <= (s ? all : 0); t++) {
        const u = s / m, v = s ? t / all : 0, on = (k: 0 | 1 | 2) => a[k] + u * ((b[k] - a[k]) * (1 - v) + (c[k] - a[k]) * v), x = on(0), y = on(1), z = on(2);
        const id = key(Math.floor(x / NEAR), Math.floor(y / NEAR), Math.floor(z / NEAR)), is = places.get(id);
        if (is) { is.maybe ||= own; if (!is.lands && y < is.y) is.lands = y - land(x, z) < LANDS; is.y = Math.min(is.y, y); } else places.set(id, { x, y, z, lands: y - land(x, z) < LANDS, maybe: own, bridge: part.bridge });
      }
    }
  }
  const out: Loose[] = [];
  for (const first of places.values()) {
    if (first.seen) continue;
    first.seen = true;
    const piece = [first];
    for (const p of piece) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const q = places.get(key(Math.floor(p.x / NEAR) + i, Math.floor(p.y / NEAR) + j, Math.floor(p.z / NEAR) + k));
      if (q && !q.seen) { q.seen = true; piece.push(q); }
    }
    if (piece.some((p) => p.lands) || !piece.some((p) => p.maybe)) continue;
    const from = new Map(piece.map((p) => [`${Math.floor(p.x / NEAR)},${Math.floor(p.z / NEAR)}`, p])), spots = [...from.values()], size = extent(spots);
    if (size.long < LEAST) continue;
    const y = piece.reduce((m, p) => Math.min(m, p.y), Infinity);
    out.push({ ...size, y, over: piece.reduce((m, p) => Math.min(m, p.y - land(p.x, p.z)), Infinity), area: spots.length * NEAR ** 2, bridge: first.bridge });
  }
  return out;
}

/** The middle of some places, and how wide and how long they lie, m: as a box of as much spread. */
export function extent(at: readonly { x: number; z: number }[]): { x: number; z: number; wide: number; long: number } {
  let x = 0, z = 0, xx = 0, xz = 0, zz = 0;
  for (const p of at) { x += p.x; z += p.z; }
  x /= at.length; z /= at.length;
  for (const p of at) { xx += (p.x - x) ** 2; xz += (p.x - x) * (p.z - z); zz += (p.z - z) ** 2; }
  const middle = (xx + zz) / 2, apart = Math.hypot((xx - zz) / 2, xz), side = (v: number) => Math.sqrt(Math.max(0, 12 * v / at.length));
  return { x, z, wide: side(middle - apart), long: side(middle + apart) };
}
