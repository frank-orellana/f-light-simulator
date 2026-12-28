// What the landmarks made by hand are built of, besides rings (rings.ts): blocks, stairs, and the parts of
// one building, counted from one place. For those that washingtonModels.ts has by hand.
import type { CityPart } from './cityTiles.ts';
import { box, joined, stack } from './rings.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';

/** The height of a step, about, m. */
export const STEP = 0.152;

/** A block: half its sides, and its middle. */
export const block = (low: number, high: number, n: number, e: number, north = 0, east = 0) => stack([{ y: low, ring: box(n, e, north, east) }, { y: high, ring: box(n, e, north, east) }]);

/** Between these two places, not round a middle. */
export const between = (low: number, high: number, n0: number, n1: number, e0: number, e1: number) => block(low, high, (n1 - n0) / 2, (e1 - e0) / 2, (n0 + n1) / 2, (e0 + e1) / 2);

/** Steps down to the east, each about so high: what is stepped on and what is between, no more; its sides and foot are in what it stands beside and on. */
export function flight(from: number, to: number, east: number, end: number, half: number, step = STEP): Solid {
  const steps = Math.round((from - to) / step), points: Solid['points'] = [], triangles: Solid['triangles'] = [];
  const quad = (a: [number, number], b: [number, number]) => {
    const n = points.length;
    points.push([a[0], a[1], -half], [b[0], b[1], -half], [b[0], b[1], half], [a[0], a[1], half]);
    triangles.push([n, n + 1, n + 2], [n, n + 2, n + 3]);
  };
  for (let i = 0; i < steps; i++) {
    const y = from - (from - to) * i / steps, down = from - (from - to) * (i + 1) / steps, e = east + (end - east) * i / steps, next = east + (end - east) * (i + 1) / steps;
    quad([e, y], [next, y]);
    quad([next, y], [next, down]);
  }
  return { points, triangles };
}

type Colour = [number, number, number];
/**
 * Makes the parts of a building that stands so far east of a place, m, its heights counted from so far below that. Every
 * part shows whole on all graphics levels; foot is how far down their walls go. far: the shape for far away; clears: see CityPart.
 */
export const partsAt = (centre: GeoPoint, east: number, up: number, foot: number) =>
  (lot: number, solids: readonly Solid[], wall: Colour, roof: Colour, { far, clears }: { far?: readonly Solid[]; clears?: [number, number][] } = {}): CityPart => {
    const placed = (list: readonly Solid[]): Solid => { const { points, triangles } = joined(list); return { points: points.map(([x, y, z]) => [x + east, y + up, z]), triangles }; };
    return { solid: placed(solids), far: far && placed(far), centre, lot, look: () => ({ facade: 'plain', wall, roof }), whole: true, foot, clears: clears?.map(([x, z]) => [x + east, z]) };
  };
