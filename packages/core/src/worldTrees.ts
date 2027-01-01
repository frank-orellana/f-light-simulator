// Shared world tree tiles on the Web Mercator grid (z14, ~1.8 km a side at mid-latitudes):
// baked once by geodata (pnpm world-trees / build-place --world) into tiles/trees/14/x/y.bin
// and streamed around the camera by the renderer (worldTrees.ts) for forests beyond a POI's
// own dense trees.bin.
//
// Positions are stored normalized inside the tile (u = 0..1 west->east, v = 0..1 south->north),
// independent of any airport's origin, so nearby places share the exact same tiles and each
// rendered tile uses its own centre as a local origin (float32-safe under floating origin).
//
// Binary format ('FLWT' v1):
//   Header (8 bytes): 'FLWT' (4 ASCII), version (Uint8 = 1), the rules its trees were placed by
//     (Uint8 = WORLD_TREE_RULES), whether from a place's own land cover (Uint8: 1) or the
//     world's (0), reserved (1 byte = 0).
//   Records (8 bytes each, little-endian):
//     u: Uint16 (0..65535 -> 0..1 west..east)
//     v: Uint16 (0..65535 -> 0..1 south..north)
//     height_dm: Uint16 (decimetres, 0..6553.5 m)
//     kind: Uint8 (shape + 2 * place, as map.ts FileTree.kind)
//     flags: Uint8 (reserved = 0)
import { localToGeo, type GeoPoint } from './map.ts';
import { inRing } from './math.ts';
import { tileName, tileOf, tileRect, type TileKey } from './worldTiles.ts';

/** Web Mercator zoom level used for world tree tiles (~1.8 km a side at 42° lat). */
export const WORLD_TREE_ZOOM = 14;
export const WORLD_TREE_VERSION = 1;
/** Goes up when trees are placed by other rules (geodata worldTrees.ts, treeClearings.ts, cityTrees.ts, steep.ts): tiles made before are made again. */
export const WORLD_TREE_RULES = 6;
const HEADER_BYTES = 8;
const RECORD_BYTES = 8;
const MAX_U16 = 65535;
const TREE_KIND_COUNT = 6;

const validKind = (kind: number) => {
  const k = Math.round(kind);
  return Number.isInteger(k) && k >= 0 && k < TREE_KIND_COUNT ? k : 0;
};

export interface WorldTree {
  /** Normalized position within the tile: 0 = west edge, 1 = east edge. */
  u: number;
  /** Normalized position within the tile: 0 = south edge, 1 = north edge. */
  v: number;
  /** Tree height in metres. */
  height: number;
  /** shape + 2 * place (shape 0 broadleaf, 1 conifer; place 0 upland, 1 swamp, 2 scrub). */
  kind: number;
}

const clamp01 = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n);

/** Encodes world trees for one tile into an FLWT v1 binary buffer; own: made from a place's own land cover. */
export function encodeWorldTrees(trees: readonly WorldTree[], own = false): Uint8Array {
  const bytes = new Uint8Array(HEADER_BYTES + trees.length * RECORD_BYTES);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x46; // 'F'
  bytes[1] = 0x4c; // 'L'
  bytes[2] = 0x57; // 'W'
  bytes[3] = 0x54; // 'T'
  bytes[4] = WORLD_TREE_VERSION;
  bytes[5] = WORLD_TREE_RULES;
  bytes[6] = own ? 1 : 0;
  for (let i = 0; i < trees.length; i++) {
    const t = trees[i];
    const off = HEADER_BYTES + i * RECORD_BYTES;
    view.setUint16(off, Math.round(clamp01(t.u) * MAX_U16), true);
    view.setUint16(off + 2, Math.round(clamp01(t.v) * MAX_U16), true);
    view.setUint16(off + 4, Math.max(0, Math.min(MAX_U16, Math.round(t.height * 10))), true);
    view.setUint8(off + 6, validKind(t.kind));
    view.setUint8(off + 7, 0);
  }
  return bytes;
}

/** Whether a tile is one of today's: this format, its trees placed by today's rules. */
export const isWorldTrees = (bytes: Uint8Array) => bytes.length >= HEADER_BYTES
  && bytes[0] === 0x46 && bytes[1] === 0x4c && bytes[2] === 0x57 && bytes[3] === 0x54
  && bytes[4] === WORLD_TREE_VERSION && bytes[5] === WORLD_TREE_RULES;
