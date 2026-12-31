// Right-triangulated irregular networks (RTIN): a square grid of heights, (2^k + 1) samples a
// side, as few triangles as keep every sample within a tolerance of the surface. Each triangle
// splits in two at the middle of its long side until the height there is close enough to the
// long side's average; a split point counts the worst error of both triangles that share that
// side, so neighbours split together and the mesh has no cracks. The method of Evans, Kirkpatrick
// and Townsend (2001), arranged as in Vladimir Agafonkin's Martini (ISC).

/** One mesh: vertices as grid column and row pairs; triangles as vertex index triples. */
export interface GridMesh { vertices: Uint16Array; triangles: Uint32Array }

const cache = new Map<number, Rtin>();

/** The triangulator for grids of this many samples a side (2^k + 1); one per size. */
export function rtinFor(size: number) {
  let rtin = cache.get(size);
  if (!rtin) {
    rtin = new Rtin(size);
    cache.set(size, rtin);
  }
  return rtin;
}

export class Rtin {
  readonly size: number;
  /** Every triangle's long side (ax, ay, bx, by), finest first when read backwards. */
  private readonly sides: Uint16Array;
  private readonly parents: number;
  /** mesh()'s, kept from one to the next. */
  private index: Int32Array | undefined;

  constructor(size: number) {
    const cells = size - 1;
    if (size < 2 || (cells & (cells - 1)) !== 0) throw new Error(`grid size ${size} is not 2^k + 1`);
    this.size = size;
    // The binary tree of triangles, by id: 2 and 3 halve the square, ids 2n and 2n + 1 halve
    // triangle n. Ids grow level by level, so every child comes after its parent.
    const count = cells * cells * 2 - 2;
    this.parents = count - cells * cells;
    this.sides = new Uint16Array(count * 4);
    for (let i = 0; i < count; i++) {
      let id = i + 2;
      let ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0;
      if (id & 1) bx = by = cx = cells;
      else ax = ay = cy = cells;
      while ((id >>= 1) > 1) {
        const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
        if (id & 1) { bx = ax; by = ay; ax = cx; ay = cy; } else { ax = bx; ay = by; bx = cx; by = cy; }
        cx = mx;
        cy = my;
      }
      this.sides.set([ax, ay, bx, by], i * 4);
    }
  }

  /**
   * For each split point, how far the samples stray from the surface unless it is split
   * there: what mesh() compares to its tolerance. The worst sample under each triangle
   * counts, not only the split point (as in Martini), so the tolerance is a true bound.
   * enough: the only tolerance they are for, several times faster: each is then only sure to
   * be on its right side of it. Most triangles are, without looking at their samples again.
   * weights: how many times each sample's error counts, where some may stray less than others.
   */
  errors(heights: ArrayLike<number>, enough = Infinity, weights?: ArrayLike<number>): Float32Array {
    const { size, sides } = this;
    const errors = new Float32Array(size * size);
    let most = 1;
    if (weights) for (let i = 0; i < weights.length; i++) if (weights[i] > most) most = weights[i];
    for (let i = sides.length / 4 - 1; i >= 0; i--) {
      const k = i * 4;
      const ax = sides[k], ay = sides[k + 1], bx = sides[k + 2], by = sides[k + 3];
      const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
      const cx = mx + my - ay, cy = my + ax - mx;
      const middle = my * size + mx;
      const apart = Math.abs(heights[middle] - (heights[ay * size + ax] + heights[by * size + bx]) / 2), off = weights ? apart * weights[middle] : apart;
      let halves = 0;
      if (i < this.parents) { // its children's split points, worst of their own subtrees
        halves = Math.max(errors[((ay + cy) >> 1) * size + ((ax + cx) >> 1)], errors[((by + cy) >> 1) * size + ((bx + cx) >> 1)]);
      }
      const e = Math.max(errors[middle], halves, off);
      // No sample is farther from it than from its halves and those, at their shared corner, from it: by as
      // much as the one that counts most would, for any of them may be there.
      errors[middle] = e > enough ? e : enough < Infinity && halves + apart * most <= enough ? Math.max(e, halves + apart * most)
        : Math.max(e, stray(heights, size, ax, ay, bx, by, cx, cy, enough, weights));
    }
    return errors;
  }

