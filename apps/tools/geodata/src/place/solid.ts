// A building's model as the game draws it: its triangles gathered into flat faces, each knowing
// where on its wall it is (so that windows run on round a corner tower), the small parts told
// from the large, what nobody sees left out, and a simpler shape for far away. For cities' own
// models (bostonModels.ts).
import { MeshoptSimplifier } from 'meshoptimizer';
import { rectangle } from './footprints.ts';
import { triangulate } from './triangulate.ts';
import { roofSolid, type Detail } from './scannedRoofs.ts';
import type { CityFace } from './simCore.ts';

type Point = readonly [number, number, number];
/** Metres: x east, y up from the ground, z north. Triangles wound as the game's (their cross product points in). */
export interface Solid { points: Point[]; triangles: [number, number, number][] }

/** Corners this near are one, m. */
const WELD = 0.02;
/** Walls go on down into the ground by this, m, as it slopes. */
export const FOOT = 1.2;
/** Parts whose box is smaller than this, m³, are detail, which shows from near only (never on Low)... */
const SMALL = 150;
/** ...unless they have this much level surface, m²: they are solid, so they must show. A bridge's piers do; a roof's boxes are too many to draw for the few that fly among them. */
const SURFACE = { bridge: 2, building: 25 };
/** How far from the building's own the shape for far away may be, m. */
const FAR_ERROR = 2;
/** How closely its roofs are followed there: level all, and only what is large. */
const FAR: Detail = { fit: 1.5, least: 60, same: 3, level: Infinity, edge: 2 };
/** Its roofs' heights are looked at this far apart, m, or in so many steps along its longest side. */
const FAR_CELL = 1, FAR_CELLS = 400;
/** A spire, or anything else that is lost there and rises over the rest by more than this, m, is worth more triangles. */
const SPIRE = 8;
/** Faces nearer to upright than this are walls. */
const LEVEL = 0.05;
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

/** whole: none of it is a small part that shows from near only: a temple's columns; slight: or only its pieces no longer than this, m; raised: a bridge, whose corners' heights are what they are and whose underside shows; error: how far the shape for far away may be from its own, m; fine: as much for the one near by, for a model with more in it than shows; foot: how far down its walls go; far: its shape for far away, made by hand. */
export function facesOf(solid: Solid, { raised = false, whole = false, slight = 0, error = FAR_ERROR, fine = 0, foot = FOOT, far }: { raised?: boolean; whole?: boolean; slight?: number; error?: number; fine?: number; foot?: number; far?: Solid } = {}): { points: Point[]; faces: CityFace[]; large: number; own: number } {
  // A city's own model starts anywhere near the ground; one of the library starts on it, and a pool in it may lie just over it.
  const stands = whole ? 0.05 : 1;
  // Corners welded; what is below the ground pulled up to just under it, which flattens what is all there.
  const points: Point[] = [], ids = new Map<string, number>();
  const id = solid.points.map(([x, y, z]) => {
    const p: Point = [x, raised ? y : Math.max(-foot, y < stands && y <= lowest(solid) + 0.5 ? -foot : y), z];
    const key = p.map((v) => Math.round(v / WELD)).join();
    let n = ids.get(key);
    if (n === undefined) { ids.set(key, n = points.length); points.push(p); }
    return n;
  });
  const all = solid.triangles.map((t) => t.map((i) => id[i]));
  const { faces, large } = gather(points, fine ? fewer(points, all.flat(), fine) : all, raised, whole, slight);
  const from = points.length;
  if (far) points.push(...far.points);
  const simple = gather(points, far ? far.triangles.map((t) => t.map((i) => i + from)) : simpler(points, faces.slice(0, large).flatMap((f) => Array.from(f.corners)), raised, error, foot), raised, whole);
  // Made by hand to show nothing far away. With large faces alone it would be drawn there as it is (core CityBuilding.faces): a triangle of no size stands for it.
  if (far && !simple.faces.length && large && large === faces.length) simple.faces.push({ corners: [faces[0].corners[0], faces[0].corners[0], faces[0].corners[0]], start: 0, length: 0 });
  // Only the corners that are still used.
  const used = new Map<number, number>(), kept: Point[] = [], out = [...faces, ...simple.faces].map((f) => ({
    ...f, corners: Array.from(f.corners, (i) => { let n = used.get(i); if (n === undefined) { used.set(i, n = kept.length); kept.push(points[i]); } return n; }),
  }));
  return { points: kept, faces: out, large, own: faces.length };
}

