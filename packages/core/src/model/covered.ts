// One surface where two would be: a stripe, a badge or a sign laid on a body leaves the body's own
// surface under it, a centimetre or nothing behind. Nobody sees that, and the graphics card, unable
// to tell which is in front, flickers between the two, the more the farther the camera. So what one
// part covers of another is cut away, and only the outer surface is drawn.
import { cross, dot, normalize, sub, type Vec3 } from '../math.ts';
import type { PartMesh } from './mesh.ts';
import type { Model, ModelMaterial } from './model.ts';

/** Two surfaces that would flicker. */
export interface Flicker {
  /** The parts, 'group/part', and how far apart they are, m; where, in the model's axes. */
  over: string; under: string; gap: number; at: Vec3;
}

type Vec2 = [number, number];
interface Face { mesh: number; index: number; p: Vec3[]; n: Vec3; min: Vec3; max: Vec3; size: number }

/** Nearer than this is the same place, m: which part is on top is then for their size to say. */
const SAME = 3e-4;
const LARGEST = 0.03;
/**
 * How far apart two surfaces need to be, m, the smaller one's part this large, m. It is looked at from
 * up to some 40 times its size, where a depth of 24 bits that starts 0.15 m away has steps of
 * (40 size)² / (0.15 × 2²⁴): two of those.
 */
export const gapFor = (size: number) => Math.min(LARGEST, Math.max(SAME, 0.0013 * size * size));
/** Faces turned more than this apart (the cosine) cross in a line, and do not flicker over an area. */
const PARALLEL = 0.996;

const area = (polygon: readonly Vec2[]) => polygon.reduce((sum, [x, y], i) => { const [x2, y2] = polygon[(i + 1) % polygon.length]; return sum + (x * y2 - x2 * y) / 2; }, 0);
/** Its longest side. */
const longest = (polygon: readonly Vec2[]) => Math.max(...polygon.map(([x, y], i) => { const [x2, y2] = polygon[(i + 1) % polygon.length]; return Math.hypot(x2 - x, y2 - y); }));
/** Half the height of the thinnest triangle that a cut leaves, m. */
const THIN = 5e-6;

/** What of a convex polygon lies left of the line from a to b, or right of it. */
function half(polygon: readonly Vec2[], a: Vec2, b: Vec2, left: boolean): Vec2[] {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) * (left ? 1 : -1);
  const side = polygon.map(([x, y]) => { const d = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / l; return Math.abs(d) < 1e-7 ? 0 : d; });
  const out: Vec2[] = [];
  polygon.forEach((p, i) => {
    const j = (i + 1) % polygon.length, q = polygon[j], s = side[i], t = side[j];
    if (s >= 0) out.push(p);
    if (s * t < 0) { const k = s / (s - t); out.push([p[0] + k * (q[0] - p[0]), p[1] + k * (q[1] - p[1])]); }
  });
  return out;
}
const common = (polygon: Vec2[], cutter: readonly Vec2[]) => cutter.reduce((left, a, i) => (left.length < 3 ? [] : half(left, a, cutter[(i + 1) % cutter.length], true)), polygon);
const reversed = <T>(list: readonly T[]) => [...list].reverse();

/** Points round their hull, anticlockwise. */
function hull(points: readonly Vec2[]): number[] {
  const order = points.map((_, i) => i).sort((i, j) => points[i][0] - points[j][0] || points[i][1] - points[j][1]);
  const chain = (list: number[]) => {
    const out: number[] = [];
    for (const i of list) {
      while (out.length > 1 && area([points[out[out.length - 2]], points[out[out.length - 1]], points[i]]) <= 1e-12) out.pop();
      out.push(i);
    }
    return out.slice(0, -1);
  };
  return [...chain(order), ...chain(reversed(order))];
}

/** Flat axes across a normal, and a point in them. */
function axesAcross(n: Vec3, from: Vec3) {
  const u = normalize(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), v = cross(n, u);
  return (p: Vec3): Vec2 => { const d = sub(p, from); return [dot(d, u), dot(d, v)]; };
}

/** The middle of a stretch of a face's plane, back from the flat axes. */
function back(face: Face, flat: readonly Vec2[]): Vec3 {
  const onto = axesAcross(face.n, face.p[0]), [x, y] = [0, 1].map((k) => flat.reduce((sum, q) => sum + q[k], 0) / flat.length);
  return [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e, k) => {
    const [u, v] = onto([0, 1, 2].map((i) => face.p[0][i] + e[i]) as Vec3);
    return face.p[0][k] + x * u + y * v;
  }) as Vec3;
}

