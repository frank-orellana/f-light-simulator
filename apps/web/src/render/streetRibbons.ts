// The streets' lines as flat ribbons on the ground, in square tiles. No Babylon here: tested by
// itself (test/streetRibbons.test.ts). Drawn by streets.ts.
import type { Street } from '@f-light/core/streetFile';
import { GroundTriangles, Laid, type GroundPart, type OnGround } from './onGround.ts';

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

/** A tile's streets reach out of it by half a stretch, and half their width, m. */
export const OUT = LONGEST / 2 + 15;

/** So many stretches are laid at a time, for a slow phone to keep to its frame. */
const STEP = 16;

/** Written over by each square, one at a time: thousands are in a long flight. */
const found = new GroundTriangles(), laid = new Laid(true);

/** The ground's triangles under the streets of tile i, j, good until the next call; a part of the ground at each step. */
export function* groundUnder(parts: readonly GroundPart[], i: number, j: number, side: number): Generator<undefined, GroundTriangles> {
  found.begin(i * side - OUT, j * side - OUT, (i + 1) * side + OUT, (j + 1) * side + OUT);
  for (const part of parts) if (found.add(part)) yield;
  found.sort();
  yield;
  return found;
}

/** Lays stretches on the ground's triangles, cut along their edges, lifted lift metres; positions from (x0, z0). In steps of STEP stretches. */
export function* layRibbons(stretches: readonly Stretch[], x0: number, z0: number, ground: GroundTriangles, lift: number): Generator<undefined, OnGround> {
  laid.begin(x0, z0, lift);
  for (const [i, { from: { left: fl, right: fr }, to: { left: tl, right: tr } }] of stretches.entries()) {
    laid.triangle(ground, fl[0], fl[1], fr[0], fr[1], tl[0], tl[1]);
    laid.triangle(ground, fr[0], fr[1], tr[0], tr[1], tl[0], tl[1]);
    if (i % STEP === STEP - 1) yield;
  }
  return laid.take();
}