interface Triangle { c: number[]; n: Point; d: number }
function gather(points: Point[], list: number[][], raised: boolean, whole: boolean, slight = 0): { faces: CityFace[]; large: number } {
  let triangles: Triangle[] = [];
  const seen = new Set<string>();
  for (const c of list) {
    const [a, b, d] = c;
    if (a === b || b === d || a === d) continue;
    const u = sub(points[b], points[a]), v = sub(points[d], points[a]);
    const n = [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]] as const, size = Math.hypot(...n);
    if (size < 1e-3) continue;
    const normal: Point = [n[0] / size, n[1] / size, n[2] / size];
    if (!raised && normal[1] < -0.7 && Math.max(points[a][1], points[b][1], points[d][1]) < 2) continue; // its underside
    // A bridge's sheet keeps both its sides: seen from below, and flown under.
    const key = [...c].sort((p, q) => p - q).join() + (raised && normal[1] < -LEVEL ? 'v' : '');
    if (seen.has(key)) continue;
    seen.add(key);
    triangles.push({ c, n: normal, d: dot(normal, points[a]) });
  }

  triangles = single(points, triangles);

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
  const surface = new Map<number, number>();
  for (const { c, n } of triangles) {
    const [a, b, d] = c.map((i) => points[i]), part = parts.of(c[0]);
    if (Math.abs(n[1]) > 0.35) surface.set(part, (surface.get(part) ?? 0) + Math.abs((b[0] - a[0]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[0] - a[0])) / 2);
  }
  const isLarge = (corner: number) => {
    const part = parts.of(corner), b = boxes.get(part)!;
    if (whole) return Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) > slight;
    return (surface.get(part) ?? 0) >= (raised ? SURFACE.bridge : SURFACE.building) || (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]) >= SMALL;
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

/** Without the triangles that lie in the plane of larger ones that hide them: two walls in one place flicker through each other. */
function single(points: Point[], triangles: Triangle[]): Triangle[] {
  const planes = new Map<string, { t: Triangle; size: number; i: number }[]>(), gone = new Set<number>();
  triangles.forEach((t, i) => {
    const [a, b, c] = t.c.map((k) => points[k]), u = sub(b, a), v = sub(c, a), size = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    const key = `${t.n.map((k) => Math.round(k * 20)).join()};${Math.round(t.d)}`, at = planes.get(key);
    if (at) at.push({ t, size, i }); else planes.set(key, [{ t, size, i }]);
  });
  for (const list of planes.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => b.size - a.size);
    const kept: Triangle[] = [];
    for (const { t, i } of list) {
      const p = t.c.map((k) => points[k]), beside = kept.filter((k) => dot(k.n, t.n) > 0.9995 && Math.abs(k.d - t.d) < 0.03);
      const hidden = beside.length > 0 && SPOTS.every(([a, b, c]) => {
        const at: Point = [0, 1, 2].map((k) => a * p[0][k] + b * p[1][k] + c * p[2][k]) as unknown as Point;
        return beside.some((k) => holds(k, points, at));
      });
      if (hidden) gone.add(i); else kept.push(t);
    }
  }
  return gone.size ? triangles.filter((_, i) => !gone.has(i)) : triangles;
}
/** Places in a triangle, as shares of its corners. */
const SPOTS = [[1 / 3, 1 / 3, 1 / 3], [0.94, 0.03, 0.03], [0.03, 0.94, 0.03], [0.03, 0.03, 0.94], [0.48, 0.48, 0.04], [0.04, 0.48, 0.48], [0.48, 0.04, 0.48]];
/** Whether a point of its plane is in a triangle. */
function holds(t: Triangle, points: Point[], at: Point): boolean {
  // Along the two axes that its plane faces least.
  const flat = t.n.map(Math.abs), out = flat.indexOf(Math.max(...flat)), [i, j] = [0, 1, 2].filter((k) => k !== out), c = t.c.map((k) => points[k]);
  const side = (p: Point, q: Point) => (q[i] - p[i]) * (at[j] - p[j]) - (q[j] - p[j]) * (at[i] - p[i]);
  const s = [side(c[0], c[1]), side(c[1], c[2]), side(c[2], c[0])];
  return s.every((v) => v >= -1e-3) || s.every((v) => v <= 1e-3);
}

