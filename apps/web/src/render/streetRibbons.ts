// The streets' lines as flat ribbons on the ground, in square tiles. No Babylon here: tested by
// itself (test/streetRibbons.test.ts). Drawn by streets.ts.
import type { Street } from '@f-light/core/streetFile';

/** A stretch between two cuts across a street: its left and right edge at each (x, z), and half its width there. */
export interface Stretch { from: Cut; to: Cut; half: number }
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
        if (tile) tile.push({ from, to, half });
        else tiles.set(key, [{ from, to, half }]);
      }
    }
  }
  return tiles;
}

/** Triangles of the ground as drawn: x, y, z and the normal of each corner, one after the other. */
export type GroundTriangles = number[];
const CORNER = 6, TRIANGLE = 3 * CORNER;

/** A part of the ground's mesh, placed at (x, z). */
export interface GroundPart { x: number; z: number; positions: ArrayLike<number>; normals: ArrayLike<number>; indices: ArrayLike<number> }

/**
 * Finds the ground's triangles under any of these tiles. Streets are laid on these, not on the
 * height looked up at a place (core heightAt): the drawn ground is coarser, and shows through what
 * is laid a few centimetres above the other.
 */
export function groundUnder(parts: readonly GroundPart[], tiles: ReadonlyMap<string, unknown>, side: number): (tile: string) => GroundTriangles {
  // The tiles as a grid, and in each the triangles over it: a part's number, then where its corners are in indices.
  const at = [...tiles.keys()].map((key) => key.split(',').map(Number));
  const i0 = Math.min(...at.map(([i]) => i)), j0 = Math.min(...at.map(([, j]) => j));
  const across = Math.max(...at.map(([i]) => i)) - i0 + 1, up = Math.max(...at.map(([, j]) => j)) - j0 + 1;
  const grid: (number[] | undefined)[] = new Array(across * up).fill(undefined);
  for (const [i, j] of at) grid[(j - j0) * across + i - i0] = [];
  // A tile's streets reach out of it by half a stretch, and half their width.
  const out = LONGEST / 2 + 15;
  parts.forEach(({ x, z, positions: p, indices }, part) => {
    const dx = x - i0 * side, dz = z - j0 * side;
    for (let t = 0; t < indices.length; t += 3) {
      const a = 3 * indices[t], b = 3 * indices[t + 1], c = 3 * indices[t + 2];
      const ax = p[a], az = p[a + 2], bx = p[b], bz = p[b + 2], cx = p[c], cz = p[c + 2];
      const i1 = Math.max(0, Math.floor((dx + Math.min(ax, bx, cx) - out) / side)), i2 = Math.min(across - 1, Math.floor((dx + Math.max(ax, bx, cx) + out) / side));
      const j1 = Math.max(0, Math.floor((dz + Math.min(az, bz, cz) - out) / side)), j2 = Math.min(up - 1, Math.floor((dz + Math.max(az, bz, cz) + out) / side));
      // Not its skirts, which stand upright.
      if (i1 > i2 || j1 > j2 || Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < 1e-3) continue;
      for (let j = j1; j <= j2; j++) for (let i = i1; i <= i2; i++) grid[j * across + i]?.push(part, t);
    }
  });
  return (tile) => {
    const [i, j] = tile.split(',').map(Number), found = grid[(j - j0) * across + i - i0] ?? [], triangles: GroundTriangles = [];
    for (let f = 0; f < found.length; f += 2) {
      const { x, z, positions: p, normals: n, indices } = parts[found[f]];
      for (let t = found[f + 1], end = t + 3; t < end; t++) {
        const k = 3 * indices[t];
        triangles.push(x + p[k], p[k + 1], z + p[k + 2], n[k], n[k + 1], n[k + 2]);
      }
    }
    return triangles;
  };
}

/** What a tile's ribbons are drawn from; positions from (x, z), the height as it is. */
export interface Ribbons {
  positions: number[]; normals: number[]; indices: number[];
  /** Where on the street a corner is: how far right of its middle, and half its width, m. */
  at: number[];
}

/** A corner of a street: x, z, and how far right of its middle. */
type Corner = readonly [number, number, number];
const EMPTY: Corner[] = [];

/** The part of a convex shape on the left of the line from a to b. */
function leftOf(shape: readonly Corner[], ax: number, az: number, bx: number, bz: number): Corner[] {
  const side = ([x, z]: Corner) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
  const kept: Corner[] = [];
  let p = shape[shape.length - 1], sp = side(p);
  for (const q of shape) {
    const sq = side(q);
    if ((sp < 0) !== (sq < 0)) {
      const t = sp / (sp - sq);
      kept.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
    }
    if (sq >= 0) kept.push(q);
    p = q;
    sp = sq;
  }
  return kept.length < 3 ? EMPTY : kept;
}

/** Lays stretches on the ground's triangles, cut along their edges, lifted lift metres. */
export function layRibbons(stretches: readonly Stretch[], x0: number, z0: number, ground: GroundTriangles, lift: number): Ribbons {
  const out: Ribbons = { positions: [], normals: [], indices: [], at: [] };
  for (const { from, to, half } of stretches) {
    const fl: Corner = [...from.left, -half], fr: Corner = [...from.right, half], tl: Corner = [...to.left, -half], tr: Corner = [...to.right, half];
    const x1 = Math.min(fl[0], fr[0], tl[0], tr[0]), x2 = Math.max(fl[0], fr[0], tl[0], tr[0]);
    const z1 = Math.min(fl[1], fr[1], tl[1], tr[1]), z2 = Math.max(fl[1], fr[1], tl[1], tr[1]);
    for (let g = 0; g < ground.length; g += TRIANGLE) {
      const ax = ground[g], az = ground[g + 2];
      let b = g + CORNER, c = b + CORNER;
      if (Math.max(ax, ground[b], ground[c]) <= x1 || Math.min(ax, ground[b], ground[c]) >= x2
        || Math.max(az, ground[b + 2], ground[c + 2]) <= z1 || Math.min(az, ground[b + 2], ground[c + 2]) >= z2) continue;
      let area = (ground[b] - ax) * (ground[c + 2] - az) - (ground[b + 2] - az) * (ground[c] - ax);
      if (area < 0) { [b, c] = [c, b]; area = -area; }
      const bx = ground[b], bz = ground[b + 2], cx = ground[c], cz = ground[c + 2];
      for (const half2 of [[fl, fr, tl], [fr, tr, tl]]) {
        let shape: Corner[] = half2;
        shape = leftOf(shape, ax, az, bx, bz);
        if (shape.length) shape = leftOf(shape, bx, bz, cx, cz);
        if (shape.length) shape = leftOf(shape, cx, cz, ax, az);
        if (!shape.length) continue;
        const first = out.positions.length / 3;
        let turn = 0;
        shape.forEach(([x, z, right], i) => {
          const wb = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / area, wc = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / area, wa = 1 - wb - wc;
          const on = (k: number) => ground[g + k] * wa + ground[b + k] * wb + ground[c + k] * wc;
          out.positions.push(x - x0, on(1) + lift, z - z0);
          out.normals.push(on(3), on(4), on(5));
          out.at.push(right, half);
          const next = shape[(i + 1) % shape.length];
          turn += x * next[1] - next[0] * z;
        });
        // Counter-clockwise from above (x right, z up), Babylon's front; a sharp bend folds some over.
        for (let i = 2; i < shape.length; i++) {
          if (turn > 0) out.indices.push(first, first + i - 1, first + i);
          else out.indices.push(first, first + i, first + i - 1);
        }
      }
    }
  }
  return out;
}