  /**
   * The fewest triangles that keep every sample within tolerance (same units as the heights). Gone through
   * twice, to count and then to fill: growing lists made megabytes of garbage a tile, as one flies.
   */
  mesh(errors: Float32Array, tolerance: number): GridMesh {
    const { size } = this;
    const max = size - 1;
    /** Each grid point's vertex, by the order they come in. */
    const index = (this.index ??= new Int32Array(size * size)).fill(-1);
    let corners = 0, count = 0;
    let vertices: Uint16Array | undefined, triangles: Uint32Array | undefined;
    const vertex = (x: number, y: number) => {
      const i = y * size + x;
      if (index[i] < 0) index[i] = corners++;
      if (!vertices || !triangles) { count++; return; }
      const v = index[i];
      vertices[2 * v] = x;
      vertices[2 * v + 1] = y;
      triangles[count++] = v;
    };
    const visit = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
      const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
      if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && errors[my * size + mx] > tolerance) {
        visit(cx, cy, ax, ay, mx, my);
        visit(bx, by, cx, cy, mx, my);
      } else {
        vertex(ax, ay);
        vertex(bx, by);
        vertex(cx, cy);
      }
    };
    const both = () => {
      visit(0, 0, max, max, max, 0);
      visit(max, max, 0, 0, 0, max);
    };
    both();
    const mesh = { vertices: vertices = new Uint16Array(2 * corners), triangles: triangles = new Uint32Array(count) };
    count = 0;
    both();
    return mesh;
  }
}

/**
 * Calls visit(x, y, height) for each grid point in the triangle a, b, c (on its edges too),
 * with the height of the flat triangle through the samples at its corners.
 */
function overTriangle(
  heights: ArrayLike<number>, size: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number,
  visit: (x: number, y: number, h: number) => void,
) {
  const ha = heights[ay * size + ax], hb = heights[by * size + bx], hc = heights[cy * size + cx];
  const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  for (let y = Math.min(ay, by, cy); y <= Math.max(ay, by, cy); y++) {
    for (let x = Math.min(ax, bx, cx); x <= Math.max(ax, bx, cx); x++) {
      const wa = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det;
      const wb = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det;
      const wc = 1 - wa - wb;
      if (wa < -1e-9 || wb < -1e-9 || wc < -1e-9) continue;
      visit(x, y, wa * ha + wb * hb + wc * hc);
    }
  }
}

/** Whether row y crosses a side between these rows; not one along it, whose ends the others have. */
const between = (y: number, a: number, b: number) => a !== b && (y - a) * (y - b) <= 0;
/** A side's step along x a row: -1, 0 or 1. */
const lean = (ax: number, ay: number, bx: number, by: number) => (bx - ax) / (by - ay);

/**
 * The farthest any sample in the triangle lies from the flat triangle through its corners: c at
 * the right angle, so every side runs along the grid or at 45 degrees and crosses each row at a
 * sample. Asked for every triangle there could be, a million on a map: hence no overTriangle.
 * Past enough, any such sample's.
 */
function stray(heights: ArrayLike<number>, size: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, enough: number, weights?: ArrayLike<number>) {
  const ha = heights[ay * size + ax], hb = heights[by * size + bx], hc = heights[cy * size + cx];
  const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  const east = ((by - cy) * (ha - hc) + (cy - ay) * (hb - hc)) / det; // the flat triangle's slopes
  const north = ((cx - bx) * (ha - hc) + (ax - cx) * (hb - hc)) / det;
  // The rows' ends: both on sides that lean by a sample a row at most, or one that runs along x.
  const low = Math.min(ay, by, cy), top = Math.max(ay, by, cy);
  let worst = 0;
  for (let y = low; y <= top && worst <= enough; y++) {
    let from = size, to = 0;
    if (between(y, ay, by)) { const x = ax + (y - ay) * lean(ax, ay, bx, by); from = Math.min(from, x); to = Math.max(to, x); }
    if (between(y, by, cy)) { const x = bx + (y - by) * lean(bx, by, cx, cy); from = Math.min(from, x); to = Math.max(to, x); }
    if (between(y, cy, ay)) { const x = cx + (y - cy) * lean(cx, cy, ax, ay); from = Math.min(from, x); to = Math.max(to, x); }
    let h = hc + (from - cx) * east + (y - cy) * north;
    for (let x = from, at = y * size + from; x <= to; x++, at++, h += east) {
      let d = Math.abs(heights[at] - h);
      if (weights) d *= weights[at];
      if (d > worst) worst = d;
    }
  }
  return worst;
}

