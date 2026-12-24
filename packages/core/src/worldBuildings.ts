// Shared Web Mercator z14 world building tiles (places/tiles/buildings/14/x/y.bin).
//
// Format FLWB v2 (little-endian):
//   0..3   ASCII "FLWB"
//   4..5   uint16 version (2)
//   6..7   uint16 building count (N)
//   8..    N records of 14 bytes (7 x uint16):
//            u16      uint16  normalized easting inside the tile  [0..65535] -> [0..1]
//            v16      uint16  normalized northing inside the tile [0..65535] -> [0..1]
//            w16      uint16  footprint width in decimetres (m * 10)
//            l16      uint16  footprint length in decimetres (m * 10)
//            h16      uint16  heading in [0..pi) scaled to [0..65535]
//            eave16   uint16  eave height in decimetres (m * 10)
//            packed16 uint16  bits 0..1 = kind (0 house, 1 building, 2 hangar),
//                             bit 2 = another part of the building before it,
//                             bits 3..15 = ridge height in decimetres (0 = flat roof)
import type { BuildingKind } from './buildings.ts';
import { worldTreeTilesAround } from './worldTrees.ts';

/** Fixed Web Mercator zoom for shared world building tiles (~1.8 km square at mid-latitudes). */
export const WORLD_BUILDING_ZOOM = 14;

const MAGIC = 0x42574c46; // "FLWB" in little-endian
/** The format's number: also in the tiles' addresses, so that no cache answers with one of before. */
export const WORLD_BUILDINGS_VERSION = 2;
const HEADER_BYTES = 8;
const RECORD_BYTES = 14;

const KINDS: readonly BuildingKind[] = ['house', 'building', 'hangar'];

export interface WorldBuilding {
  /** Normalized east-west coordinate inside the z14 tile (0 = west, 1 = east). */
  u: number;
  /** Normalized south-north coordinate inside the z14 tile (0 = south, 1 = north). */
  v: number;
  /** Footprint width (m). */
  width: number;
  /** Footprint length (m). */
  length: number;
  /** Orientation of the longer axis, rad in [0, pi). */
  heading: number;
  /** Eave / wall height above ground, m. */
  eave: number;
  /** Roof ridge height above ground, m (0 = flat roof). */
  ridge: number;
  kind: BuildingKind;
  /** Another part of the building before it (an L's second wing): drawn in its colours. */
  joined?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Encodes a list of tile-local buildings into a compact FLWB v2 binary buffer. */
export function encodeWorldBuildings(buildings: readonly WorldBuilding[]): Uint8Array {
  const count = Math.min(buildings.length, 65535);
  const out = new Uint8Array(HEADER_BYTES + count * RECORD_BYTES);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint16(4, WORLD_BUILDINGS_VERSION, true);
  view.setUint16(6, count, true);
  let off = HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    const b = buildings[i];
    const h = ((b.heading % Math.PI) + Math.PI) % Math.PI;
    const kindCode = Math.max(0, KINDS.indexOf(b.kind)) & 3;
    const ridgeDm = clamp(Math.round(b.ridge * 10), 0, 8191);
    view.setUint16(off, Math.round(clamp(b.u, 0, 1) * 65535), true);
    view.setUint16(off + 2, Math.round(clamp(b.v, 0, 1) * 65535), true);
    view.setUint16(off + 4, clamp(Math.round(b.width * 10), 1, 65535), true);
    view.setUint16(off + 6, clamp(Math.round(b.length * 10), 1, 65535), true);
    view.setUint16(off + 8, Math.round((h / Math.PI) * 65535), true);
    view.setUint16(off + 10, clamp(Math.round(b.eave * 10), 1, 65535), true);
    view.setUint16(off + 12, kindCode | (b.joined ? 4 : 0) | (ridgeDm << 3), true);
    off += RECORD_BYTES;
  }
  return out;
}

/** Whether a file is in the format of today: geodata bakes the tiles in its cache that are not again. */
export const isWorldBuildings = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength < HEADER_BYTES) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === MAGIC && view.getUint16(4, true) === WORLD_BUILDINGS_VERSION;
};

/** Decodes an FLWB v2 binary buffer into tile-local buildings. */
export function decodeWorldBuildings(buffer: ArrayBuffer | Uint8Array): WorldBuilding[] {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < HEADER_BYTES) throw new Error('FLWB: buffer too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) throw new Error('FLWB: bad magic');
  const version = view.getUint16(4, true);
  if (version !== WORLD_BUILDINGS_VERSION) throw new Error(`FLWB: unsupported version ${version}`);
  const count = view.getUint16(6, true);
  if (bytes.byteLength < HEADER_BYTES + count * RECORD_BYTES) throw new Error('FLWB: truncated payload');
  const out: WorldBuilding[] = new Array(count);
  let off = HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    const packed = view.getUint16(off + 12, true);
    out[i] = {
      u: view.getUint16(off, true) / 65535,
      v: view.getUint16(off + 2, true) / 65535,
      width: view.getUint16(off + 4, true) / 10,
      length: view.getUint16(off + 6, true) / 10,
      heading: (view.getUint16(off + 8, true) / 65535) * Math.PI,
      eave: view.getUint16(off + 10, true) / 10,
      ridge: (packed >>> 3) / 10,
      kind: KINDS[packed & 3] ?? 'building',
      ...(packed & 4 ? { joined: true } : {}),
    };
    off += RECORD_BYTES;
  }
  return out;
}

/** Returns every z14 world building tile intersecting the square [x - reach, x + reach] x [z - reach, z + reach]. */
export const worldBuildingTilesAround = worldTreeTilesAround;
