// Bends a placed object along an arc, to go round a corner: a kerb, a barrier, a fence. Its middle
// line, along z, keeps its length and turns through `bend` rad from its back to its front, to the
// right for a positive one, as a heading. Its origin stays where it is, facing as before. Its triangles
// are cut into slices and each vertex goes round; its collision boxes, a box per slice.
import type { Vec3 } from '../math.ts';
import type { PropBox } from '../props.ts';
import { shapePiece } from '../solidShape.ts';

/** The most one object may bend, rad: half a circle. */
export const MAX_BEND = Math.PI;
/** How far a slice, straight, may stray from the arc, m, and how much it may turn, rad. */
const STRAY = 0.01, TURN = Math.PI / 24;
const SOLID_STRAY = 0.05, SOLID_TURN = Math.PI / 12;

/** How many straight slices an arc takes. */
const slicesFor = (length: number, bend: number, stray: number, turn: number) =>
  Math.max(1, Math.ceil(Math.abs(bend) / turn - 1e-9), Math.ceil(Math.sqrt((length * Math.abs(bend)) / 8 / stray)));

/** Where a point of the straight object goes. length: the straight object's, m. */
export function bendPoint([x, y, z]: Vec3, length: number, bend: number): Vec3 {
  const radius = length / bend, a = z / radius;
  return [radius - (radius - x) * Math.cos(a), y, (radius - x) * Math.sin(a)];
}

/** Whether an object this wide, m, can bend so much: its inner side must keep some length. */
export const canBend = (width: number, length: number, bend: number) =>
  Math.abs(bend) <= MAX_BEND + 1e-9 && (width / 2) * Math.abs(bend) < length * 0.95;

export interface BendMesh { positions: number[]; normals: number[]; indices: number[] }

/**
 * Whether a vertex is in a piece longer than a slice. One no longer (a kerb's stripe, a post) is not cut:
 * its corners go round and it stays straight between them, no farther off the arc than a slice is.
 * A piece: the triangles joined corner to corner, so none is cut on one side of an edge only.
 */
function longer({ positions, indices }: BendMesh, step: number): (vertex: number) => boolean {
  const ids = new Map<string, number>(), corner: number[] = [], parent: number[] = [], from: number[] = [], to: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const key = `${Math.round(positions[i] * 1e5)} ${Math.round(positions[i + 1] * 1e5)} ${Math.round(positions[i + 2] * 1e5)}`;
    let id = ids.get(key);
    if (id === undefined) {
      ids.set(key, id = parent.length);
      parent.push(id);
      from.push(positions[i + 2]);
      to.push(positions[i + 2]);
    }
    corner.push(id);
  }
  const root = (id: number): number => {
    while (parent[id] !== id) id = parent[id] = parent[parent[id]];
    return id;
  };
  for (let i = 0; i < indices.length; i += 3) {
    for (const k of [1, 2]) {
      const a = root(corner[indices[i]]), b = root(corner[indices[i + k]]);
      if (a === b) continue;
      parent[b] = a;
      from[a] = Math.min(from[a], from[b]);
      to[a] = Math.max(to[a], to[b]);
    }
  }
  return (vertex) => { const id = root(corner[vertex]); return to[id] - from[id] > step + 1e-6; };
}

