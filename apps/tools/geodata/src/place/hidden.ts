// Which faces of a building nobody ever sees, for models of the library (libraryModel.ts): those are drawn for nothing.
import type { Solid } from './solid.ts';

type Point = Solid['points'][number];
/** A plate no thicker than this, m, a pane or a flag, is its two sides: its edges show to nobody. */
const PLATE = 0.11;
/** Looked at this far off a face, m. */
const OFF = 0.012;
/** Faces nearer to upright than this are walls (core citySolids.ts). */
const LEVEL = 0.05;
/** How far apart the places are that a face is looked at from, m, and at most how many along its side. */
const APART = 0.4, MOST = 48;
/** Side of the cells that faces are looked up in, m. */
const CELL = 1;

interface Face { of: string; index: number; p: Point[]; /** The way out. */ n: Point; gone?: boolean }

/**
 * Without the faces that nobody sees: inside another of its solids or against one, as what a block
 * stands on. What is solid stays so: core citySolids.ts asks each material alone whether
 * the first of its faces over a point is a top, so a level face goes only where that answer stays right under it.
 */
export function withoutHidden(solids: ReadonlyMap<string, Solid>): Map<string, Solid> {
  const faces = [...solids].flatMap(([of, s]) => s.triangles.flatMap((t, index): Face[] => {
    const p = t.map((i) => s.points[i]), [a, b, c] = p, u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
    const n: Point = [u[2] * w[1] - u[1] * w[2], u[0] * w[2] - u[2] * w[0], u[1] * w[0] - u[0] * w[1]], size = Math.hypot(...n);
    return size < 1e-7 ? [] : [{ of, index, p, n: [n[0] / size, n[1] / size, n[2] / size] }];
  }));
  edges(solids, faces);
  const { over, deep } = columns(faces);
  const seen = ({ n }: Face, p: Point) => {
    return deep(p[0] + OFF * n[0], p[1] + OFF * n[1], p[2] + OFF * n[2]) <= 0;
  };
  const hidden = faces.filter((f) => !f.gone && everySpot(f.p, (at) => !seen(f, at)));
  const level = hidden.filter((f) => Math.abs(f.n[1]) > LEVEL), middle = (f: Face) => f.p.reduce((s, q) => s + q[1], 0);
  for (const f of hidden) if (Math.abs(f.n[1]) <= LEVEL) f.gone = true;
  const full = (column: readonly Hit[], y: number) => inside(column, y - 1e-4) > 0;
  // Undersides from the lowest up, then tops from the highest down: a block goes as one with what it stands on.
  for (const f of level.filter((g) => g.n[1] < 0).sort((a, b) => middle(a) - middle(b))) {
    f.gone = everySpot(f.p, ([x, y, z]) => {
      const all = over(x, z), next = all.findLast((h) => h.y < y - 1e-4 && h.face.of === f.of && !h.face.gone && h.face !== f)?.y ?? -Infinity;
      return full(all, y) && all.every((h) => h.y >= y - 1e-4 || h.y <= next + 1e-4 || h.y < OFF || full(all, h.y));
    });
  }
  for (const f of level.filter((g) => g.n[1] > 0).sort((a, b) => middle(b) - middle(a))) {
    f.gone = everySpot(f.p, ([x, y, z]) => (over(x, z).find((h) => h.y > y - 1e-4 && h.face.of === f.of && !h.face.gone && h.face !== f)?.face.n[1] ?? -1) > 0);
  }
  const gone = new Map([...solids.keys()].map((of) => [of, new Set(faces.filter((f) => f.gone && f.of === of).map((f) => f.index))]));
  return new Map([...solids].map(([of, { points, triangles }]) => [of, { points, triangles: triangles.filter((_, i) => !gone.get(of)!.has(i)) }]));
}

