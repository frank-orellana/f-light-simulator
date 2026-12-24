// Shared Web Mercator z14 world aeroway tiles (places/tiles/aeroways/14/x/y.bin).
//
// Format FLWA v2 (little-endian):
//   0..3    ASCII "FLWA"
//   4..5    uint16 version (2)
//   6..7    uint16 taxiway count
//   8..9    uint16 apron count
//   10..11  uint16 helipad count
//   12..13  uint16 gate count
//   Followed by:
//     - taxiways:  uint8 surface (0 asphalt, 1 concrete, 2 grass),
//                  uint16 width_dm (0 = inherit airport default),
//                  uint8 refLen + ref UTF-8 bytes,
//                  uint16 pointCount + pointCount * (int16 u, int16 v)
//     - aprons:    uint8 surface,
//                  uint16 pointCount + pointCount * (int16 u, int16 v)
//     - helipads:  int16 u, int16 v, uint16 radius_dm, uint8 refLen + ref UTF-8 bytes
//     - gates:     int16 u, int16 v, uint8 refLen + ref UTF-8 bytes,
//                  uint8 stand (0 none, else 1 + size), with one: int16 u, int16 v, uint16 heading (of 65536 a turn)
//
// Coordinates (u, v) are fixed-point int16 scaled by 16384 (0 -> 0.0, 16384 -> 1.0, range [-2, +2),
// ~11 cm precision at z14), preserving MVT tile buffer overhangs across tile boundaries cleanly.
import { worldTreeTilesAround } from './worldTrees.ts';

/** Fixed Web Mercator zoom for shared world aeroway tiles (~1.8 km square at mid-latitudes). */
export const WORLD_AEROWAY_ZOOM = 14;

const MAGIC = 0x41574c46; // "FLWA" in little-endian
export const WORLD_AEROWAY_VERSION = 2;
const HEADER_BYTES = 14;
const COORD_SCALE = 16384;

export type AerowaySurface = 'asphalt' | 'concrete' | 'grass';
const SURFACES: readonly AerowaySurface[] = ['asphalt', 'concrete', 'grass'];

/** How large an airliner a stand takes: spans of 26, 36 and 60 m. */
export type StandSize = 'regional' | 'narrow' | 'wide';
const STAND_SIZES: readonly StandSize[] = ['regional', 'narrow', 'wide'];
const TURN = 2 * Math.PI, HEADINGS = 65536;

export interface WorldTaxiway {
  surface: AerowaySurface;
  /** Explicit width in metres, or 0 to use the airport-appropriate default width. */
  width: number;
  /** Short taxiway designator (e.g. 'A', 'N1', 'M'), or '' if unnamed. */
  ref: string;
  /** Polyline vertices in tile-normalized coordinates [u, v] (0..1 inside tile). */
  points: [number, number][];
}

export interface WorldApron {
  surface: AerowaySurface;
  /** Outer polygon ring in tile-normalized coordinates [u, v]. */
  ring: [number, number][];
}

export interface WorldHelipad {
  u: number;
  v: number;
  /** Pad radius in metres. */
  radius: number;
  ref: string;
}

export interface WorldGate {
  u: number;
  v: number;
  ref: string;
  /** Where an airliner stands at it: the middle of its length, where its nose points (rad, clockwise from north), and how large it may be. */
  stand?: { u: number; v: number; heading: number; size: StandSize };
}

export interface WorldAeroways {
  taxiways: WorldTaxiway[];
  aprons: WorldApron[];
  helipads: WorldHelipad[];
  gates: WorldGate[];
}

export interface TileLocalRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

function encodeAscii(s: string, maxLen = 16): Uint8Array {
  const n = Math.min(s.length, maxLen);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i);
    out[i] = c >= 0x20 && c < 0x7f ? c : 0x3f;
  }
  return out;
}

function decodeAscii(bytes: Uint8Array, off: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(bytes[off + i]);
  return s;
}

const clampInt16 = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * COORD_SCALE)));
const clampUint16 = (v: number, max = 65535) => Math.max(0, Math.min(max, Math.round(v)));
const surfaceCode = (s: AerowaySurface) => {
  const i = SURFACES.indexOf(s);
  return i >= 0 ? i : 0;
};