/** A mesh bent, cut finely enough to look round. */
export function bendMesh(mesh: BendMesh, length: number, bend: number): BendMesh {
  const step = length / slicesFor(length, bend, STRAY, TURN);
  const out: BendMesh = { positions: [], normals: [], indices: [] };
  /** x, y, z and the normal. */
  type Vertex = number[];
  const add = (v: Vertex) => {
    const a = (v[2] * bend) / length, c = Math.cos(a), s = Math.sin(a);
    // Between two cuts on the straight line between them, as a cut piece is: a thin stripe on a wall,
    // not cut itself, then stays on it and does not sink in.
    // Bent so little that it is one slice, nothing is cut: the line goes from end to end.
    const slice = Math.floor(v[2] / step + 1e-6), whole = step > length - 1e-6;
    const from = whole ? -length / 2 : Math.max(slice * step, -length / 2), to = whole ? length / 2 : Math.min((slice + 1) * step, length / 2);
    const t = (v[2] - from) / (to - from), p = bendPoint([v[0], v[1], t > 0 && t < 1 ? from : v[2]], length, bend);
    if (t > 0 && t < 1) {
      const q = bendPoint([v[0], v[1], to], length, bend);
      for (let k = 0; k < 3; k++) p[k] += (q[k] - p[k]) * t;
    }
    out.positions.push(...p);
    out.normals.push(v[3] * c + v[5] * s, v[4], -v[3] * s + v[5] * c);
    return out.positions.length / 3 - 1;
  };
  /** The part of a polygon in front of z = at (side 1) or behind it (-1). */
  const cut = (poly: Vertex[], at: number, side: 1 | -1) => poly.flatMap((p, i) => {
    const q = poly[(i + 1) % poly.length], dp = (p[2] - at) * side, dq = (q[2] - at) * side;
    const here = dp >= 0 ? [p] : [];
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
      // From the same end whichever way round, so two triangles' shared edge is cut at one point.
      const [a, b, da, db] = p[2] < q[2] ? [p, q, dp, dq] : [q, p, dq, dp];
      const t = da / (da - db), v = a.map((w, k) => w + (b[k] - w) * t);
      v[2] = at;
      here.push(v);
    }
    return here;
  });
  const cutHere = longer(mesh, step);
  // Slices are counted from the middle, so the cuts do not depend on where a mesh ends.
  const sliceOf = (z: number) => z / step;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    let rest: Vertex[] = [0, 1, 2].map((k) => {
      const j = mesh.indices[i + k] * 3;
      return [...mesh.positions.slice(j, j + 3), ...mesh.normals.slice(j, j + 3)];
    });
    if (!cutHere(mesh.indices[i])) {
      out.indices.push(...rest.map(add));
      continue;
    }
    const zs = rest.map((v) => v[2]);
    const first = Math.floor(sliceOf(Math.min(...zs)) + 1e-6) + 1, last = Math.ceil(sliceOf(Math.max(...zs)) - 1e-6) - 1;
    const pieces: Vertex[][] = [];
    for (let k = first; k <= last; k++) {
      pieces.push(cut(rest, k * step, -1));
      rest = cut(rest, k * step, 1);
    }
    for (const piece of [...pieces, rest]) {
      if (piece.length < 3) continue;
      const at = piece.map(add);
      for (let k = 2; k < at.length; k++) out.indices.push(at[0], at[k - 1], at[k]);
    }
  }
  return out;
}

/** The boxes (not turned) of an object bent: each a row of them round the arc, joined on its outer side. */
export function bendBoxes(boxes: readonly PropBox[], length: number, bend: number): PropBox[] {
  const radius = length / bend, slices = slicesFor(length, bend, SOLID_STRAY, SOLID_TURN);
  return boxes.flatMap((b) => {
    const n = Math.max(1, Math.ceil((slices * b.size[2]) / length - 1e-6)), step = b.size[2] / n;
    const outer = Math.max(Math.abs(radius - b.at[0] - b.size[0] / 2), Math.abs(radius - b.at[0] + b.size[0] / 2));
    // A short one (a post) stays as it is and only turns with the arc.
    const long = n > 1 ? 2 * Math.tan(Math.abs(step / radius) / 2) * outer : step;
    return Array.from({ length: n }, (_, i): PropBox => {
      const z = b.at[2] - b.size[2] / 2 + (i + 0.5) * step;
      const { shape: own, ...box } = b;
      // Cut across, a shape along it is cut with it; another is its box from there on.
      const shape = n === 1 ? own : own && !own.ball && own.along === 2 ? shapePiece(own, i / n, (i + 1) / n) : undefined;
      return { ...box, ...(shape ? { shape } : {}), at: bendPoint([b.at[0], b.at[1], z], length, bend), size: [b.size[0], b.size[1], long], heading: (z * bend) / length };
    });
  });
}
