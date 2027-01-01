// The mountains beyond the drawn ground (docs/TERRAIN.md, "Distant mountains"): which part of the
// skyline a place keeps, the file geodata bakes for it (mountains.bin, with a photo beside it), and how
// high the fogged ground in front of them stands from where the eye is now.
//
// Binary format ('FLMT', little-endian, one version until launch):
//   Header (8 bytes): 'FLMT' (4 ASCII), sectors Uint16, vertices Uint16
//   Triangle count, Uint32
//   Sectors: start and width, Float32 each (degrees from north, clockwise)
//   Vertices, sector by sector: column Uint16 (across all sectors side by side, MOUNTAIN_COLUMNS + 1 each),
//     row Uint16, height Int16 (m over the place's origin, the earth's curve taken off)
//   Triangles: vertex indices, Uint16 x 3, the farthest first: they are drawn without depth
import type { Vec3 } from './math.ts';

/** Where they start and end, m from the place's origin. */
export const MOUNTAIN_NEAR = 12_000, MOUNTAIN_FAR = 120_000;
/** A sector's grid: steps across it, and from near to far (each the same part farther than the last). */
export const MOUNTAIN_COLUMNS = 512, MOUNTAIN_ROWS = 512;
/** The height over the field that the skyline is judged from, m. */
export const MOUNTAIN_EYE = 150;
export const MOUNTAIN_FORMAT = 'FLMT' as const;
const MAGIC = [0x46, 0x4c, 0x4d, 0x54];
const RAD = Math.PI / 180;

/** Degrees from north, clockwise. */
export interface MountainSector { start: number; width: number }

export interface FarMountains {
  sectors: MountainSector[];
  /** Column, row and height of each vertex. */
  columns: Uint16Array;
  rows: Uint16Array;
  heights: Int16Array;
  triangles: Uint16Array;
}

/** How far the earth curves away under a level line of sight, m, with the air's usual bending of light (0.13 of it). */
export const earthDrop = (distance: number) => distance * distance * 0.87 / (2 * 6_371_000);

/** A grid row's distance from the origin, m. */
export const mountainDistance = (row: number) => MOUNTAIN_NEAR * (MOUNTAIN_FAR / MOUNTAIN_NEAR) ** (row / MOUNTAIN_ROWS);

/** A stretch of skyline is kept from this angle over the flat horizon, degrees, if it is this wide, and then as far as the ridge stays over the low one. */
const HIGH = 0.75, WIDE = 2, LOW = 0.4;

/**
 * The sectors worth drawing, from the skyline's angle over the flat horizon in degrees, at even
 * bearings from north, clockwise. None: the place has no mountains.
 */
export function mountainSectors(skyline: ArrayLike<number>): MountainSector[] {
  const n = skyline.length, step = 360 / n, keep = new Uint8Array(n);
  const at = (i: number) => skyline[((i % n) + n) % n];
  for (let i = 0; i < n; i++) {
    if (at(i) < HIGH || (at(i - 1) >= HIGH && i > 0)) continue; // a run's start; one across north is met from its first part too
    let from = i, to = i;
    while (to - from < n - 1 && at(to + 1) >= HIGH) to++;
    while (to - from < n - 1 && at(from - 1) >= HIGH) from--;
    if ((to - from + 1) * step < WIDE) continue;
    while (to - from < n - 1 && at(to + 1) >= LOW) to++;
    while (to - from < n - 1 && at(from - 1) >= LOW) from--;
    for (let k = from; k <= to; k++) keep[((k % n) + n) % n] = 1;
  }
  const gap = keep.indexOf(0);
  if (gap < 0) return [{ start: 0, width: 360 }];
  const sectors: MountainSector[] = [];
  for (let i = gap + 1; i <= gap + n; i++) {
    if (!keep[i % n] || keep[(i - 1) % n]) continue;
    let count = 1;
    while (keep[(i + count) % n]) count++;
    sectors.push({ start: (i % n) * step, width: count * step });
  }
  return sectors.sort((a, b) => a.start - b.start);
}