/** What stands for these triangles far away: a box if they are about that, else its largest roofs with walls between, or fewer of them. Adds new corners to the points. */
function simpler(points: Point[], corners: number[], raised: boolean, error: number, foot: number): number[][] {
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
  if (!raised && tall < 45 && eave > 2 && Math.max(box.width, box.length) < 80 && covers > 0.75 * box.width * box.length) {
    const first = points.length, sin = Math.sin(box.heading), cos = Math.cos(box.heading);
    for (const y of [-foot, eave]) for (const [p, q] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      points.push([box.x + p * box.width * cos + q * box.length * sin, y, box.z - p * box.width * sin + q * box.length * cos]);
    }
    return [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]].flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]).map((t) => t.map((i) => i + first));
  }
  const few = fewer(points, corners, error);
  if (raised || !corners.length) return few;
  const level = levelled(points, threes(corners), foot);
  const top = (list: Point[]) => list.reduce((y, p) => Math.max(y, p[1]), -Infinity);
  if (!level.triangles.length || level.triangles.length >= few.length || top(corners.map((i) => points[i])) - top(level.points) > SPIRE) return few;
  // Its corners are shared, so that walls and roofs hold together.
  const ids = new Map<string, number>(), id = level.points.map((p) => {
    const key = p.map((v) => Math.round(v / WELD)).join();
    let n = ids.get(key);
    if (n === undefined) { ids.set(key, n = points.length); points.push(p); }
    return n;
  });
  return level.triangles.map((t) => t.map((i) => id[i]));
}
/** Made again from its roofs' heights, as a scan's buildings are, with level roofs and only the large ones. */
function levelled(points: Point[], triangles: number[][], foot: number): Solid {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const t of triangles) for (const i of t) { const [x, , z] = points[i]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  // On a slope a low wing's roof may lie under the ground at the middle: all is made that much higher, and put down again.
  const cell = Math.max(FAR_CELL, Math.max(x1 - x0, z1 - z0) / FAR_CELLS), edge = 4, lift = Math.max(0, foot - FOOT);
  x0 -= edge * cell;
  z0 -= edge * cell;
  const width = Math.ceil((x1 - x0) / cell) + edge, height = Math.ceil((z1 - z0) / cell) + edge;
  const made = roofSolid({ width, height, cell, roof: heights(triangles.map((t) => t.map((i) => points[i])), x0, z0, width, height, cell).map((y) => y + lift), detail: FAR }, triangulate);
  return { triangles: made.triangles, points: made.points.map(([x, y, z]): Point => [x + x0, y < 0 ? -foot : y - lift, z + z0]) };
}
/** The highest of these triangles over each cell's middle; NaN: none. What is past the grid's edge is left out. */
export function heights(triangles: readonly (readonly Point[])[], x0: number, z0: number, width: number, height: number, cell: number): Float32Array {
  const top = new Float32Array(width * height).fill(NaN);
  for (const [a, b, c] of triangles) {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-6) continue; // a wall
    const from = (k: 0 | 2, o: number) => Math.max(0, Math.floor((Math.min(a[k], b[k], c[k]) - o) / cell)), to = (k: 0 | 2, o: number, most: number) => Math.min(most - 1, Math.floor((Math.max(a[k], b[k], c[k]) - o) / cell));
    for (let j = from(2, z0); j <= to(2, z0, height); j++) for (let i = from(0, x0); i <= to(0, x0, width); i++) {
      const x = x0 + (i + 0.5) * cell - c[0], z = z0 + (j + 0.5) * cell - c[2];
      const u = ((b[2] - c[2]) * x + (c[0] - b[0]) * z) / det, v = ((c[2] - a[2]) * x + (a[0] - c[0]) * z) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = u * a[1] + v * b[1] + (1 - u - v) * c[1], o = j * width + i;
      if (!(top[o] >= y)) top[o] = y;
    }
  }
  return top;
}
/** Fewer triangles for these, whose surface is nowhere further off than error, m. */
function fewer(points: Point[], corners: number[], error: number): number[][] {
  const [few] = MeshoptSimplifier.simplify(new Uint32Array(corners), new Float32Array(points.flat()), 3, 0, error, ['ErrorAbsolute']);
  return Array.from({ length: few.length / 3 }, (_, i) => [few[3 * i], few[3 * i + 1], few[3 * i + 2]]);
}

const lows = new WeakMap<Solid, number>();
export function lowest(solid: Solid): number {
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