function facesOf(meshes: readonly PartMesh[]): Face[] {
  const faces: Face[] = [];
  meshes.forEach((m, mesh) => {
    if (m.seen === 'never') return;
    const corner = (i: number) => m.positions.slice(i * 3, i * 3 + 3) as Vec3;
    for (let index = 0; index < m.indices.length; index += 3) {
      const p = [0, 1, 2].map((k) => corner(m.indices[index + k])), across = cross(sub(p[1], p[0]), sub(p[2], p[0]));
      if (Math.hypot(...across) < 1e-10) continue;
      const n = normalize(across);
      const box = (pick: (...v: number[]) => number) => [0, 1, 2].map((k) => pick(p[0][k], p[1][k], p[2][k])) as Vec3;
      const min = box(Math.min), max = box(Math.max);
      faces.push({ mesh, index, p, n, min, max, size: Math.hypot(...sub(max, min)) });
    }
  });
  return faces.sort((a, b) => a.min[0] - b.min[0]);
}

/** Two triangles' common edge is in both, whatever the last digits say. */
const ON_EDGE = 1e-9;

/** Whether a place just off a mesh's surface is inside it: the first of its faces met along dir is met from behind. */
function inside(at: Vec3, dir: Vec3, faces: readonly Face[]): boolean {
  let nearest = Infinity, behind = false;
  for (const { p: [a, b, c], n } of faces) {
    const down = dot(n, dir), t = dot(n, sub(a, at)) / down;
    if (Math.abs(down) < 1e-6 || t <= 0 || t >= nearest) continue;
    const q: Vec3 = [at[0] + t * dir[0], at[1] + t * dir[1], at[2] + t * dir[2]];
    if (dot(cross(sub(b, a), sub(q, a)), n) < -ON_EDGE || dot(cross(sub(c, b), sub(q, b)), n) < -ON_EDGE || dot(cross(sub(a, c), sub(q, c)), n) < -ON_EDGE) continue;
    nearest = t;
    behind = down > 0;
  }
  return behind;
}

/** Whether nobody would see one flicker through the other: two blacks, a tyre against its arch. */
function alike(a: ModelMaterial, b: ModelMaterial): boolean {
  if (a === b) return true;
  const channel = (m: ModelMaterial, k: number) => parseInt(m.colour.slice(1 + 2 * k, 3 + 2 * k), 16);
  return !a.texture && !b.texture && (a.glow ?? 0) === (b.glow ?? 0) && [0, 1, 2].every((k) => Math.abs(channel(a, k) - channel(b, k)) < 10);
}

/** Calls found (own: each mesh's faces; part: how much they share of the smaller one's part's size, squared; from: how high over it the over one is on top) for each stretch of a face that lies close under another part's, facing the same way. */
function closePairs(meshes: readonly PartMesh[], materials: Model['materials'], found: (under: Face, over: Face, gap: number, at: Vec3, own: readonly Face[][], part: number, from: number) => void) {
  const faces = facesOf(meshes);
  const looks = meshes.map((m) => materials[m.material]);
  const own = meshes.map((): Face[] => []), area3 = meshes.map(() => 0);
  for (const f of faces) {
    own[f.mesh].push(f);
    area3[f.mesh] += Math.hypot(...cross(sub(f.p[1], f.p[0]), sub(f.p[2], f.p[0])));
  }
  const boxes = own.map((list) => {
    const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const f of list) for (const k of [0, 1, 2]) { min[k] = Math.min(min[k], f.min[k]); max[k] = Math.max(max[k], f.max[k]); }
    return { min, max, size: Math.hypot(...sub(max, min)) };
  });
  const meets = (a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 }, d: number) => a.min[0] - d <= b.max[0] && a.max[0] + d >= b.min[0]
    && a.min[1] - d <= b.max[1] && a.max[1] + d >= b.min[1] && a.min[2] - d <= b.max[2] && a.max[2] + d >= b.min[2];
  // Two parts at a time, and of each only what is in the other's box: few of a model's millions of pairs of faces.
  for (let i = 0; i < meshes.length; i++) for (let j = i + 1; j < meshes.length; j++) {
    if (!own[i].length || !own[j].length || alike(looks[i], looks[j])) continue;
    if (looks[i].texture?.cutout || looks[j].texture?.cutout) continue; // leaves: full of holes, and nobody sees which is in front
    const size = Math.min(boxes[i].size, boxes[j].size), d = gapFor(size);
    if (!meets(boxes[i], boxes[j], d)) continue;
    const others = own[j].filter((f) => meets(f, boxes[i], d));
    if (!others.length) continue;
    // Most pairs face apart: told from numbers in a row, without a look at the faces themselves.
    const ways = new Float64Array(others.length * 5);
    others.forEach(({ n, min, max }, k) => ways.set([n[0], n[1], n[2], min[0], max[0]], k * 5));
    let first = 0;
    for (const a of own[i]) if (meets(a, boxes[j], d)) {
      const [nx, ny, nz] = a.n, from = a.min[0] - d, to = a.max[0] + d;
      while (first < others.length && ways[first * 5 + 4] < from) first++; // sorted: past for all that follow too
      for (let k = first, w = first * 5; k < others.length && ways[w + 3] <= to; k++, w += 5) {
        if (nx * ways[w] + ny * ways[w + 1] + nz * ways[w + 2] < PARALLEL) continue;
        const b = others[k], n = b.n;
        if (!meets(a, b, d)) continue;
        // Farther apart than any two that flicker, right through: a's corners from b's plane.
        if (a.p.every(([x, y, z]) => Math.abs((x - b.p[0][0]) * n[0] + (y - b.p[0][1]) * n[1] + (z - b.p[0][2]) * n[2]) > d + 0.1 * a.size)) continue;
        const onto = axesAcross(a.n, a.p[0]), flatA = a.p.map(onto), flatB = b.p.map(onto), shared = common(flatB, flatA), whole = area(shared);
        if (shared.length < 3 || whole < 1e-5 * Math.min(area(flatA), area(flatB))) continue;
        const at = back(a, shared);
        const up = dot(sub(b.p[0], at), n) / dot(a.n, n), gap = Math.abs(up);
        if (gap >= d) continue;
        // On top is what is higher, and of two in one place the smaller part; where they cross, each on its own side.
        const heights = b.p.map((p) => dot(sub(p, a.p[0]), a.n)), smaller = area3[j] <= area3[i] ? -SAME : SAME;
        if (Math.max(...heights) > smaller) found(a, b, gap, at, own, whole / size ** 2, smaller);
        if (Math.min(...heights) < smaller) found(b, a, gap, at, own, whole / size ** 2, -smaller);
      }
    }
  }
}