export function encodeMountains({ sectors, columns, rows, heights, triangles }: FarMountains): Uint8Array {
  const count = columns.length;
  if (count > 65535 || rows.length !== count || heights.length !== count || triangles.length % 3) throw new Error('mountain file: wrong counts');
  const bytes = new Uint8Array(12 + sectors.length * 8 + count * 6 + triangles.length * 2), view = new DataView(bytes.buffer);
  bytes.set(MAGIC, 0);
  view.setUint16(4, sectors.length, true);
  view.setUint16(6, count, true);
  view.setUint32(8, triangles.length / 3, true);
  let at = 12;
  for (const { start, width } of sectors) {
    view.setFloat32(at, start, true);
    view.setFloat32(at + 4, width, true);
    at += 8;
  }
  for (let i = 0; i < count; i++, at += 6) {
    view.setUint16(at, columns[i], true);
    view.setUint16(at + 2, rows[i], true);
    view.setInt16(at + 4, heights[i], true);
  }
  for (const v of triangles) { view.setUint16(at, v, true); at += 2; }
  return bytes;
}

export function decodeMountains(buffer: ArrayBuffer): FarMountains {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  if (bytes.length < 12 || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error('mountain file: bad magic');
  const parts = view.getUint16(4, true), count = view.getUint16(6, true), corners = view.getUint32(8, true) * 3;
  if (bytes.length !== 12 + parts * 8 + count * 6 + corners * 2) throw new Error('mountain file: wrong size');
  let at = 12;
  const sectors = Array.from({ length: parts }, (_, i) => ({ start: view.getFloat32(at + i * 8, true), width: view.getFloat32(at + i * 8 + 4, true) }));
  if (!sectors.every(({ start, width }) => Math.abs(start) <= 720 && width > 0 && width <= 360)) throw new Error('mountain file: a damaged sector');
  at += parts * 8;
  const columns = new Uint16Array(count), rows = new Uint16Array(count), heights = new Int16Array(count), triangles = new Uint16Array(corners);
  for (let i = 0; i < count; i++, at += 6) {
    columns[i] = view.getUint16(at, true);
    rows[i] = view.getUint16(at + 2, true);
    heights[i] = view.getInt16(at + 4, true);
    if (columns[i] > parts * (MOUNTAIN_COLUMNS + 1) - 1 || rows[i] > MOUNTAIN_ROWS) throw new Error('mountain file: a vertex off its grid');
  }
  for (let i = 0; i < corners; i++, at += 2) {
    triangles[i] = view.getUint16(at, true);
    if (triangles[i] >= count) throw new Error('mountain file: a triangle without its vertex');
  }
  return { sectors, columns, rows, heights, triangles };
}

/**
 * How steeply under the eye's level they are seen down to, rise over distance: where they have faded wholly if no nearer
 * ground hides more. And so deep their skirts hang, from an eye this far to the field's other side, m.
 */
export const MOUNTAIN_LOWEST = -0.05;
const SKIRT_FROM = 30_000;

/** The low edges, where the file leaves out the country at their foot (no higher than MOUNTAIN_EYE): triangle and corner of each. */
function lowEdges({ rows, heights, triangles }: FarMountains): number[] {
  const edges = new Set<number>(), open: number[] = [], next = (i: number) => (i % 3 === 2 ? i - 2 : i + 1);
  for (let i = 0; i < triangles.length; i++) edges.add(triangles[i] * 65536 + triangles[next(i)]);
  for (let i = 0; i < triangles.length; i++) {
    const a = triangles[i], b = triangles[next(i)];
    if (heights[a] <= MOUNTAIN_EYE && heights[b] <= MOUNTAIN_EYE && rows[a] + rows[b] > 0 && !edges.has(b * 65536 + a)) open.push(i);
  }
  return open;
}

/**
 * What a renderer needs of them: positions in the map's frame, places in the photo, degrees to each side of the sector, and
 * triangles, the farthest first. A skirt hangs from each low edge, so that from anywhere a mountain goes on down into the haze.
 */
export function mountainMesh(mountains: FarMountains) {
  const open = lowEdges(mountains), count = mountains.columns.length, { sectors, triangles } = mountains;
  const hung = new Map<number, number>(), from: number[] = [];
  const under = (v: number) => {
    let at = hung.get(v);
    if (at === undefined) { hung.set(v, at = count + from.length); from.push(v); }
    return at;
  };
  const indices: number[] = [];
  for (let i = 0, k = 0; i < triangles.length; i += 3) {
    for (; k < open.length && open[k] < i + 3; k++) {
      const a = triangles[open[k]], b = triangles[open[k] % 3 === 2 ? open[k] - 2 : open[k] + 1];
      indices.push(b, a, under(a), b, under(a), under(b));
    }
    indices.push(triangles[i], triangles[i + 1], triangles[i + 2]);
  }
  const all = (values: Uint16Array) => Uint16Array.from({ length: count + from.length }, (_, i) => values[i < count ? i : from[i - count]]);
  const columns = all(mountains.columns), rows = all(mountains.rows);
  const n = columns.length, positions = new Float32Array(n * 3), uvs = new Float32Array(n * 2), sides = new Float32Array(n * 2);
  const total = sectors.reduce((sum, s) => sum + s.width, 0), before: number[] = [];
  sectors.reduce((sum, s) => { before.push(sum); return sum + s.width; }, 0);
  for (let i = 0; i < n; i++) {
    const part = Math.floor(columns[i] / (MOUNTAIN_COLUMNS + 1)), { start, width } = sectors[part];
    const across = columns[i] % (MOUNTAIN_COLUMNS + 1) / MOUNTAIN_COLUMNS * width;
    const bearing = (start + across) * RAD, d = mountainDistance(rows[i]);
    positions.set([Math.sin(bearing) * d, i < count ? mountains.heights[i] : MOUNTAIN_LOWEST * (d + SKIRT_FROM), Math.cos(bearing) * d], i * 3);
    uvs.set([(before[part] + across) / total, rows[i] / MOUNTAIN_ROWS], i * 2);
    sides.set(width >= 360 ? [360, 360] : [across, width - across], i * 2); // all round: no sides
  }
  return { positions, uvs, sides, indices: n > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices) };
}