/** Marks the edges of thin plates as gone. */
function edges(solids: ReadonlyMap<string, Solid>, faces: readonly Face[]) {
  for (const of of solids.keys()) {
    const up = new Map<string, string>(), key = (p: Point) => p.map((v) => Math.round(v * 1e3)).join(), own = faces.filter((f) => f.of === of);
    const root = (k: string): string => { let at = k; while ((up.get(at) ?? at) !== at) at = up.get(at)!; up.set(k, at); return at; };
    for (const { p } of own) for (const q of p.slice(1)) up.set(root(key(q)), root(key(p[0])));
    const bodies = new Map<string, Face[]>();
    for (const f of own) { const k = root(key(f.p[0])), list = bodies.get(k); if (list) list.push(f); else bodies.set(k, [f]); }
    for (const body of bodies.values()) {
      if (body.length !== 12) continue; // no box
      const across = (n: Point) => { const d = body.flatMap((f) => f.p.map((q) => q[0] * n[0] + q[1] * n[1] + q[2] * n[2])); return Math.max(...d) - Math.min(...d); };
      const thin = body.find((f) => across(f.n) < PLATE)?.n;
      if (thin) for (const f of body) if (Math.abs(f.n[0] * thin[0] + f.n[1] * thin[1] + f.n[2] * thin[2]) < 0.9) f.gone = true;
    }
  }
}

/** Whether something holds at the places all over a triangle, up to its corners; the rest are not asked once it does not. */
function everySpot([a, b, c]: readonly Point[], holds: (at: Point) => boolean): boolean {
  const long = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))), n = Math.min(MOST, Math.max(3, Math.ceil(long / APART)));
  for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
    const s = 0.01 + 0.97 * i / n, t = 0.01 + 0.97 * j / n;
    const on = (k: 0 | 1 | 2) => a[k] + s * (b[k] - a[k]) + t * (c[k] - a[k]);
    if (!holds([on(0), on(1), on(2)])) return false;
  }
  return true;
}

interface Hit { y: number; face: Face }
/** How many solids a height of a column is in: the tops over it less the undersides. */
const inside = (column: readonly Hit[], y: number) => column.reduce((sum, h) => sum + (h.y > y ? Math.sign(h.face.n[1]) : 0), 0);

/** over: the faces over and under a place, from the lowest up. deep: how many solids a point is in, as `inside` counts. */
function columns(faces: readonly Face[]): { over: (x: number, z: number) => Hit[]; deep: (x: number, y: number, z: number) => number } {
  const cells = new Map<number, Map<number, Face[]>>(), at = (v: number) => Math.floor(v / CELL);
  for (const f of faces) {
    if (Math.abs(f.n[1]) < 1e-6) continue;
    const xs = f.p.map((q) => q[0]), zs = f.p.map((q) => q[2]);
    for (let i = at(Math.min(...xs)); i <= at(Math.max(...xs)); i++) {
      let row = cells.get(i);
      if (!row) cells.set(i, row = new Map());
      for (let j = at(Math.min(...zs)); j <= at(Math.max(...zs)); j++) {
        const list = row.get(j);
        if (list) list.push(f); else row.set(j, [f]);
      }
    }
  }
  const each = (x0: number, z0: number, take: (y: number, face: Face) => void) => {
    // Off the lines that models are drawn along: a place on two faces' common edge would be in both, or in neither.
    const x = x0 + 1.37e-5, z = z0 + 2.11e-5;
    for (const face of cells.get(at(x))?.get(at(z)) ?? []) {
      const [a, b, c] = face.p, det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) take(u * a[1] + v * b[1] + (1 - u - v) * c[1], face);
    }
  };
  return {
    over(x, z) {
      const out: Hit[] = [];
      each(x, z, (y, face) => out.push({ y, face }));
      return out.sort((p, q) => p.y - q.y);
    },
    deep(x, y, z) {
      let sum = 0;
      each(x, z, (h, face) => { if (h > y) sum += Math.sign(face.n[1]); });
      return sum;
    },
  };
}
