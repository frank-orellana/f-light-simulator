// A building's model as the game draws it: its triangles gathered into flat faces, each knowing
// where on its wall it is (so that windows run on round a corner tower), the small parts told
// from the large, what nobody sees left out, and a simpler shape for far away. For cities' own
// models (bostonModels.ts).
import { MeshoptSimplifier } from 'meshoptimizer';
import { rectangle } from './footprints.ts';
import type { CityFace } from './simCore.ts';

type Point = readonly [number, number, number];
/** Metres: x east, y up from the ground, z north. Triangles wound as the game's (their cross product points in). */
export interface Solid { points: Point[]; triangles: [number, number, number][] }

/** Corners this near are one, m. */
const WELD = 0.02;
/** Walls go on down into the ground by this, m, as it slopes. */
const FOOT = 1.2;
/** Parts whose box is smaller than this, m³, are detail. */
const SMALL = 150;
/** How far from the building's own the shape for far away may be, m. */
const FAR_ERROR = 2;
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Sets of numbers joined into one. */
class Sets {
  private readonly up: number[];
  constructor(n: number) { this.up = Array.from({ length: n }, (_, i) => i); }
  of(i: number): number {
    while (this.up[i] !== i) i = this.up[i] = this.up[this.up[i]];
    return i;
  }
  join(a: number, b: number) { this.up[this.of(a)] = this.of(b); }
}

export function facesOf(solid: Solid): { points: Point[]; faces: CityFace[]; large: number; own: number } {
  // Corners welded; what is below the ground pulled up to just under it, which flattens what is all there.
  const points: Point[] = [], ids = new Map<string, number>();
  const id = solid.points.map(([x, y, z]) => {
    const p: Point = [x, Math.max(-FOOT, y < 1 && y <= lowest(solid) + 0.5 ? -FOOT : y), z];
    const key = p.map((v) => Math.round(v / WELD)).join();
    let n = ids.get(key);
    if (n === undefined) { ids.set(key, n = points.length); points.push(p); }
    return n;
  });
  const { faces, large } = gather(points, solid.triangles.map((t) => t.map((i) => id[i])));
  const simple = gather(points, simpler(points, faces.slice(0, large).flatMap((f) => Array.from(f.corners))));
  return { points, faces: [...faces, ...simple.faces], large, own: faces.length };
}