/**
 * The ground between these distances from the eye, m, looked at every so many, is fogged (nearly) to the sky's
 * colour and still drawn before the mountains, which stand in front of all beyond.
 */
const FOG_FROM = 9_000, FOG_TO = 11_500, FOG_STEP = 250;

/**
 * How steeply the eye looks up (or down, below 0) at the highest fogged ground along a bearing
 * (radians, clockwise from north): rise over distance. ground: undefined where none is drawn. -1: nothing there.
 */
export function fogSlope(ground: (x: number, z: number) => number | undefined, [x, y, z]: Readonly<Vec3>, bearing: number): number {
  const east = Math.sin(bearing), north = Math.cos(bearing);
  let most = -1;
  for (let d = FOG_FROM; d <= FOG_TO; d += FOG_STEP) {
    const h = ground(x + east * d, z + north * d);
    if (h !== undefined && (h - y) / d > most) most = (h - y) / d;
  }
  return most;
}

/** The ridges' heights, roughly: so many bearings from north round the place's origin, and so many distances. */
const RIDGE_BEARINGS = 256, RIDGE_ROWS = 32; // the first a power of two

/** The highest ground near each bearing and distance, m, for ridgeSlopes. -Infinity: none there. */
export function mountainRidges({ positions }: Pick<ReturnType<typeof mountainMesh>, 'positions'>): Float32Array {
  const ridges = new Float32Array(RIDGE_BEARINGS * (RIDGE_ROWS + 1)).fill(-Infinity);
  for (let i = 0; i < positions.length; i += 3) {
    const at = ridgeCell(positions[i], positions[i + 2]), row = Math.floor(at / RIDGE_BEARINGS), b = at % RIDGE_BEARINGS;
    // Its neighbours too: a crest has a vertex only where it bends.
    for (let r = Math.max(0, row - 1); r <= Math.min(RIDGE_ROWS, row + 1); r++) {
      for (let n = b - 1; n <= b + 1; n++) {
        const cell = r * RIDGE_BEARINGS + (n + RIDGE_BEARINGS) % RIDGE_BEARINGS;
        ridges[cell] = Math.max(ridges[cell], positions[i + 1]);
      }
    }
  }
  return ridges;
}

