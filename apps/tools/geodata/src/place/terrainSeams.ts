// Where two chunks of a map's ground meet (terrain.ts). Each is a grid of its own, simplified by itself: left at that, each has
// corners of its own along their edge, and so a step of up to both tolerances, which stops a taxiing model. So the edge is
// simplified first, once for both, and each mesh then keeps to it.
import type { Terrain } from '@f-light/core/terrain';
import { terrainBlocks } from '@f-light/core/terrainMesh';

/** A chunk's ground before it is simplified: samples a side (2^k + 1), how far the mesh may stray, m, and how many times each sample's error counts (core rtin.ts). */
export interface Ground { size: number; heights: Float32Array; tolerance: number; weights: Float32Array }

/** What the errors on an edge count: a tenth of a millimetre off it is too much for any tolerance. */
const KEPT = 1e5;

/** A chunk's side: its first sample, and how many numbers on the next one is. */
interface Side { ground: Ground; first: number; step: number }

/**
 * Gives every two chunks (in rows, count a side) the same line along their edge: as few straight pieces as both tolerances
 * allow, between samples that both have. A finer grid's samples lie on them, and the weights keep both meshes to them.
 */
export function joinEdges(grounds: readonly Ground[], count: number) {
  // The coarser one's heights are means over more ground, which the finer one cannot follow between its samples: it gives way.
  const corners = new Map<number, number>();
  for (let cj = 0; cj < count; cj++) for (let ci = 0; ci < count; ci++) {
    const { size, heights } = grounds[cj * count + ci];
    for (const [i, j, at] of [[0, 0, 0], [1, 0, size - 1], [0, 1, size * (size - 1)], [1, 1, size * size - 1]]) {
      const corner = (cj + j) * (count + 1) + ci + i, others = [[-1, -1], [0, -1], [-1, 0], [0, 0]]
        .filter(([u, v]) => ci + i + u >= 0 && ci + i + u < count && cj + j + v >= 0 && cj + j + v < count)
        .map(([u, v]) => grounds[(cj + j + v) * count + ci + i + u].size);
      if (!corners.has(corner) && size === Math.min(...others)) corners.set(corner, heights[at]);
    }
  }
  for (let cj = 0; cj < count; cj++) for (let ci = 0; ci < count; ci++) {
    const ground = grounds[cj * count + ci], { size } = ground, corner = (i: number, j: number) => corners.get((cj + j) * (count + 1) + ci + i)!;
    if (ci + 1 < count) joinEdge({ ground, first: size - 1, step: size }, { ground: grounds[cj * count + ci + 1], first: 0, step: grounds[cj * count + ci + 1].size }, corner(1, 0), corner(1, 1));
    if (cj + 1 < count) joinEdge({ ground, first: size * (size - 1), step: 1 }, { ground: grounds[(cj + 1) * count + ci], first: 0, step: 1 }, corner(0, 1), corner(1, 1));
  }
}

/** One edge, from height `from` at its first corner to `to` at its last. */
function joinEdge(a: Side, b: Side, from: number, to: number) {
  const [fine, coarse] = a.ground.size >= b.ground.size ? [a, b] : [b, a], last = fine.ground.size - 1, every = last / (coarse.ground.size - 1);
  const height = new Float64Array(last + 1), counts = new Float64Array(last + 1);
  for (let k = 0; k <= last; k++) {
    const shared = k % every === 0, f = fine.first + k * fine.step, c = coarse.first + k / every * coarse.step;
    height[k] = shared ? coarse.ground.heights[c] : fine.ground.heights[f];
    counts[k] = Math.max(fine.ground.weights[f] / fine.ground.tolerance, shared ? coarse.ground.weights[c] / coarse.ground.tolerance : 0);
  }
  height[0] = from;
  height[last] = to;
  // Halved as the meshes' own sides are (rtin.ts), so that both can have just these corners.
  const line = new Float64Array(last + 1);
  const lay = (p: number, q: number) => {
    const at = (k: number) => height[p] + (height[q] - height[p]) * (k - p) / (q - p);
    if (q - p > every) for (let k = p + 1; k < q; k++) if (Math.abs(height[k] - at(k)) * counts[k] > 1) {
      lay(p, (p + q) / 2);
      lay((p + q) / 2, q);
      return;
    }
    for (let k = p; k <= q; k++) line[k] = at(k);
  };
  lay(0, last);
  for (const { ground, first, step } of [fine, coarse]) {
    const apart = last / (ground.size - 1);
    for (let k = 0; k < ground.size; k++) {
      ground.heights[first + k * step] = line[k * apart];
      ground.weights[first + k * step] = KEPT;
    }
  }
}

/** An edge between two chunks as it is flown: along x (or z) = at, from `from`; how much of it has a step over LEAST, m, and its highest. */
export interface SeamStep { along: 'x' | 'z'; at: number; from: number; length: number; worst: number }

/** A lower step than this is no more than the file's and the game's rounding, m. */
const LEAST = 0.02;
/** How often an edge is looked at, m. */
const EVERY = 0.5;

/** The height at a fraction t along the side of a grid of heights: the mesh's vertices are samples, so straight between them. */
function onSide(heights: ArrayLike<number>, size: number, first: number, step: number, t: number): number {
  const at = t * (size - 1), k = Math.min(size - 2, Math.floor(at)), a = heights[first + k * step];
  return a + (heights[first + (k + 1) * step] - a) * (at - k);
}

/** The edges with a step in them, the highest first. The terrain's heights become those that the game draws and flies over (terrainBlocks). */
export function seamSteps(terrain: Terrain): SeamStep[] {
  terrainBlocks(terrain);
  const { count, chunk, chunks } = terrain, reach = count * chunk / 2, steps: SeamStep[] = [], n = Math.round(chunk / EVERY);
  for (let cj = 0; cj < count; cj++) for (let ci = 0; ci < count; ci++) for (const along of ['z', 'x'] as const) {
    const i = ci + +(along === 'z'), j = cj + +(along === 'x');
    if (i >= count || j >= count) continue;
    const a = chunks[cj * count + ci], b = chunks[j * count + i];
    let length = 0, worst = 0;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const step = along === 'z'
        ? Math.abs(onSide(a.heights, a.size, a.size - 1, a.size, t) - onSide(b.heights, b.size, 0, b.size, t))
        : Math.abs(onSide(a.heights, a.size, a.size * (a.size - 1), 1, t) - onSide(b.heights, b.size, 0, 1, t));
      if (step > LEAST) length += chunk / n;
      worst = Math.max(worst, step);
    }
    if (length) steps.push({ along, at: (along === 'z' ? i : j) * chunk - reach, from: (along === 'z' ? cj : ci) * chunk - reach, length, worst });
  }
  return steps.sort((p, q) => q.worst - p.worst);
}