/**
 * Weights for errors() that measure how far the mesh is from the ground square to its surface, not up and
 * down: on a wall that is what is seen. A cliff drawn a metre to one side is as much as its height off
 * straight up, and so was kept exact at any distance. spacing: between samples, in the heights' units.
 */
export function squareTo(heights: ArrayLike<number>, size: number, spacing: number): Float32Array {
  const weights = new Float32Array(size * size), last = size - 1;
  for (let y = 0; y < size; y++) {
    const south = Math.max(0, y - 1), north = Math.min(last, y + 1);
    for (let x = 0; x < size; x++) {
      const west = Math.max(0, x - 1), east = Math.min(last, x + 1);
      const dx = (heights[y * size + east] - heights[y * size + west]) / ((east - west) * spacing);
      const dy = (heights[north * size + x] - heights[south * size + x]) / ((north - south) * spacing);
      weights[y * size + x] = 1 / Math.sqrt(1 + dx * dx + dy * dy);
    }
  }
  return weights;
}

/** A tolerance that rebuilds the mesh of a flattened grid (flattenToMesh), metres. */
export const FLAT = 0.01;

/**
 * Sets every sample to the height of the mesh over it, so the grid is the surface drawn and
 * the physics flies over what is seen: meshed again at FLAT, it gives that mesh (or one as
 * good with fewer triangles). Returns the mesh. weights: as in errors().
 */
export function flattenToMesh(heights: Float32Array, size: number, tolerance: number, weights?: ArrayLike<number>): GridMesh {
  const rtin = rtinFor(size);
  const mesh = rtin.mesh(rtin.errors(heights, Infinity, weights), tolerance);
  layOnMesh(heights.slice(), heights, size, mesh);
  return mesh;
}

/** Puts in `on` the mesh's height at each sample, for its triangles whose first indices are from `from` up to `to`. */
export function layOnMesh(heights: ArrayLike<number>, on: Float32Array, size: number, { vertices: v, triangles: t }: GridMesh, from = 0, to = t.length) {
  for (let k = from; k < Math.min(to, t.length); k += 3) {
    overTriangle(heights, size, v[2 * t[k]], v[2 * t[k] + 1], v[2 * t[k + 1]], v[2 * t[k + 1] + 1],
      v[2 * t[k + 2]], v[2 * t[k + 2] + 1], (x, y, h) => { on[y * size + x] = h; });
  }
}

/**
 * The height within a cell of a grid, of the triangle a mesh has there: any side of one that crosses a cell runs from
 * its south-west to its north-east corner where column and row add up to an even number, else from south-east to
 * north-west. tx, tz: where in the cell, 0..1.
 */
export function heightInCell(heights: ArrayLike<number>, size: number, col: number, row: number, tx: number, tz: number): number {
  const at = row * size + col, sw = heights[at], se = heights[at + 1], nw = heights[at + size], ne = heights[at + size + 1];
  if ((col + row) % 2 === 0) return tx > tz ? sw + (se - sw) * tx + (ne - se) * tz : sw + (ne - nw) * tx + (nw - sw) * tz;
  return tx + tz < 1 ? sw + (se - sw) * tx + (nw - sw) * tz : ne + (nw - ne) * (1 - tx) + (se - ne) * (1 - tz);
}