/** Encodes a tile's taxiways, aprons, helipads, and gates into FLWA binary format. */
export function encodeWorldAeroways(data: WorldAeroways): Uint8Array {
  const taxiways = data.taxiways.filter((t) => t.points.length >= 2).slice(0, 65535);
  const aprons = data.aprons.filter((a) => a.ring.length >= 3).slice(0, 65535);
  const helipads = data.helipads.slice(0, 65535);
  const gates = data.gates.slice(0, 65535);

  const txRefs = taxiways.map((t) => encodeAscii(t.ref));
  const hpRefs = helipads.map((h) => encodeAscii(h.ref));
  const gtRefs = gates.map((g) => encodeAscii(g.ref));

  let total = HEADER_BYTES;
  for (let i = 0; i < taxiways.length; i++) {
    total += 1 + 2 + 1 + txRefs[i].byteLength + 2 + Math.min(taxiways[i].points.length, 65535) * 4;
  }
  for (const a of aprons) {
    total += 1 + 2 + Math.min(a.ring.length, 65535) * 4;
  }
  for (let i = 0; i < helipads.length; i++) {
    total += 4 + 2 + 1 + hpRefs[i].byteLength;
  }
  for (let i = 0; i < gates.length; i++) {
    total += 4 + 1 + gtRefs[i].byteLength + (gates[i].stand ? 7 : 1);
  }

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint16(4, WORLD_AEROWAY_VERSION, true);
  view.setUint16(6, taxiways.length, true);
  view.setUint16(8, aprons.length, true);
  view.setUint16(10, helipads.length, true);
  view.setUint16(12, gates.length, true);

  let off = HEADER_BYTES;
  for (let i = 0; i < taxiways.length; i++) {
    const t = taxiways[i];
    const ref = txRefs[i];
    const pts = t.points.length > 65535 ? t.points.slice(0, 65535) : t.points;
    view.setUint8(off, surfaceCode(t.surface));
    off += 1;
    view.setUint16(off, clampUint16(t.width * 10), true);
    off += 2;
    view.setUint8(off, ref.byteLength);
    off += 1;
    out.set(ref, off);
    off += ref.byteLength;
    view.setUint16(off, pts.length, true);
    off += 2;
    for (const [u, v] of pts) {
      view.setInt16(off, clampInt16(u), true);
      view.setInt16(off + 2, clampInt16(v), true);
      off += 4;
    }
  }
  for (const a of aprons) {
    const ring = a.ring.length > 65535 ? a.ring.slice(0, 65535) : a.ring;
    view.setUint8(off, surfaceCode(a.surface));
    off += 1;
    view.setUint16(off, ring.length, true);
    off += 2;
    for (const [u, v] of ring) {
      view.setInt16(off, clampInt16(u), true);
      view.setInt16(off + 2, clampInt16(v), true);
      off += 4;
    }
  }
  for (let i = 0; i < helipads.length; i++) {
    const h = helipads[i];
    const ref = hpRefs[i];
    view.setInt16(off, clampInt16(h.u), true);
    view.setInt16(off + 2, clampInt16(h.v), true);
    view.setUint16(off + 4, clampUint16(h.radius * 10), true);
    view.setUint8(off + 6, ref.byteLength);
    off += 7;
    out.set(ref, off);
    off += ref.byteLength;
  }
  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    const ref = gtRefs[i];
    view.setInt16(off, clampInt16(g.u), true);
    view.setInt16(off + 2, clampInt16(g.v), true);
    view.setUint8(off + 4, ref.byteLength);
    off += 5;
    out.set(ref, off);
    off += ref.byteLength;
    view.setUint8(off++, g.stand ? 1 + STAND_SIZES.indexOf(g.stand.size) : 0);
    if (g.stand) {
      view.setInt16(off, clampInt16(g.stand.u), true);
      view.setInt16(off + 2, clampInt16(g.stand.v), true);
      view.setUint16(off + 4, Math.round((g.stand.heading / TURN % 1 + 1) * HEADINGS) % HEADINGS, true);
      off += 6;
    }
  }
  return out;
}

/** Whether these bytes are an aeroway file of today's version. */
export const isWorldAeroways = (bytes: Uint8Array) =>
  bytes.length >= HEADER_BYTES && decodeAscii(bytes, 0, 4) === 'FLWA' && bytes[4] === WORLD_AEROWAY_VERSION && bytes[5] === 0;

