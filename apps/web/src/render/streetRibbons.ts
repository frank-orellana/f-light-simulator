// The streets' lines as flat ribbons on the ground, in square tiles. No Babylon here: tested by
// itself (test/streetRibbons.test.ts). Drawn by streets.ts.
import type { Street } from '@f-light/core/streetFile';
import { GroundTriangles, Laid, type GroundPart, type OnGround } from './onGround.ts';
import { ribbonOf, type Cut, type Place, type Stretch } from './ribbon.ts';
import { Seams } from './seams.ts';

/** unpaved: half the width of a dirt road, m. */
export interface StreetStretch extends Stretch { unpaved?: number }
/** No longer stretch, m: each is in one tile. */
const LONGEST = 60;
/** Each point more than 5 cm from the one kept before. */
function withoutShort(points: Street['points']): Place[] {
  const kept: Place[] = [];
  for (const p of points) if (!kept.length || Math.hypot(p[0] - kept[kept.length - 1][0], p[1] - kept[kept.length - 1][1]) > 0.05) kept.push(p);
  return kept;
}

const between = (a: Place, b: Place, t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const cutAt = (from: Cut, to: Cut, t: number): Cut => ({ left: between(from.left, to.left, t), right: between(from.right, to.right, t) });
export const middle = ({ left, right }: Cut): [number, number] => between(left, right, 0.5);

/** The streets on the ground, by the tile of side metres ("i,j") that each stretch's middle is in; not where skip says. */
export function streetTiles(streets: readonly Street[], side: number, skip: (x: number, z: number) => boolean): Map<string, StreetStretch[]> {
  const tiles = new Map<string, StreetStretch[]>();
  for (const { points, width_m, bridge, unpaved } of streets) {
    if (bridge) continue;
    for (const piece of ribbonOf(withoutShort(points), width_m / 2)) {
      const [ax, az] = middle(piece.from), [bx, bz] = middle(piece.to), n = Math.ceil(Math.hypot(bx - ax, bz - az) / LONGEST);
      for (let k = 0; k < n; k++) {
        const from = cutAt(piece.from, piece.to, k / n), to = cutAt(piece.from, piece.to, (k + 1) / n), [x, z] = middle(cutAt(from, to, 0.5));
        if (skip(x, z) || skip(...middle(from)) || skip(...middle(to))) continue;
        const key = `${Math.floor(x / side)},${Math.floor(z / side)}`;
        const tile = tiles.get(key);
        const stretch = unpaved ? { from, to, unpaved: width_m / 2 } : { from, to };
        if (tile) tile.push(stretch);
        else tiles.set(key, [stretch]);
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
const found = new GroundTriangles(new Seams()), laid = new Laid(true);

/** The ground's triangles under the streets of tile i, j, good until the next call; a part of the ground at each step. */
export function* groundUnder(parts: readonly GroundPart[], i: number, j: number, side: number): Generator<undefined, GroundTriangles> {
  found.begin(i * side - OUT, j * side - OUT, (i + 1) * side + OUT, (j + 1) * side + OUT);
  for (const part of parts) if (found.add(part)) yield;
  found.sort();
  yield;
  return found;
}

/**
 * A dirt road's corners have a normal shorter than 1, for the shader to know it by and to soften its edges: this long in its middle,
 * and by so much longer or shorter at its right and left edge. The light goes by a normal's way only.
 */
export const DIRT = { middle: 0.5, edge: 0.25 };

/** The length of a dirt road's normals at a place. */
function dirtLength({ from, to }: StreetStretch, half: number): (x: number, z: number) => number {
  const { left: [ax, az], right } = from, length = (off: number) => DIRT.middle + DIRT.edge * Math.max(-1, Math.min(1, off / half));
  // The wedge outside a bend (ribbon.ts) starts in the road's middle.
  if (Math.hypot(right[0] - ax, right[1] - az) < 1.5 * half) return (x, z) => length(Math.hypot(x - ax, z - az));
  const [cx, cz] = middle(from), [dx, dz] = middle(to), far = Math.hypot(dx - cx, dz - cz) || 1;
  return (x, z) => length(((x - cx) * (dz - cz) - (z - cz) * (dx - cx)) / far);
}

/** Lays stretches on the ground's triangles, cut along their edges, lifted lift metres; positions from (x0, z0). In steps of STEP stretches. */
export function* layRibbons(stretches: readonly StreetStretch[], x0: number, z0: number, ground: GroundTriangles, lift: number): Generator<undefined, OnGround> {
  laid.begin(x0, z0, lift);
  for (const [i, stretch] of stretches.entries()) {
    const { from: { left: fl, right: fr }, to: { left: tl, right: tr }, unpaved } = stretch, first = laid.size;
    laid.triangle(ground, fl[0], fl[1], fr[0], fr[1], tl[0], tl[1]);
    laid.triangle(ground, fr[0], fr[1], tr[0], tr[1], tl[0], tl[1]);
    if (unpaved) laid.lengthen(first, dirtLength(stretch, unpaved));
    if (i % STEP === STEP - 1) yield;
  }
  return laid.take();
}