type Triangle = { c: number[]; n: Point; d: number };
function gather(points: Point[], list: number[][]): { faces: CityFace[]; large: number } {
  const triangles: Triangle[] = [], seen = new Set<string>();
  for (const c of list) {
    const [a, b, d] = c;
    if (a === b || b === d || a === d) continue;
    const u = sub(points[b], points[a]), v = sub(points[d], points[a]);
    const n = [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]] as const, size = Math.hypot(...n);
    if (size < 1e-3) continue;
    const normal: Point = [n[0] / size, n[1] / size, n[2] / size];
    if (normal[1] < -0.7 && Math.max(points[a][1], points[b][1], points[d][1]) < 2) continue; // its underside
    const key = [...c].sort((p, q) => p - q).join();
    if (seen.has(key)) continue;
    seen.add(key);
    triangles.push({ c, n: normal, d: dot(normal, points[a]) });
  }

  // Triangles that share an edge and a plane are one face; those that share a corner, one part.
  const flat = new Sets(triangles.length), parts = new Sets(points.length), edges = new Map<string, number[]>();
  triangles.forEach(({ c }, i) => {
    for (let k = 0; k < 3; k++) {
      const a = c[k], b = c[(k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`;
      parts.join(a, b);
      const at = edges.get(key);
      if (at) at.push(i); else edges.set(key, [i]);
    }
  });
  for (const [first, ...rest] of edges.values()) {
    for (const i of rest) {
      const a = triangles[first], b = triangles[i];
      if (dot(a.n, b.n) > 0.9995 && Math.abs(a.d - b.d) < 0.05) flat.join(first, i);
    }
  }
  const boxes = new Map<number, [number, number, number, number, number, number]>();
  points.forEach((p, i) => {
    const part = parts.of(i), box = boxes.get(part);
    if (!box) boxes.set(part, [...p, ...p]);
    else for (let k = 0; k < 3; k++) { box[k] = Math.min(box[k], p[k]); box[k + 3] = Math.max(box[k + 3], p[k]); }
  });
  const isLarge = (corner: number) => {
    const b = boxes.get(parts.of(corner))!;
    return (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]) >= SMALL;
  };

  const groups = new Map<number, number[]>();
  triangles.forEach((_, i) => { const g = groups.get(flat.of(i)); if (g) g.push(i); else groups.set(flat.of(i), [i]); });
  const faces = [...groups.values()].map((list) => {
    const n = triangles[list[0]].n, corners = list.flatMap((i) => triangles[i].c);
    return { n, corners, start: 0, length: 0, large: isLarge(corners[0]) };
  });
  unroll(points, faces);
  faces.sort((a, b) => +b.large - +a.large);
  return { faces: faces.map(({ corners, start, length }) => ({ corners, start, length })), large: faces.filter((f) => f.large).length };
}

/** What stands for these triangles far away: a box if they are about that, else fewer of them. Adds the box's corners to the points. */
function simpler(points: Point[], corners: number[]): number[][] {
  const threes = (c: ArrayLike<number>) => Array.from({ length: c.length / 3 }, (_, i) => [c[3 * i], c[3 * i + 1], c[3 * i + 2]]);
  let covers = 0, sum = 0, tall = 0;
  for (const [a, b, c] of threes(corners)) {
    const [p, q, r] = [points[a], points[b], points[c]], up = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
    tall = Math.max(tall, p[1], q[1], r[1]);
    if (up >= 0) continue; // wound to point in: a roof's is down
    covers -= up / 2;
    sum -= up / 6 * (p[1] + q[1] + r[1]);
  }
  const eave = sum / (covers || 1), box = rectangle([...new Set(corners)].map((i) => [points[i][0], points[i][2]]));
  if (tall < 45 && eave > 2 && Math.max(box.width, box.length) < 80 && covers > 0.75 * box.width * box.length) {
    const first = points.length, sin = Math.sin(box.heading), cos = Math.cos(box.heading);
    for (const y of [-FOOT, eave]) for (const [p, q] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      points.push([box.x + p * box.width * cos + q * box.length * sin, y, box.z - p * box.width * sin + q * box.length * cos]);
    }
    return [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]].flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]).map((t) => t.map((i) => i + first));
  }
  const [few] = MeshoptSimplifier.simplify(new Uint32Array(corners), new Float32Array(points.flat()), 3, 0, FAR_ERROR, ['ErrorAbsolute']);
  return threes(few);
}

const lows = new WeakMap<Solid, number>();
function lowest(solid: Solid): number {
  let low = lows.get(solid);
  if (low === undefined) lows.set(solid, low = solid.points.reduce((m, p) => Math.min(m, p[1]), Infinity));
  return low;
}

/** The way windows are counted along a wall that faces n: the game works out the same. */
export const alongWall = (n: Point): Point => { const s = Math.hypot(n[0], n[2]) || 1; return [n[2] / s, 0, -n[0] / s]; };
export const isWall = (n: Point) => Math.abs(n[1]) < 0.35;
/** Walls that turn by less than this from one to the next are one round wall. */
const ROUND = Math.cos(28 * Math.PI / 180);

/** Gives every wall its length and where it starts on it: a round one's faces, one after another. */
function unroll(points: Point[], faces: { n: Point; corners: number[]; start: number; length: number }[]) {
  const walls = faces.filter((f) => isWall(f.n)).map((face) => {
    const t = alongWall(face.n);
    let from = Infinity, to = -Infinity, low = Infinity, high = -Infinity, a = points[0], b = a;
    for (const c of face.corners) {
      const p = points[c], s = dot(t, p);
      if (s < from) { from = s; a = p; }
      if (s > to) { to = s; b = p; }
      low = Math.min(low, p[1]);
      high = Math.max(high, p[1]);
    }
    return { face, a, b, size: to - from, low, high, next: undefined as number | undefined, joined: false };
  });
  const spot = (p: Point) => `${Math.round(p[0] / 0.1)},${Math.round(p[2] / 0.1)}`;
  const starts = new Map<string, number[]>();
  walls.forEach((w, i) => { const k = spot(w.a), at = starts.get(k); if (at) at.push(i); else starts.set(k, [i]); });
  walls.forEach((w, i) => {
    let best = 0.5;
    for (const j of starts.get(spot(w.b)) ?? []) {
      const v = walls[j], shared = Math.min(w.high, v.high) - Math.max(w.low, v.low);
      if (j !== i && !v.joined && shared > best && dot(w.face.n, v.face.n) > ROUND) { best = shared; w.next = j; }
    }
    if (w.next !== undefined) walls[w.next].joined = true;
  });
  const done = new Set<number>();
  const run = (first: number) => {
    const chain: number[] = [];
    let length = 0;
    for (let i: number | undefined = first; i !== undefined && !done.has(i); i = walls[i].next) {
      done.add(i);
      chain.push(i);
      walls[i].face.start = length;
      length += walls[i].size;
    }
    for (const i of chain) walls[i].face.length = length;
  };
  walls.forEach((w, i) => { if (!w.joined) run(i); });
  walls.forEach((_, i) => { if (!done.has(i)) run(i); }); // all the way round
}