/** Decodes an FLWA binary buffer into tile-local aeroways. */
export function decodeWorldAeroways(buffer: ArrayBuffer | Uint8Array): WorldAeroways {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < HEADER_BYTES) throw new Error('FLWA: buffer too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) throw new Error('FLWA: bad magic');
  const version = view.getUint16(4, true);
  if (version !== WORLD_AEROWAY_VERSION) throw new Error(`FLWA: unsupported version ${version}`);

  const taxiwayCount = view.getUint16(6, true);
  const apronCount = view.getUint16(8, true);
  const helipadCount = view.getUint16(10, true);
  const gateCount = view.getUint16(12, true);

  let off = HEADER_BYTES;
  const need = (n: number) => {
    if (off + n > bytes.byteLength) throw new Error('FLWA: truncated payload');
  };

  const taxiways: WorldTaxiway[] = new Array(taxiwayCount);
  for (let i = 0; i < taxiwayCount; i++) {
    need(4);
    const surface = SURFACES[view.getUint8(off)] ?? 'asphalt';
    const width = view.getUint16(off + 1, true) / 10;
    const refLen = view.getUint8(off + 3);
    off += 4;
    need(refLen + 2);
    const ref = refLen ? decodeAscii(bytes, off, refLen) : '';
    off += refLen;
    const ptCount = view.getUint16(off, true);
    off += 2;
    need(ptCount * 4);
    const points: [number, number][] = new Array(ptCount);
    for (let j = 0; j < ptCount; j++) {
      points[j] = [view.getInt16(off, true) / COORD_SCALE, view.getInt16(off + 2, true) / COORD_SCALE];
      off += 4;
    }
    taxiways[i] = { surface, width, ref, points };
  }

  const aprons: WorldApron[] = new Array(apronCount);
  for (let i = 0; i < apronCount; i++) {
    need(3);
    const surface = SURFACES[view.getUint8(off)] ?? 'concrete';
    const ptCount = view.getUint16(off + 1, true);
    off += 3;
    need(ptCount * 4);
    const ring: [number, number][] = new Array(ptCount);
    for (let j = 0; j < ptCount; j++) {
      ring[j] = [view.getInt16(off, true) / COORD_SCALE, view.getInt16(off + 2, true) / COORD_SCALE];
      off += 4;
    }
    aprons[i] = { surface, ring };
  }

  const helipads: WorldHelipad[] = new Array(helipadCount);
  for (let i = 0; i < helipadCount; i++) {
    need(7);
    const u = view.getInt16(off, true) / COORD_SCALE;
    const v = view.getInt16(off + 2, true) / COORD_SCALE;
    const radius = view.getUint16(off + 4, true) / 10;
    const refLen = view.getUint8(off + 6);
    off += 7;
    need(refLen);
    const ref = refLen ? decodeAscii(bytes, off, refLen) : '';
    off += refLen;
    helipads[i] = { u, v, radius, ref };
  }

  const gates: WorldGate[] = new Array(gateCount);
  for (let i = 0; i < gateCount; i++) {
    need(5);
    const u = view.getInt16(off, true) / COORD_SCALE;
    const v = view.getInt16(off + 2, true) / COORD_SCALE;
    const refLen = view.getUint8(off + 4);
    off += 5;
    need(refLen);
    const ref = refLen ? decodeAscii(bytes, off, refLen) : '';
    off += refLen;
    need(1);
    const size = STAND_SIZES[view.getUint8(off++) - 1];
    if (size) need(6);
    gates[i] = { u, v, ref, ...(size ? { stand: {
      u: view.getInt16(off, true) / COORD_SCALE, v: view.getInt16(off + 2, true) / COORD_SCALE,
      heading: view.getUint16(off + 4, true) / HEADINGS * TURN, size,
    } } : {}) };
    if (size) off += 6;
  }

  return { taxiways, aprons, helipads, gates };
}

/** Sensible default taxiway width (m) inferred from the airport's widest runway. */
export function defaultTaxiwayWidth(maxRunwayWidthM: number): number {
  if (maxRunwayWidthM >= 40) return 22;
  if (maxRunwayWidthM >= 28) return 15;
  return 11;
}

/** Squared distance from point (px, pz) to segment (ax, az)-(bx, bz). */
function distSqToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  }
  const qx = ax + t * dx - px, qz = az + t * dz - pz;
  return qx * qx + qz * qz;
}

