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
//   Header (8 bytes): 'FLWT' (4 ASCII), version (Uint8 = 1), reserved (3 bytes = 0).
//   Records (8 bytes each, little-endian):
//     u: Uint16 (0..65535 -> 0..1 west..east)
//     v: Uint16 (0..65535 -> 0..1 south..north)
//     height_dm: Uint16 (decimetres, 0..6553.5 m)
//     kind: Uint8 (shape + 2 * place, as map.ts FileTree.kind)
//     flags: Uint8 (reserved = 0)
import { localToGeo, type GeoPoint } from './map.ts';
import { tileName, tileOf, tileRect, type TileKey } from './worldTiles.ts';

/** Web Mercator zoom level used for world tree tiles (~1.8 km a side at 42° lat). */
export const WORLD_TREE_ZOOM = 14;
export const WORLD_TREE_VERSION = 1;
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

/** Encodes world trees for one tile into an FLWT v1 binary buffer. */
export function encodeWorldTrees(trees: readonly WorldTree[]): Uint8Array {
  const bytes = new Uint8Array(HEADER_BYTES + trees.length * RECORD_BYTES);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x46; // 'F'
  bytes[1] = 0x4c; // 'L'
  bytes[2] = 0x57; // 'W'
  bytes[3] = 0x54; // 'T'
  bytes[4] = WORLD_TREE_VERSION;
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

/** Decodes an FLWT v1 binary buffer back into normalized WorldTree records. */
export function decodeWorldTrees(buffer: ArrayBuffer | ArrayBufferView): WorldTree[] {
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
  const count = payload / RECORD_BYTES;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: WorldTree[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const off = HEADER_BYTES + i * RECORD_BYTES;
    const rawKind = view.getUint8(off + 6);
    out[i] = {
      u: view.getUint16(off, true) / MAX_U16,
      v: view.getUint16(off + 2, true) / MAX_U16,
      height: view.getUint16(off + 4, true) / 10,
      kind: rawKind < TREE_KIND_COUNT ? rawKind : 0,
    };
  }
  return out;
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
  for (let j = -across; j <= across; j++) {
    const y = centre.y + j;
    if (y < 0 || y >= n) continue;
    for (let i = -across; i <= across; i++) {
      const tile: TileKey = { z: zoom, x: (((centre.x + i) % n) + n) % n, y };
      const r = tileRect(origin, tile);
      const dx = Math.max(r.x0 - x, 0, x - r.x1);
      const dz = Math.max(r.z0 - z, 0, z - r.z1);
      if (Math.hypot(dx, dz) <= reach) out.push(tile);
    }
  }
  return out;
}

/**
 * What keeps trees out, in a tile's vector-tile units (0..extent, x east, y south, as MVT
 * geometry is): building footprints (each a feature's rings, holes included) and roads (a
 * line and its half width, in the same units).
 */
export interface TreeClearings {
  extent: number;
  buildings: readonly (readonly (readonly [number, number])[])[][];
  roads: readonly { line: readonly (readonly [number, number])[]; half: number }[];
}

/**
 * The trees that stand clear of the buildings and roads: land cover is 10 m pixels, so it can
 * put a tree on a house or in a street. Even-odd over a building's rings, so a courtyard keeps
 * its trees.
 */
export function treesClearOf(trees: readonly WorldTree[], c: TreeClearings): WorldTree[] {
  const blocked = treeBlocker(c);
  return trees.filter((tree) => !blocked(tree.u * c.extent, (1 - tree.v) * c.extent));
}

/**
 * Whether x, z (metres in the frame of a map with this origin) is on a road of these tiles, all of one
 * zoom; never where there is no tile. A tile's roads reach a little past its edge, so one is enough.
 */
export function roadCover(origin: GeoPoint, tiles: readonly { tile: TileKey; clearings: TreeClearings }[]): (x: number, z: number) => boolean {
  if (!tiles.length) return () => false;
  const zoom = tiles[0].tile.z;
  const found = new Map(tiles.map(({ tile, clearings }) => [tileName(tile), {
    rect: tileRect(origin, tile), extent: clearings.extent, blocked: treeBlocker({ ...clearings, buildings: [] }),
  }]));
  return (x, z) => {
    const [lat, lon] = localToGeo(origin, x, z);
    const t = found.get(tileName(tileOf(lat, lon, zoom)));
    if (!t) return false;
    const { x0, z0, x1, z1 } = t.rect;
    return t.blocked((x - x0) / (x1 - x0) * t.extent, (z1 - z) / (z1 - z0) * t.extent);
  };
}

/** Whether a point, in the tile's vector-tile units, is on one of the buildings or roads. */
export function treeBlocker(c: TreeClearings): (x: number, y: number) => boolean {
  const CELLS = 32, size = c.extent / CELLS;
  const cellOf = (v: number) => Math.max(0, Math.min(CELLS - 1, Math.floor(v / size)));
  const grid = new Map<number, number[]>();
  const shapes: { building?: readonly (readonly (readonly [number, number])[])[]; road?: (typeof c.roads)[number] }[] = [];
  const put = (index: number, x0: number, y0: number, x1: number, y1: number) => {
    for (let j = cellOf(y0); j <= cellOf(y1); j++) {
      for (let i = cellOf(x0); i <= cellOf(x1); i++) {
        const k = j * CELLS + i;
        const list = grid.get(k);
        if (list) list.push(index); else grid.set(k, [index]);
      }
    }
  };
  const bounds = (points: readonly (readonly [number, number])[], pad: number) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [x0 - pad, y0 - pad, x1 + pad, y1 + pad] as const;
  };
  for (const building of c.buildings) {
    if (!building.length) continue;
    shapes.push({ building });
    put(shapes.length - 1, ...bounds(building.flat(), 0));
  }
  for (const road of c.roads) {
    if (road.line.length < 2) continue;
    shapes.push({ road });
    put(shapes.length - 1, ...bounds(road.line, road.half));
  }
  const inside = (rings: readonly (readonly (readonly [number, number])[])[], x: number, y: number) => {
    let odd = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) odd = !odd;
      }
    }
    return odd;
  };
  const near = (line: readonly (readonly [number, number])[], half: number, x: number, y: number) => {
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], [bx, by] = line[i];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= half) return true;
    }
    return false;
  };
  return (x, y) => {
    for (const index of grid.get(cellOf(y) * CELLS + cellOf(x)) ?? []) {
      const s = shapes[index];
      if (s.building ? inside(s.building, x, y) : near(s.road!.line, s.road!.half, x, y)) return true;
    }
    return false;
  };
}
