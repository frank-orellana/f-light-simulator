// What of a model is drawn for nothing: triangles wholly inside a solid part of it, as the end of a post
// in its foot, and corners that are there twice. Without them the picture is the same to the pixel.
import { cross, dot, normalize, sub, type Vec3 } from '../math.ts';
import type { PartMesh } from './mesh.ts';
import type { Model } from './model.ts';

/** Two places nearer than this are one, m. */
const SAME = 1e-5;
/** Two surfaces nearer than this are in one place, and which is in front is for covered.ts to say, m. */
const LEVEL = 3e-4;
/** A rounder body than this costs more to try than it hides, triangles. */
const MOST = 600;

/** A closed, convex, opaque piece of a mesh: nothing inside it is seen. */
interface Body { mesh: PartMesh; planes: { n: Vec3; d: number }[]; min: Vec3; max: Vec3 }

function bodiesOf(mesh: PartMesh, materials: Model['materials']): Body[] {
  const { opacity = 1, texture } = materials[mesh.material];
  if (mesh.seen === 'never' || opacity < 1 || texture?.cutout) return [];
  const ids = new Map<string, number>(), points: Vec3[] = [], of: number[] = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const p: Vec3 = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]], key = `${Math.round(p[0] / SAME)},${Math.round(p[1] / SAME)},${Math.round(p[2] / SAME)}`;
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, id = points.length); points.push(p); }
    of.push(id);
  }
  // Its pieces: triangles that share corners.
  const up = points.map((_, i) => i);
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const triangles: [number, number, number][] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = of[mesh.indices[i]], b = of[mesh.indices[i + 1]], c = of[mesh.indices[i + 2]];
    if (a === b || b === c || c === a) continue;
    triangles.push([a, b, c]);
    up[root(b)] = root(a);
    up[root(c)] = root(a);
  }
  const pieces = new Map<number, [number, number, number][]>();
  for (const t of triangles) { const r = root(t[0]), piece = pieces.get(r); if (piece) piece.push(t); else pieces.set(r, [t]); }
  return [...pieces.values()].flatMap((piece): Body[] => {
    if (piece.length < 4 || piece.length > MOST) return [];
    const edges = new Set<number>(), edge = (a: number, b: number) => a * points.length + b;
    for (const [a, b, c] of piece) edges.add(edge(a, b)).add(edge(b, c)).add(edge(c, a));
    if (piece.some(([a, b, c]) => !edges.has(edge(b, a)) || !edges.has(edge(c, b)) || !edges.has(edge(a, c)))) return []; // open
    const corners = [...new Set(piece.flat())].map((i) => points[i]), planes: Body['planes'] = [];
    for (const [a, b, c] of piece) {
      const across = cross(sub(points[b], points[a]), sub(points[c], points[a]));
      if (Math.hypot(...across) < 1e-10) continue;
      const n = normalize(across), d = dot(n, points[a]);
      if (planes.some((q) => dot(q.n, n) > 1 - 1e-9 && Math.abs(q.d - d) < 1e-6)) continue;
      if (corners.some((p) => dot(n, p) > d + SAME)) return []; // hollow somewhere
      planes.push({ n, d });
    }
    const ends = (pick: (...v: number[]) => number) => [0, 1, 2].map((k) => corners.reduce((e, p) => pick(e, p[k]), corners[0][k])) as Vec3;
    return [{ mesh, planes, min: ends(Math.min), max: ends(Math.max) }];
  });
}

/** Whether all of a triangle, its corners within a body's box, is inside the body or against its surface facing in. */
function isIn({ planes }: Body, a: Vec3, b: Vec3, c: Vec3): boolean {
  for (const { n, d } of planes) {
    const p = dot(n, a) - d, q = dot(n, b) - d, r = dot(n, c) - d;
    if (p > SAME || q > SAME || r > SAME) return false;
    if (p >= -LEVEL && q >= -LEVEL && r >= -LEVEL && dot(n, cross(sub(b, a), sub(c, a))) > 0) return false; // in the body's own surface, facing out: seen
  }
  return true;
}

/**
 * The meshes without the triangles inside a solid part: `whole` are the parts before anything was cut out of them
 * (covered.ts). Not for what is looked at from within, as an aircraft from its seat.
 */
export function withoutBuried(meshes: readonly PartMesh[], whole: readonly PartMesh[], materials: Model['materials']): PartMesh[] {
  const bodies = whole.flatMap((m) => bodiesOf(m, materials));
  // Along the model's longest side, so few of them are tried for each triangle.
  const long = [0, 1, 2].map((k) => bodies.reduce((e, b) => Math.max(e, b.max[k]), -Infinity) - bodies.reduce((e, b) => Math.min(e, b.min[k]), Infinity));
  const x = long.indexOf(Math.max(...long)), y = (x + 1) % 3, z = (x + 2) % 3;
  bodies.sort((a, b) => a.min[x] - b.min[x]);
  return meshes.map((m) => {
    const over = bodies.filter(({ mesh: o }) => (!o.seen || o.seen === m.seen) && o.moving?.name === m.moving?.name && o.piece === m.piece);
    const indices: number[] = [], at = m.positions;
    for (let i = 0; i < m.indices.length; i += 3) {
      const a = m.indices[i], b = m.indices[i + 1], c = m.indices[i + 2], i0 = a * 3, i1 = b * 3, i2 = c * 3;
      const x0 = Math.min(at[i0 + x], at[i1 + x], at[i2 + x]) + SAME, x1 = Math.max(at[i0 + x], at[i1 + x], at[i2 + x]) - SAME;
      const y0 = Math.min(at[i0 + y], at[i1 + y], at[i2 + y]) + SAME, y1 = Math.max(at[i0 + y], at[i1 + y], at[i2 + y]) - SAME;
      const z0 = Math.min(at[i0 + z], at[i1 + z], at[i2 + z]) + SAME, z1 = Math.max(at[i0 + z], at[i1 + z], at[i2 + z]) - SAME;
      let p: [Vec3, Vec3, Vec3] | undefined, buried = false;
      for (const body of over) {
        const { min, max } = body;
        if (min[x] > x0) break; // sorted
        if (max[x] < x1 || min[y] > y0 || max[y] < y1 || min[z] > z0 || max[z] < z1) continue;
        p ??= [[at[i0], at[i0 + 1], at[i0 + 2]], [at[i1], at[i1 + 1], at[i1 + 2]], [at[i2], at[i2 + 1], at[i2 + 2]]];
        if (isIn(body, ...p)) { buried = true; break; }
      }
      if (!buried) indices.push(a, b, c);
    }
    return indices.length < m.indices.length ? { ...m, indices } : m;
  }).filter((m) => m.indices.length);
}

/** A shape in one colour with each corner once, and none that no triangle has. */
export function welded({ positions, normals, indices }: Pick<PartMesh, 'positions' | 'normals' | 'indices'>) {
  const out = { positions: [] as number[], normals: [] as number[], indices: [] as number[] };
  const at = new Map<string, number>(), known = new Map<number, number>();
  for (const v of indices) {
    let to = known.get(v);
    if (to === undefined) {
      const i = v * 3, f = Math.fround, x = positions[i], y = positions[i + 1], z = positions[i + 2], nx = normals[i], ny = normals[i + 1], nz = normals[i + 2];
      const key = `${f(x)},${f(y)},${f(z)},${f(nx)},${f(ny)},${f(nz)}`;
      to = at.get(key);
      if (to === undefined) { at.set(key, to = at.size); out.positions.push(x, y, z); out.normals.push(nx, ny, nz); }
      known.set(v, to);
    }
    out.indices.push(to);
  }
  return out;
}