/** Ray-casting point-in-polygon check on an arbitrary (convex or concave) ring. */
function pointInRing(x: number, z: number, pts: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

interface IndexedTaxiway {
  surface: AerowaySurface;
  halfWidth: number;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  pts: [number, number][];
}

interface IndexedApron {
  surface: AerowaySurface;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  pts: [number, number][];
}

interface IndexedHelipad {
  x: number;
  z: number;
  radius: number;
}

/**
 * Builds a fast local-coordinate surface hit-tester for one z14 aeroway tile.
 * Used both by flight physics (smooth rolling resistance on taxiways/aprons) and
 * scenery clearance (keeping trees and buildings off paved surfaces).
 */
export function createAerowaySurfaceChecker(
  data: WorldAeroways,
  rect: TileLocalRect,
  defaultWidthM = 14,
): (x: number, z: number, margin?: number) => AerowaySurface | undefined {
  const w = rect.x1 - rect.x0;
  const d = rect.z1 - rect.z0;
  let allMinX = Infinity, allMinZ = Infinity, allMaxX = -Infinity, allMaxZ = -Infinity;

  const taxiways: IndexedTaxiway[] = [];
  for (const t of data.taxiways) {
    if (t.points.length < 2) continue;
    const halfWidth = (t.width > 0 ? t.width : defaultWidthM) / 2;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    const pts: [number, number][] = new Array(t.points.length);
    for (let i = 0; i < t.points.length; i++) {
      const x = rect.x0 + t.points[i][0] * w;
      const z = rect.z0 + t.points[i][1] * d;
      pts[i] = [x, z];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    minX -= halfWidth;
    maxX += halfWidth;
    minZ -= halfWidth;
    maxZ += halfWidth;
    if (minX < allMinX) allMinX = minX;
    if (maxX > allMaxX) allMaxX = maxX;
    if (minZ < allMinZ) allMinZ = minZ;
    if (maxZ > allMaxZ) allMaxZ = maxZ;
    taxiways.push({ surface: t.surface, halfWidth, minX, minZ, maxX, maxZ, pts });
  }

  const aprons: IndexedApron[] = [];
  for (const a of data.aprons) {
    if (a.ring.length < 3) continue;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    const pts: [number, number][] = new Array(a.ring.length);
    for (let i = 0; i < a.ring.length; i++) {
      const x = rect.x0 + a.ring[i][0] * w;
      const z = rect.z0 + a.ring[i][1] * d;
      pts[i] = [x, z];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    if (minX < allMinX) allMinX = minX;
    if (maxX > allMaxX) allMaxX = maxX;
    if (minZ < allMinZ) allMinZ = minZ;
    if (maxZ > allMaxZ) allMaxZ = maxZ;
    aprons.push({ surface: a.surface, minX, minZ, maxX, maxZ, pts });
  }

  const helipads: IndexedHelipad[] = [];
  for (const h of data.helipads) {
    const x = rect.x0 + h.u * w;
    const z = rect.z0 + h.v * d;
    const r = Math.max(4, h.radius);
    if (x - r < allMinX) allMinX = x - r;
    if (x + r > allMaxX) allMaxX = x + r;
    if (z - r < allMinZ) allMinZ = z - r;
    if (z + r > allMaxZ) allMaxZ = z + r;
    helipads.push({ x, z, radius: r });
  }

  if (!taxiways.length && !aprons.length && !helipads.length) {
    return () => undefined;
  }

  return (x: number, z: number, margin = 0): AerowaySurface | undefined => {
    if (x < allMinX - margin || x > allMaxX + margin || z < allMinZ - margin || z > allMaxZ + margin) {
      return undefined;
    }
    for (let i = 0; i < taxiways.length; i++) {
      const t = taxiways[i];
      if (x < t.minX - margin || x > t.maxX + margin || z < t.minZ - margin || z > t.maxZ + margin) continue;
      const reachSq = (t.halfWidth + margin) * (t.halfWidth + margin);
      const pts = t.pts;
      for (let j = 0; j + 1 < pts.length; j++) {
        if (distSqToSegment(x, z, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1]) <= reachSq) {
          return t.surface;
        }
      }
    }
    for (let i = 0; i < aprons.length; i++) {
      const a = aprons[i];
      if (x < a.minX - margin || x > a.maxX + margin || z < a.minZ - margin || z > a.maxZ + margin) continue;
      if (pointInRing(x, z, a.pts)) return a.surface;
      if (margin > 0) {
        const mSq = margin * margin;
        const pts = a.pts;
        for (let j = 0, k = pts.length - 1; j < pts.length; k = j++) {
          if (distSqToSegment(x, z, pts[k][0], pts[k][1], pts[j][0], pts[j][1]) <= mSq) {
            return a.surface;
          }
        }
      }
    }
    for (let i = 0; i < helipads.length; i++) {
      const h = helipads[i];
      const r = h.radius + margin;
      const dx = x - h.x, dz = z - h.z;
      if (dx * dx + dz * dz <= r * r) return 'concrete';
    }
    return undefined;
  };
}

/** Returns every z14 world aeroway tile intersecting the square [x - reach, x + reach] x [z - reach, z + reach]. */
export const worldAerowayTilesAround = worldTreeTilesAround;