/** The outline of the flat stretch of its mesh a face is in, if that is convex; else the face's own. */
function outlineOf(face: Face, mesh: readonly Face[]): Vec3[] {
  const flat = mesh.filter((f) => dot(f.n, face.n) > 0.999999 && Math.abs(dot(face.n, sub(f.p[0], face.p[0]))) < 1e-5);
  const points = flat.flatMap((f) => f.p), onto = axesAcross(face.n, face.p[0]), at = points.map(onto), round = hull(at);
  const whole = flat.reduce((sum, f) => sum + area(f.p.map(onto)), 0);
  return area(round.map((i) => at[i])) < whole * 1.0001 ? round.map((i) => points[i]) : face.p;
}

/** The stretch of an outline that is this high or more over a face's plane: past where the two cross, the face is the one in front. */
function above(outline: readonly Vec3[], face: Face, from: number): Vec3[] {
  const height = outline.map((p) => dot(sub(p, face.p[0]), face.n) - from);
  return outline.flatMap((p, i) => {
    const j = (i + 1) % outline.length, q = outline[j], h = height[i], k = h / (h - height[j]);
    return [...(h >= 0 ? [p] : []), ...(h * height[j] < 0 ? [[0, 1, 2].map((x) => p[x] + k * (q[x] - p[x])) as Vec3] : [])];
  });
}

/** Whether one is seen wherever the other is, and moves with it. */
const together = (under: PartMesh, over: PartMesh) => (!over.seen || over.seen === under.seen) && over.moving?.name === under.moving?.name;
/** Under a model that stands on the ground. */
const onGround = (f: Face) => f.n[1] < -0.9 && f.max[1] < 0.02;