/** Whether a tile was made from a place's own land cover: only building that place makes it again. */
export const isOwnWorldTrees = (bytes: Uint8Array) => bytes[6] === 1;

/** A tile's trees as its file has them, 8 bytes each, read one at a time: as objects, a forest's took ten times the room. */
export class WorldTreeTile {
  readonly length: number;
  private readonly view: DataView;

  /** From an FLWT v1 file, which it goes on reading. */
  constructor(buffer: ArrayBuffer | ArrayBufferView) {
    const bytes = buffer instanceof ArrayBuffer
      ? new Uint8Array(buffer)
      : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    if (bytes.byteLength < HEADER_BYTES) throw new Error('world trees: truncated header');
    if (bytes[0] !== 0x46 || bytes[1] !== 0x4c || bytes[2] !== 0x57 || bytes[3] !== 0x54) {
      throw new Error('world trees: bad magic');
    }
    if (bytes[4] !== WORLD_TREE_VERSION) {
      throw new Error(`world trees: unsupported version ${bytes[4]}`);
    }
    const payload = bytes.byteLength - HEADER_BYTES;
    if (payload % RECORD_BYTES !== 0) throw new Error('world trees: truncated record');
    this.length = payload / RECORD_BYTES;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** Tree i, into out. */
  read(i: number, out: WorldTree): WorldTree {
    const { view } = this, off = HEADER_BYTES + i * RECORD_BYTES, kind = view.getUint8(off + 6);
    out.u = view.getUint16(off, true) / MAX_U16;
    out.v = view.getUint16(off + 2, true) / MAX_U16;
    out.height = view.getUint16(off + 4, true) / 10;
    out.kind = kind < TREE_KIND_COUNT ? kind : 0;
    return out;
  }
}
/** One to read trees into. */
export const worldTree = (): WorldTree => ({ u: 0, v: 0, height: 0, kind: 0 });

/** Decodes an FLWT v1 binary buffer back into normalized WorldTree records, all of them. */
export function decodeWorldTrees(buffer: ArrayBuffer | ArrayBufferView): WorldTree[] {
  const tile = new WorldTreeTile(buffer);
  return Array.from({ length: tile.length }, (_, i) => tile.read(i, worldTree()));
}

/**
 * Every Web Mercator tile at zoom whose rectangle lies within reach metres (Euclidean distance)
 * of (x, z) in the map's local frame, sorted by (y, x).
 */
export function worldTreeTilesAround(
  origin: GeoPoint,
  x: number,
  z: number,
  reach: number,
  zoom = WORLD_TREE_ZOOM,
): TileKey[] {
  if (reach <= 0) return [];
  const [lat, lon] = localToGeo(origin, x, z);
  const centre = tileOf(lat, lon, zoom);
  const n = 2 ** zoom;
  const rect = tileRect(origin, centre);
  const side = Math.max(1, Math.min(rect.x1 - rect.x0, rect.z1 - rect.z0));
  const across = Math.ceil(reach / side) + 1;
  const out: TileKey[] = [];
  // How far west or east depends on a tile's column alone: asked once for each, not for every tile of it.
  const columns: number[] = [], aside: number[] = [];
  for (let i = -across; i <= across; i++) {
    const column = (((centre.x + i) % n) + n) % n, r = tileRect(origin, { z: zoom, x: column, y: centre.y });
    const dx = Math.max(r.x0 - x, 0, x - r.x1);
    if (dx > reach) continue;
    columns.push(column);
    aside.push(dx * dx);
  }
  for (let j = -across; j <= across; j++) {
    const y = centre.y + j;
    if (y < 0 || y >= n) continue;
    const r = tileRect(origin, { z: zoom, x: centre.x, y }), dz = Math.max(r.z0 - z, 0, z - r.z1);
    for (let i = 0; i < columns.length; i++) {
      if (Math.sqrt(aside[i] + dz * dz) <= reach) out.push({ z: zoom, x: columns[i], y }); // not Math.hypot: it makes garbage
    }
  }
  return out;
}

type Line = readonly (readonly [number, number])[];
type Rings = readonly Line[];

/**
 * What keeps trees out, in a tile's vector-tile units (0..extent, x east, y south, as MVT
 * geometry is): building footprints (each a feature's rings, holes included) and roads. A road's
 * two half widths: paved, its paving, where nothing grows, and half, with the pavement beside it,
 * where trees stand only on green ground (parks, woods, a planted strip between two carriageways).
 */
export interface TreeClearings {
  extent: number;
  buildings: readonly Rings[];
  roads: readonly { line: Line; half: number; paved: number }[];
  green: readonly Rings[];
  water: readonly Rings[];
}

/**
 * The trees that stand clear of the buildings, roads and water: land cover is 10 m pixels, so it can
 * put a tree on a house, in a street or off a river's bank.
 */
export function treesClearOf(trees: readonly WorldTree[], c: TreeClearings): WorldTree[] {
  const blocked = treeBlocker(c);
  return trees.filter((tree) => !blocked(tree.u * c.extent, (1 - tree.v) * c.extent));
}

/**
 * Whether no tree may stand at x, z (metres in the frame of a map with this origin) by these tiles, all
 * of one zoom; never where there is no tile. What is in a tile reaches a little past its edge, so one is enough.
 */
export function clearingCover<C extends TreeClearings>(
  origin: GeoPoint, tiles: readonly { tile: TileKey; clearings: C }[], blocker: (clearings: C) => (x: number, y: number) => boolean = treeBlocker,
): (x: number, z: number) => boolean {
  if (!tiles.length) return () => false;
  const zoom = tiles[0].tile.z;
  const found = new Map(tiles.map(({ tile, clearings }) => [tileName(tile), {
    rect: tileRect(origin, tile), extent: clearings.extent, blocked: blocker(clearings),
  }]));
  return (x, z) => {
    const [lat, lon] = localToGeo(origin, x, z);
    const t = found.get(tileName(tileOf(lat, lon, zoom)));
    if (!t) return false;
    const { x0, z0, x1, z1 } = t.rect;
    return t.blocked((x - x0) / (x1 - x0) * t.extent, (z1 - z) / (z1 - z0) * t.extent);
  };
}

/** Shapes by the cells of a tile they touch, so that a point is checked against the few near it. */
function byCell<T>(extent: number, shapes: readonly T[], points: (shape: T) => Line, pad: (shape: T) => number) {
  const CELLS = 32, size = extent / CELLS;
  const cellOf = (v: number) => Math.max(0, Math.min(CELLS - 1, Math.floor(v / size)));
  const grid = new Map<number, T[]>();
  for (const shape of shapes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of points(shape)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x0 > x1) continue;
    const p = pad(shape);
    for (let j = cellOf(y0 - p); j <= cellOf(y1 + p); j++) {
      for (let i = cellOf(x0 - p); i <= cellOf(x1 + p); i++) {
        const k = j * CELLS + i, list = grid.get(k);
        if (list) list.push(shape); else grid.set(k, [shape]);
      }
    }
  }
  return (x: number, y: number): readonly T[] => grid.get(cellOf(y) * CELLS + cellOf(x)) ?? [];
}

