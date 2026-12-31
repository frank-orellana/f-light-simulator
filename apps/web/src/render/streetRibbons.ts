// The streets' lines as flat ribbons on the ground, in square tiles. No Babylon here: tested by
// itself (test/streetRibbons.test.ts). Drawn by streets.ts.
import type { Street } from '@f-light/core/streetFile';

/** A stretch between two cuts across a street: its left and right edge at each (x, z). */
export interface Stretch { from: Cut; to: Cut }
interface Cut { left: readonly [number, number]; right: readonly [number, number] }

/** No longer stretch, m: each is in one tile. */
const LONGEST = 60;
/** At a sharp bend the edges reach out no farther than this many half widths. */
const MITRE = 2;

/** The cuts of a line, each square to the way it goes there, or halfway between the two at a bend. */
function cuts(points: Street['points'], half: number): Cut[] {
  const line = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.05);
  const across = line.slice(1).map((p, i) => {
    const dx = p[0] - line[i][0], dz = p[1] - line[i][1], l = Math.hypot(dx, dz);
    return [dz / l, -dx / l] as const; // to the right
  });
  if (!across.length) return [];
  return line.map(([x, z], i) => {
    const a = across[Math.max(0, i - 1)], b = across[Math.min(across.length - 1, i)];
    let nx = a[0] + b[0], nz = a[1] + b[1];
    const l = Math.hypot(nx, nz);
    if (l < 1e-3) [nx, nz] = a; // straight back
    else { nx /= l; nz /= l; }
    const reach = half * Math.min(MITRE, 1 / Math.max(1e-3, nx * a[0] + nz * a[1]));
    return { left: [x - nx * reach, z - nz * reach], right: [x + nx * reach, z + nz * reach] };
  });
}