/** The meshes without what others cover. */
export function withoutCovered(meshes: readonly PartMesh[], materials: Model['materials']): PartMesh[] {
  const cuts = new Map<Face, Map<Vec3[], number>>();
  const outlines = new Map<Face, Vec3[]>();
  closePairs(meshes, materials, (under, over, gap, _, own, _part, from) => {
    if (!together(meshes[under.mesh], meshes[over.mesh]) || (materials[meshes[over.mesh].material].opacity ?? 1) < 1 || onGround(under)) return;
    if (gap >= SAME) { // only what is inside the other part: under a shelf one can look
      const onto = axesAcross(under.n, under.p[0]), shared = common(under.p.map(onto), above(over.p, under, from).map(onto));
      if (shared.length < 3) return;
      const middle = back(under, shared), on = [0, 1, 2].map((k) => middle[k] + 1e-5 * under.n[k]) as Vec3;
      if (!inside(on, under.n, own[over.mesh])) return;
    }
    const list = cuts.get(under) ?? new Map();
    let outline = outlines.get(over);
    if (!outline) {
      outline = outlineOf(over, own[over.mesh]);
      if (outline === over.p) outlines.set(over, outline);
      else for (const f of own[over.mesh]) if (outline.includes(f.p[0]) && dot(f.n, over.n) > 0.999999 && Math.abs(dot(over.n, sub(f.p[0], over.p[0]))) < 1e-5) outlines.set(f, outline);
    }
    list.set(outline, from);
    cuts.set(under, list);
  });
  const cutIn = new Map<number, [Face, Map<Vec3[], number>][]>();
  for (const entry of cuts) cutIn.set(entry[0].mesh, [...cutIn.get(entry[0].mesh) ?? [], entry]);
  return meshes.map((m, mesh): PartMesh => {
    const mine = cutIn.get(mesh);
    if (!mine) return m;
    const gone = new Set(mine.map(([face]) => face.index));
    const out: PartMesh = { ...m, positions: [...m.positions], normals: [...m.normals], uvs: [...m.uvs], ...(m.colors ? { colors: [...m.colors] } : {}), indices: [] };
    m.indices.forEach((v, i) => { if (!gone.has(i - (i % 3))) out.indices.push(v); });
    for (const [face, cutters] of mine) {
      const onto = axesAcross(face.n, face.p[0]), corners = face.p.map(onto), whole = area(corners);
      let left: Vec2[][] = [corners];
      for (const [cutter, from] of cutters) {
        const hole = above(cutter, face, from).map(onto);
        if (hole.length < 3) continue;
        left = left.flatMap((piece) => {
          if (area(common(piece, hole)) < 1e-5 * whole) return [piece];
          const kept: Vec2[][] = [];
          let rest = piece;
          hole.forEach((a, i) => {
            const b = hole[(i + 1) % hole.length], off = half(rest, a, b, false);
            if (off.length > 2 && area(off) > 1e-6 * whole) kept.push(off);
            rest = half(rest, a, b, true);
          });
          return kept;
        });
      }
      const ids = [0, 1, 2].map((k) => m.indices[face.index + k]);
      const vertex = (p: Vec2) => {
        const w = [0, 1, 2].map((k) => area([p, corners[(k + 1) % 3], corners[(k + 2) % 3]]) / whole), same = w.findIndex((v) => v > 1 - 1e-6);
        if (same >= 0) return ids[same];
        const mix = (list: readonly number[], size: number) => Array.from({ length: size }, (_, k) => ids.reduce((sum, id, c) => sum + w[c] * list[id * size + k], 0));
        out.positions.push(...mix(m.positions, 3));
        out.normals.push(...normalize(mix(m.normals, 3) as Vec3));
        out.uvs.push(...mix(m.uvs, 2));
        if (m.colors) out.colors!.push(...mix(m.colors, 3));
        return out.positions.length / 3 - 1;
      };
      for (const piece of left) {
        const v = piece.map(vertex);
        // None without an area: corners a cut left in one place, or so near that they are one as the numbers of a mesh (32 bits).
        for (let k = 2; k < v.length; k++) if (area([piece[0], piece[k - 1], piece[k]]) > Math.max(1e-6 * whole, THIN * longest([piece[0], piece[k - 1], piece[k]]))) out.indices.push(v[0], v[k - 1], v[k]);
      }
    }
    return out;
  }).filter((m) => m.indices.length);
}

/** What would flicker in the meshes, the worst place of each two parts. */
export function flickers(meshes: readonly PartMesh[], materials: Model['materials']): Flicker[] {
  const worst = new Map<string, Flicker>();
  closePairs(meshes, materials, (under, over, gap, at, own, part) => {
    if (part < 3e-5) return;
    const a = meshes[under.mesh], b = meshes[over.mesh];
    if ((a.seen === 'pilot' && b.seen === 'outside') || (a.seen === 'outside' && b.seen === 'pilot') || onGround(under)) return;
    const key = `${b.part}|${a.part}`, was = worst.get(key);
    if (was && was.gap <= gap) return;
    const top = [0, 1, 2].map((k) => at[k] + (gap + 2e-5) * under.n[k]) as Vec3;
    if (inside(top, under.n, own.flat())) return;
    worst.set(key, { over: b.part, under: a.part, gap, at: top });
  });
  // Each over the other: they cross, and are near only along a line.
  return [...worst.values()].filter((f) => !worst.has(`${f.under}|${f.over}`)).sort((a, b) => a.gap - b.gap);
}
