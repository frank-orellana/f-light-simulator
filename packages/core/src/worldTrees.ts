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
//     kind: Uint8 (shape + 2 * place, same encoding as trees.bin)
//     flags: Uint8 (reserved = 0)
import { localToGeo, type GeoPoint } from './map.ts';
import { tileOf, tileRect, type TileKey } from './worldTiles.ts';

/** Web Mercator zoom level used for world tree tiles (~1.8 km a side at 42° lat). */
export const WORLD_TREE_ZOOM = 14;
export const WORLD_TREE_VERSION = 1;
const HEADER_BYTES = 8;
const RECORD_BYTES = 8;
const MAX_U16 = 65535;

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
    view.setUint8(off + 6, Math.max(0, Math.min(255, Math.round(t.kind))));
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
    out[i] = {
      u: view.getUint16(off, true) / MAX_U16,
      v: view.getUint16(off + 2, true) / MAX_U16,
      height: view.getUint16(off + 4, true) / 10,
      kind: view.getUint8(off + 6),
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
