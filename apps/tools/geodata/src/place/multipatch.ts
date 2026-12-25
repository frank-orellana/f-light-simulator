// The 3D shapes that ArcGIS servers give (esriGeometryMultiPatch, `binaryPatches` in a query's JSON),
// and faces that may point either way turned to face out, as the game draws them.
import { unzlibSync } from 'fflate';
import earcut from 'earcut';
import type { Solid } from './solid.ts';

type Point = readonly [number, number, number];
/** Kinds of part (the low four bits of its type). */
const STRIP = 0, FAN = 1, OUTER = 2, INNER = 3, FIRST = 4, RING = 5, TRIANGLES = 6;

/** Bytes before what is packed. */
const HEAD = 12;

/** A multipatch's corners, by `place` from its own coordinates to metres (x east, y up, z north), and triangles. */
export function parseMultipatch(base64: string, place: (x: number, y: number, z: number) => Point): Solid {
  const data = unzlibSync(Buffer.from(base64, 'base64').subarray(HEAD));
  const view = new DataView(data.buffer, data.byteOffset, data.length), parts = view.getInt32(36, true), count = view.getInt32(40, true);
  const starts = 44, types = starts + 4 * parts, xy = types + 4 * parts, z = xy + 16 * count + 16;
  const points = Array.from({ length: count }, (_, i) => place(view.getFloat64(xy + 16 * i, true), view.getFloat64(xy + 16 * i + 8, true), view.getFloat64(z + 8 * i, true)));
  const triangles: Solid['triangles'] = [];
  /** An outline and the holes in it, until the next outline. */
  let rings: number[][] = [];
  const close = () => {
    if (rings.length) triangles.push(...fillRings(points, rings));
    rings = [];
  };
  for (let p = 0; p < parts; p++) {
    const from = view.getInt32(starts + 4 * p, true), to = p + 1 < parts ? view.getInt32(starts + 4 * p + 4, true) : count, type = view.getInt32(types + 4 * p, true) & 15;
    if (type !== INNER) close();
    if (type === STRIP) for (let i = from; i + 2 < to; i++) triangles.push((i - from) % 2 ? [i + 1, i, i + 2] : [i, i + 1, i + 2]);
    else if (type === FAN) for (let i = from + 1; i + 1 < to; i++) triangles.push([from, i, i + 1]);
    else if (type === TRIANGLES) for (let i = from; i + 2 < to; i += 3) triangles.push([i, i + 1, i + 2]);
    else if (type === OUTER || type === INNER || type === FIRST || type === RING) rings.push(Array.from({ length: to - from - 1 }, (_, i) => from + i)); // its last corner is its first
    else throw new Error(`multipatch: part of type ${type}`);
  }
  close();
  return { points, triangles };
}

/** A flat outline and its holes as triangles, in the plane that shows it largest. */
function fillRings(points: Point[], rings: number[][]): Solid['triangles'] {
  const n = [0, 0, 0], ring = rings[0], o = points[ring[0]];
  ring.forEach((i, k) => {
    const a = points[i], b = points[ring[(k + 1) % ring.length]];
    for (let c = 0; c < 3; c++) { const p = (c + 1) % 3, q = (c + 2) % 3; n[c] += (a[p] - o[p]) * (b[q] - o[q]) - (a[q] - o[q]) * (b[p] - o[p]); }
  });
  const size = n.map(Math.abs), out = size.indexOf(Math.max(...size)), [u, v] = [(out + 1) % 3, (out + 2) % 3], all = rings.flat(), holes: number[] = [];
  let at = 0;
  for (const r of rings.slice(0, -1)) holes.push(at += r.length);
  const t = earcut(all.flatMap((i) => [points[i][u], points[i][v]]), holes);
  return Array.from({ length: t.length / 3 }, (_, i) => [all[t[3 * i]], all[t[3 * i + 1]], all[t[3 * i + 2]]]);
}

/** How far beside a wall is looked for a roof, m. */
const BESIDE = 0.15;
/** Cells of the plan that roofs are found by, m. */
const CELL = 4;
/** Places on a wall's triangle that are looked at, as shares of its corners. */
const SPOTS = [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8], [0.45, 0.45, 0.1], [0.1, 0.45, 0.45], [0.45, 0.1, 0.45]];

/**
 * A building whose faces point any way, wound as the game's: roofs face up, and a wall away from the
 * side that has a roof over it. Walls with a roof over both sides are inside: left out. One with none
 * on either (a parapet) stays as it was.
 */
export function outward({ points, triangles }: Solid): Solid {
  const cross = ([a, b, c]: readonly number[]): Point => {
    const [p, q, r] = [points[a], points[b], points[c]], u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  };
  const flip = ([a, b, c]: Solid['triangles'][number]): Solid['triangles'][number] => [a, c, b];
  const roofs = new Map<string, Solid['triangles']>(), walls: { t: Solid['triangles'][number]; n: Point }[] = [], kept: Solid['triangles'] = [];
  for (const t of triangles) {
    const n = cross(t), size = Math.hypot(...n);
    if (size < 1e-4) continue;
    if (Math.abs(n[1]) < 0.1 * size) { walls.push({ t, n: [n[0] / size, 0, n[2] / size] }); continue; }
    kept.push(n[1] > 0 ? flip(t) : t); // what it is wound to points in
    const xs = t.map((i) => points[i][0] / CELL), zs = t.map((i) => points[i][2] / CELL);
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) for (let z = Math.floor(Math.min(...zs)); z <= Math.max(...zs); z++) {
      const at = roofs.get(`${x},${z}`);
      if (at) at.push(t); else roofs.set(`${x},${z}`, [t]);
    }
  }
  const under = (x: number, y: number, z: number) => (roofs.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some(([a, b, c]) => {
    const [p, q, r] = [points[a], points[b], points[c]], d = (q[0] - p[0]) * (r[2] - p[2]) - (r[0] - p[0]) * (q[2] - p[2]);
    const s = ((x - p[0]) * (r[2] - p[2]) - (r[0] - p[0]) * (z - p[2])) / d, t = ((q[0] - p[0]) * (z - p[2]) - (x - p[0]) * (q[2] - p[2])) / d;
    return s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6 && p[1] + s * (q[1] - p[1]) + t * (r[1] - p[1]) > y;
  });
  for (const { t, n } of walls) {
    let turn = 0, inside = 0;
    for (const w of SPOTS) {
      const [x, y, z] = [0, 1, 2].map((k) => w[0] * points[t[0]][k] + w[1] * points[t[1]][k] + w[2] * points[t[2]][k]);
      const ahead = under(x + n[0] * BESIDE, y, z + n[2] * BESIDE), behind = under(x - n[0] * BESIDE, y, z - n[2] * BESIDE);
      if (ahead && behind) inside++; else turn += +ahead - +behind;
    }
    if (inside === SPOTS.length) continue;
    kept.push(turn < 0 ? flip(t) : t);
  }
  return { points, triangles: kept };
}