const between = (a: readonly [number, number], b: readonly [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const cutAt = (from: Cut, to: Cut, t: number): Cut => ({ left: between(from.left, to.left, t), right: between(from.right, to.right, t) });
export const middle = ({ left, right }: Cut): [number, number] => between(left, right, 0.5);

/** The streets on the ground, by the tile of side metres ("i,j") that each stretch's middle is in; not where skip says. */
export function streetTiles(streets: readonly Street[], side: number, skip: (x: number, z: number) => boolean): Map<string, Stretch[]> {
  const tiles = new Map<string, Stretch[]>();
  for (const { points, width_m, bridge } of streets) {
    if (bridge) continue;
    const half = width_m / 2, line = cuts(points, half);
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = middle(line[i - 1]), [bx, bz] = middle(line[i]), n = Math.ceil(Math.hypot(bx - ax, bz - az) / LONGEST);
      for (let k = 0; k < n; k++) {
        const from = cutAt(line[i - 1], line[i], k / n), to = cutAt(line[i - 1], line[i], (k + 1) / n), [x, z] = middle(cutAt(from, to, 0.5));
        if (skip(x, z) || skip(...middle(from)) || skip(...middle(to))) continue;
        const key = `${Math.floor(x / side)},${Math.floor(z / side)}`;
        const tile = tiles.get(key);
        if (tile) tile.push({ from, to });
        else tiles.set(key, [{ from, to }]);
      }
    }
  }
  return tiles;
}

/**
 * Triangles of the ground as drawn, count of them one after the other in at, TRIANGLE numbers each: x, y, z and the normal of
 * its three corners, counter-clockwise from above (x right, z up), its area there twice over, and the box it lies in.
 */
export interface GroundTriangles { at: Float64Array; count: number }
const CORNER = 6, AREA = 3 * CORNER, BOX = AREA + 1, TRIANGLE = BOX + 4;

/** A part of the ground's mesh, placed at (x, z), and the square it lies in. */
export interface GroundPart {
  x: number; z: number; positions: ArrayLike<number>; normals: ArrayLike<number>; indices: ArrayLike<number>;
  x0: number; z0: number; x1: number; z1: number;
}

/** A tile's streets reach out of it by half a stretch, and half their width, m. */
export const OUT = LONGEST / 2 + 15;

/** a, or one twice as long with the same in it where a has no room for needed. */
function roomFor<T extends Float64Array | Float32Array | Uint32Array>(a: T, needed: number): T {
  if (needed <= a.length) return a;
  const more = new (a.constructor as new (length: number) => T)(Math.max(needed, 2 * a.length));
  more.set(a);
  return more;
}

/** Written over by each call: a square's ribbons are laid at once, and thousands are in a long flight. */
const found: GroundTriangles = { at: new Float64Array(512 * TRIANGLE), count: 0 };

/**
 * The ground's triangles under the streets of tile i, j, good until the next call. Streets are laid on these, not on the
 * height looked up at a place (core heightAt): the drawn ground is coarser, and shows through what
 * is laid a few centimetres above the other.
 */
export function groundUnder(parts: readonly GroundPart[], i: number, j: number, side: number): GroundTriangles {
  const x0 = i * side - OUT, x1 = (i + 1) * side + OUT, z0 = j * side - OUT, z1 = (j + 1) * side + OUT;
  found.count = 0;
  for (const part of parts) {
    if (part.x0 >= x1 || part.x1 <= x0 || part.z0 >= z1 || part.z1 <= z0) continue;
    const { x, z, positions: p, normals: n, indices } = part, left = x0 - x, right = x1 - x, low = z0 - z, high = z1 - z;
    for (let t = 0; t < indices.length; t += 3) {
      const a = 3 * indices[t];
      let b = 3 * indices[t + 1], c = 3 * indices[t + 2];
      const ax = p[a], az = p[a + 2], bx = p[b], bz = p[b + 2], cx = p[c], cz = p[c + 2];
      if ((ax <= left && bx <= left && cx <= left) || (ax >= right && bx >= right && cx >= right)
        || (az <= low && bz <= low && cz <= low) || (az >= high && bz >= high && cz >= high)) continue;
      // Not its skirts, which stand upright.
      if (Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < 1e-3) continue;
      const g = found.count++ * TRIANGLE, at = found.at = roomFor(found.at, g + TRIANGLE);
      const area = (x + bx - (x + ax)) * (z + cz - (z + az)) - (z + bz - (z + az)) * (x + cx - (x + ax));
      if (area < 0) [b, c] = [c, b];
      for (let corner = 0, k = a, o = g; corner < 3; corner++, k = corner === 1 ? b : c, o += CORNER) {
        at[o] = x + p[k];
        at[o + 1] = p[k + 1];
        at[o + 2] = z + p[k + 2];
        at[o + 3] = n[k];
        at[o + 4] = n[k + 1];
        at[o + 5] = n[k + 2];
      }
      at[g + AREA] = Math.abs(area);
      at[g + BOX] = x + Math.min(ax, bx, cx);
      at[g + BOX + 1] = x + Math.max(ax, bx, cx);
      at[g + BOX + 2] = z + Math.min(az, bz, cz);
      at[g + BOX + 3] = z + Math.max(az, bz, cz);
    }
  }
  return found;
}

/** What a tile's ribbons are drawn from; positions from (x, z), the height as it is. */
export interface Ribbons { positions: Float32Array; normals: Float32Array; indices: Uint32Array }

/** A stretch's half cut by the three sides of a triangle has six corners at most, x and z each: before a cut, and after it. */
let shape = new Float64Array(16), cut = new Float64Array(16);

/** Cuts the first n corners of shape down to what is on the left of the line from a to b; how many are left, none where fewer than three. */
function keepLeftOf(n: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  let kept = 0, px = shape[2 * n - 2], pz = shape[2 * n - 1], sp = dx * (pz - az) - dz * (px - ax);
  for (let i = 0; i < 2 * n; i += 2) {
    const qx = shape[i], qz = shape[i + 1], sq = dx * (qz - az) - dz * (qx - ax);
    if ((sp < 0) !== (sq < 0)) {
      const t = sp / (sp - sq);
      cut[kept++] = px + (qx - px) * t;
      cut[kept++] = pz + (qz - pz) * t;
    }
    if (sq >= 0) { cut[kept++] = qx; cut[kept++] = qz; }
    px = qx;
    pz = qz;
    sp = sq;
  }
  [shape, cut] = [cut, shape];
  return kept < 6 ? 0 : kept / 2;
}

/** Ribbons on the way, longer when they need to be: a copy of what is in them is handed on. */
let positions = new Float32Array(3 * 4096), normals = new Float32Array(3 * 4096), indices = new Uint32Array(3 * 4096);

/** Lays stretches on the ground's triangles, cut along their edges, lifted lift metres. */
export function layRibbons(stretches: readonly Stretch[], x0: number, z0: number, { at, count }: GroundTriangles, lift: number): Ribbons {
  let corners = 0, used = 0;
  for (const { from: { left: fl, right: fr }, to: { left: tl, right: tr } } of stretches) {
    const x1 = Math.min(fl[0], fr[0], tl[0], tr[0]), x2 = Math.max(fl[0], fr[0], tl[0], tr[0]);
    const z1 = Math.min(fl[1], fr[1], tl[1], tr[1]), z2 = Math.max(fl[1], fr[1], tl[1], tr[1]);
    for (let g = 0, end = count * TRIANGLE; g < end; g += TRIANGLE) {
      if (at[g + BOX + 1] <= x1 || at[g + BOX] >= x2 || at[g + BOX + 3] <= z1 || at[g + BOX + 2] >= z2) continue;
      const b = g + CORNER, c = b + CORNER, area = at[g + AREA];
      const ax = at[g], az = at[g + 2], bx = at[b], bz = at[b + 2], cx = at[c], cz = at[c + 2];
      for (let half = 0; half < 2; half++) {
        const p = half ? fr : fl, q = half ? tr : fr;
        shape[0] = p[0]; shape[1] = p[1];
        shape[2] = q[0]; shape[3] = q[1];
        shape[4] = tl[0]; shape[5] = tl[1];
        let n = keepLeftOf(3, ax, az, bx, bz);
        if (n) n = keepLeftOf(n, bx, bz, cx, cz);
        if (n) n = keepLeftOf(n, cx, cz, ax, az);
        if (!n) continue;
        positions = roomFor(positions, 3 * (corners + n));
        normals = roomFor(normals, 3 * (corners + n));
        indices = roomFor(indices, used + 3 * (n - 2));
        let turn = 0;
        for (let i = 0, o = 3 * corners; i < n; i++, o += 3) {
          const x = shape[2 * i], z = shape[2 * i + 1], next = i + 1 < n ? 2 * i + 2 : 0;
          const wb = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / area, wc = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / area, wa = 1 - wb - wc;
          positions[o] = x - x0;
          positions[o + 1] = at[g + 1] * wa + at[b + 1] * wb + at[c + 1] * wc + lift;
          positions[o + 2] = z - z0;
          for (let k = 0; k < 3; k++) normals[o + k] = at[g + 3 + k] * wa + at[b + 3 + k] * wb + at[c + 3 + k] * wc;
          turn += x * shape[next + 1] - shape[next] * z;
        }
        // Counter-clockwise from above (x right, z up), Babylon's front; a sharp bend folds some over.
        for (let i = 2; i < n; i++) {
          indices[used++] = corners;
          indices[used++] = corners + (turn > 0 ? i - 1 : i);
          indices[used++] = corners + (turn > 0 ? i : i - 1);
        }
        corners += n;
      }
    }
  }
  return { positions: positions.slice(0, 3 * corners), normals: normals.slice(0, 3 * corners), indices: indices.slice(0, used) };
}
