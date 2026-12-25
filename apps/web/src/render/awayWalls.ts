// Walls that face away from the eye are never seen, but the GPU works out all their corners before
// it finds that out, and over a city corners are what a phone waits for. So a mesh's upright walls lie
// in its indices by the way they face, in such an order that those that can be seen from any side,
// with its roofs, are one run of them: one draw, as before, of fewer triangles.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';

const WAYS = 16, STEP = 2 * Math.PI / WAYS;
/** A wall that leans more than this (its normal's y) has no way: it could show from above. */
const UPRIGHT = 0.01;
/** Eyes that are not quite at the camera (VR's two), m, and rounding, rad. */
const ASIDE = 2, SLACK = 0.02;

/** The way a face with this normal looks, 0..15; 16: any other, such as a roof. */
export const wayOf = (nx: number, ny: number, nz: number) =>
  Math.abs(ny) > UPRIGHT ? WAYS : Math.floor((Math.atan2(nx, nz) + 2 * Math.PI) / STEP) % WAYS;

/** Indices in their order, and where in them each way's walls (and, last, the rest) begin in the first run; total: that run's length. */
export interface Arranged { indices: Uint16Array | Uint32Array; from: number[]; total: number }

/**
 * Arranges the triangles of faces that lie one after another in `indices`: ways[f] is a face's way,
 * ends[f] where it ends. In order: all ways, the rest, all ways; then the first half of them, the rest, the
 * second half. Every half circle of ways or more is one run about one of the two rests.
 */
export function arrange(indices: Uint16Array | Uint32Array, ways: readonly number[], ends: readonly number[]): Arranged {
  const from = new Array<number>(WAYS + 2).fill(0);
  ways.forEach((way, f) => { from[way + 1] += ends[f] - (f ? ends[f - 1] : 0); });
  for (let i = 1; i < from.length; i++) from[i] += from[i - 1];
  const total = from[WAYS + 1], sorted = indices.slice(0, total), next = from.slice();
  ways.forEach((way, f) => {
    const start = f ? ends[f - 1] : 0;
    sorted.set(indices.subarray(start, ends[f]), next[way]);
    next[way] += ends[f] - start;
  });
  const walls = sorted.subarray(0, from[WAYS]), rest = sorted.subarray(from[WAYS]), half = from[WAYS / 2];
  const runs = [walls, rest, walls, walls.subarray(0, half), rest, walls.subarray(half)];
  const length = runs.reduce((n, r) => n + r.length, 0), all = indices instanceof Uint16Array ? new Uint16Array(length) : new Uint32Array(length);
  let at = 0;
  for (const run of runs) { all.set(run, at); at += run.length; }
  return { indices: all, from, total };
}

export interface Around { x0: number; z0: number; x1: number; z1: number }

/** Puts in `out` the run of indices to draw, its start and length, for an eye at (x, z) and walls within a box. */
export function runFor({ from, total }: Arranged, { x0, z0, x1, z1 }: Around, x: number, z: number, out: { start: number; count: number }) {
  out.start = 0;
  out.count = total;
  if (x > x0 - ASIDE && x < x1 + ASIDE && z > z0 - ASIDE && z < z1 + ASIDE) return;
  // The ways from anywhere in the box to the eye: this much to either side of the one from its middle.
  const mx = x - (x0 + x1) / 2, mz = z - (z0 + z1) / 2, middle = Math.atan2(mx, mz);
  let side = 0;
  for (let i = 0; i < 4; i++) {
    const dx = x - (i & 1 ? x1 + ASIDE : x0 - ASIDE), dz = z - (i & 2 ? z1 + ASIDE : z0 - ASIDE);
    side = Math.max(side, Math.abs(Math.atan2(mz * dx - mx * dz, mx * dx + mz * dz)));
  }
  const reach = side + Math.PI / 2 + SLACK, first = Math.floor((middle - reach) / STEP), last = Math.floor((middle + reach) / STEP);
  if (last - first + 1 >= WAYS) return;
  const s = (first + 2 * WAYS) % WAYS, e = (last + 2 * WAYS) % WAYS, walls = from[WAYS], rest = total - walls, half = from[WAYS / 2];
  if (e < s || e === WAYS - 1) { // over the end of the circle, or up to it: about the first rest
    out.start = from[s];
    out.count = walls - from[s] + rest + (e < s ? from[e + 1] : 0);
  } else { // over the middle (it is half the circle at least): about the second
    out.start = walls + rest + walls + from[s];
    out.count = half - from[s] + rest + from[e + 1] - half;
  }
}

const walled = new WeakMap<Mesh, { arranged: Arranged; around: Around }>();
/** Has only the walls of a mesh that can be seen drawn (batch.ts). Shadows, drawn otherwise, have them all. */
export function leaveOutAway(mesh: Mesh, arranged: Arranged, around: Around) {
  mesh.subMeshes[0].indexCount = arranged.total;
  walled.set(mesh, { arranged, around });
}
/** Puts in `out` what to draw of a mesh for an eye at (x, z), where walls are left out of it. */
export function seenRun(mesh: Mesh, x: number, z: number, out: { start: number; count: number }) {
  const w = walled.get(mesh);
  if (!w) return;
  runFor(w.arranged, w.around, x, z, out);
  out.start += mesh.subMeshes[0].indexStart;
}