/**
 * Whether a point is in any of the shapes: even-odd over a shape's rings, so a courtyard is outside its building.
 * Each ring lies in the cells by itself: one shape can be all the buildings of a town, thousands of rings.
 */
function inAny(extent: number, shapes: readonly Rings[]) {
  const rings = byCell(extent, shapes.flatMap((shape) => shape.map((ring) => ({ shape, ring }))), (r) => r.ring, () => 0);
  return (x: number, y: number) => {
    let last: Rings | undefined, odd = false;
    for (const { shape, ring } of rings(x, y)) { // a shape's rings one after another
      if (shape !== last && odd) return true;
      last = shape;
      if (inRing(ring, x, y)) odd = !odd;
    }
    return odd;
  };
}

/** How far a point is from a line, squared. */
function distance2(line: Line, x: number, y: number) {
  let least = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    const ox = x - ax - t * dx, oy = y - ay - t * dy;
    least = Math.min(least, ox * ox + oy * oy);
  }
  return least;
}

/** Whether no tree may stand at a point, in the tile's vector-tile units. */
export function treeBlocker(c: TreeClearings): (x: number, y: number) => boolean {
  const buildings = inAny(c.extent, c.buildings);
  const roads = byCell(c.extent, c.roads, (r) => r.line, (r) => r.half);
  const green = inAny(c.extent, c.green);
  const water = inAny(c.extent, c.water);
  return (x, y) => {
    let beside = false;
    for (const { line, half, paved } of roads(x, y)) {
      const d2 = distance2(line, x, y);
      if (d2 <= paved * paved) return true;
      beside ||= d2 <= half * half;
    }
    return (beside && !green(x, y)) || buildings(x, y) || water(x, y);
  };
}
