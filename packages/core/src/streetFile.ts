// Street file: a place's streets as lines, for the ground to be drawn with. Geodata writes it
// (streets.bin) from OpenStreetMap, apart from the place's other files as its licence asks, and
// place.json names it under features.streets with STREET_FILE_FORMAT.
//
// Binary format ('FLST', little-endian):
//   Header (28 bytes):
//     0  'FLST' (4 ASCII)            4  version, Uint16 = 1       6  zero, Uint16
//     8  origin x, Float64 (m)       16 origin z, Float64 (m)     24 line count, Uint32
//   Lines, one after the other:
//     class: Uint8 (into STREET_KINDS), flags: Uint8 (bits: 1 = on a bridge, 2 = unpaved), width: Uint16 (dm), points: Uint16
//     points: x, z Int16 each (dm from the origin)
/** What a street is, as OpenMapTiles classes it. */
export const STREET_KINDS = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'raceway', 'busway',
] as const;
export type StreetKind = typeof STREET_KINDS[number];

export interface Street {
  kind: StreetKind;
  width_m: number;
  /** Its middle, x and z in the map's frame, m: at least two points. */
  points: [number, number][];
  /** It stands above the ground (or the water) here. */
  bridge?: true;
  /** Dirt, gravel or sand, as the map says; one that it says nothing of is paved. */
  unpaved?: true;
}

export const STREET_FILE_VERSION = 1;
export const STREET_FILE_FORMAT = 'FLST' as const;
const MAGIC = [0x46, 0x4c, 0x53, 0x54]; // 'FLST'
const HEADER_BYTES = 28;
const LINE_BYTES = 6;
const POINT_BYTES = 4;
const BRIDGE = 1, UNPAVED = 2;
/** Farther than any map's origin is from its own files', m. */
const FAR = 1e7;

/** The file for these streets. Throws on a point more than 3276.7 m from the origin along an axis. */
export function encodeStreets(origin: { x: number; z: number }, streets: readonly Street[]): Uint8Array {
  const size = streets.reduce((n, s) => n + LINE_BYTES + s.points.length * POINT_BYTES, HEADER_BYTES);
  const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
  bytes.set(MAGIC, 0);
  view.setUint16(4, STREET_FILE_VERSION, true);
  view.setFloat64(8, origin.x, true);
  view.setFloat64(16, origin.z, true);
  view.setUint32(24, streets.length, true);
  let at = HEADER_BYTES;
  streets.forEach((s, i) => {
    const kind = STREET_KINDS.indexOf(s.kind), width = Math.round(s.width_m * 10);
    if (kind < 0) throw new Error(`street file: street ${i} kind '${s.kind}'`);
    if (!(width > 0 && width <= 65535)) throw new Error(`street file: street ${i} width ${s.width_m}`);
    if (s.points.length < 2 || s.points.length > 65535) throw new Error(`street file: street ${i} has ${s.points.length} points`);
    view.setUint8(at, kind);
    view.setUint8(at + 1, (s.bridge ? BRIDGE : 0) | (s.unpaved ? UNPAVED : 0));
    view.setUint16(at + 2, width, true);
    view.setUint16(at + 4, s.points.length, true);
    at += LINE_BYTES;
    for (const [x, z] of s.points) {
      const dx = Math.round((x - origin.x) * 10), dz = Math.round((z - origin.z) * 10);
      if (!(Math.abs(dx) <= 32767 && Math.abs(dz) <= 32767)) throw new Error(`street file: street ${i} too far from the origin`);
      view.setInt16(at, dx, true);
      view.setInt16(at + 2, dz, true);
      at += POINT_BYTES;
    }
  });
  return bytes;
}

/** Reads a street file; throws on a wrong magic, another version, an unknown class or a damaged file. */
export function decodeStreets(buffer: ArrayBuffer | ArrayBufferView): Street[] {
  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (bytes.byteLength < 4 || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error('street file: bad magic');
  if (bytes.byteLength < HEADER_BYTES) throw new Error('street file: truncated');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== STREET_FILE_VERSION) throw new Error(`street file: unsupported version ${version}`);
  const x0 = view.getFloat64(8, true), z0 = view.getFloat64(16, true), count = view.getUint32(24, true);
  if (!(Math.abs(x0) < FAR && Math.abs(z0) < FAR)) throw new Error('street file: damaged origin');
  const streets: Street[] = [];
  let at = HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    if (at + LINE_BYTES > bytes.byteLength) throw new Error('street file: truncated');
    const kind = STREET_KINDS[view.getUint8(at)], flags = view.getUint8(at + 1);
    const width_m = view.getUint16(at + 2, true) / 10, n = view.getUint16(at + 4, true);
    if (!kind) throw new Error(`street file: street ${i} of an unknown class`);
    if (!width_m || n < 2) throw new Error(`street file: street ${i} damaged`);
    at += LINE_BYTES;
    if (at + n * POINT_BYTES > bytes.byteLength) throw new Error('street file: truncated');
    const points: [number, number][] = [];
    for (let k = 0; k < n; k++, at += POINT_BYTES) points.push([x0 + view.getInt16(at, true) / 10, z0 + view.getInt16(at + 2, true) / 10]);
    streets.push({ kind, width_m, points, ...(flags & BRIDGE ? { bridge: true as const } : {}), ...(flags & UNPAVED ? { unpaved: true as const } : {}) });
  }
  return streets;
}

/** Whether these bytes are a street file of today's version. */
export const isStreetFile = (bytes: Uint8Array) =>
  bytes.length >= HEADER_BYTES && MAGIC.every((b, i) => bytes[i] === b) && bytes[4] === STREET_FILE_VERSION && bytes[5] === 0;

/** The parts of a line inside a rectangle, each cut exactly at its edge. */
export function clipLine(
  line: readonly (readonly [number, number])[],
  { x0, z0, x1, z1 }: { x0: number; z0: number; x1: number; z1: number },
): [number, number][][] {
  const parts: [number, number][][] = [];
  let part: [number, number][] | undefined;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az;
    let from = 0, to = 1;
    // Each edge keeps the stretch where p t <= q (Liang and Barsky).
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
      if (p === 0) { if (q < 0) to = -1; }
      else if (p < 0) from = Math.max(from, q / p);
      else to = Math.min(to, q / p);
    }
    if (from >= to) { part = undefined; continue; }
    if (from > 0 || !part) parts.push(part = [[ax + from * dx, az + from * dz]]);
    part.push([ax + to * dx, az + to * dz]);
    if (to < 1) part = undefined;
  }
  return parts;
}