function ridgeCell(x: number, z: number): number {
  const row = Math.round(Math.log(Math.hypot(x, z) / MOUNTAIN_NEAR) / Math.log(MOUNTAIN_FAR / MOUNTAIN_NEAR) * RIDGE_ROWS);
  const b = Math.round(Math.atan2(x, z) / (2 * Math.PI) * RIDGE_BEARINGS);
  return Math.min(RIDGE_ROWS, Math.max(0, row)) * RIDGE_BEARINGS + (b + RIDGE_BEARINGS) % RIDGE_BEARINGS;
}

/** How far each row of the ridges is, m, and so far from the eye they are looked for. */
const ROW_AT = Float64Array.from({ length: RIDGE_ROWS + 1 }, (_, row) => mountainDistance(row * MOUNTAIN_ROWS / RIDGE_ROWS));
/** Where each row of the ridges gives way to the next, squared (m), and none is nearer the field; which way each bearing's cell ends. */
const NONE_TO = mountainDistance(-0.5 * MOUNTAIN_ROWS / RIDGE_ROWS) ** 2;
const ROW_ENDS = Float64Array.from({ length: RIDGE_ROWS }, (_, row) => mountainDistance((row + 0.5) * MOUNTAIN_ROWS / RIDGE_ROWS) ** 2);
const END_EAST = Float64Array.from({ length: RIDGE_BEARINGS }, (_, b) => Math.sin((b + 0.5) / RIDGE_BEARINGS * 2 * Math.PI));
const END_NORTH = Float64Array.from({ length: RIDGE_BEARINGS }, (_, b) => Math.cos((b + 0.5) / RIDGE_BEARINGS * 2 * Math.PI));

/**
 * How steeply the skyline of the mountains is looked up at along a bearing (radians) from a point. -1: none there.
 * Some each frame (farMountains.ts), so the cells are ridgeCell's without its logarithm and arctangent: each is the last
 * one's neighbour, or near it.
 */
export function ridgeSlope(ridges: Float32Array, [x, y, z]: Readonly<Vec3>, bearing: number): number {
  const east = Math.sin(bearing), north = Math.cos(bearing), last = RIDGE_BEARINGS - 1;
  let most = -1, r = 0, b = Math.round(bearing / (2 * Math.PI) * RIDGE_BEARINGS) & last;
  for (const d of ROW_AT) {
    const px = x + east * d, pz = z + north * d, far = px * px + pz * pz;
    if (far < NONE_TO) continue; // the field
    while (r < RIDGE_ROWS && far >= ROW_ENDS[r]) r++;
    while (r > 0 && far < ROW_ENDS[r - 1]) r--;
    for (let turns = 0; turns < last && px * END_NORTH[b] - pz * END_EAST[b] >= 0; turns++) b = (b + 1) & last; // never for ever
    for (let before = (b - 1) & last; px * END_NORTH[before] - pz * END_EAST[before] < 0; before = (b - 1) & last) b = before;
    most = Math.max(most, (ridges[r * RIDGE_BEARINGS + b] - y) / d);
  }
  return most;
}

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** How clear the mountains are as a whole at a bearing, 0..1, by their skyline's rise over the fogged ground, rise over distance: low over it only small tops would stand over the haze. */
export const skylineClear = (overFog: number) => smooth(0.006, 0.03, overFog);

/** Wholly gone at one bearing, they are wholly there this many on at the soonest. */
export const TAPER = 8;
/**
 * How clear they are at a bearing, 0..1, no sooner clear than TAPER allows after one beside it where they are less so, or not there: a
 * range that ends, or goes behind a fogged hill, thins out instead of breaking off.
 */
export function tapered(clear: ArrayLike<number>, at: number): number {
  const n = clear.length;
  let least = clear[at];
  for (let i = 1; i < TAPER; i++) least = Math.min(least, clear[(at + i) % n] + i / TAPER, clear[(at - i + n) % n] + i / TAPER);
  return least;
}

/** Whether a bearing (degrees) is in one of the sectors, or this near to it. */
export const inSectors = (sectors: readonly MountainSector[], bearing: number, near = 0) =>
  sectors.some(({ start, width }) => ((bearing - start + near) % 360 + 360) % 360 <= width + near * 2);
