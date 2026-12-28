// Walls with windows for the landmarks made by hand (capitol.ts, whiteHouse.ts): the panes are of their own, of dark
// glass, and lie in openings of the wall, so that nothing flickers through them from afar.
import type { Solid } from './solid.ts';

/** A row of windows: from so high to so high, m, and so wide. */
export interface Row { sill: number; top: number; width: number }
type Place = readonly [north: number, east: number];

/** The wall from one corner to the next, going round anticlockwise as seen from above, as many windows in each row; out: how far in front of that line it is. */
export function wall(from: Place, to: Place, low: number, high: number, bays: number, rows: readonly Row[], out = 0): { wall: Solid[]; panes: Solid[] } {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]), n = (to[0] - from[0]) / length, e = (to[1] - from[1]) / length;
  const face: Solid = { points: [], triangles: [] }, panes: Solid = { points: [], triangles: [] };
  /** Along the wall, up, and out of it. */
  const at = (u: number, y: number, o: number): [number, number, number] => [from[1] + e * u + n * (o + out), y, from[0] + n * u - e * (o + out)];
  const quad = (s: Solid, ...four: [number, number, number][]) => { const k = s.points.length; s.points.push(...four); s.triangles.push([k, k + 1, k + 2], [k, k + 2, k + 3]); };
  const flat = (s: Solid, u0: number, u1: number, y0: number, y1: number) => quad(s, at(u0, y0, 0), at(u1, y0, 0), at(u1, y1, 0), at(u0, y1, 0));
  let y = low;
  for (const { sill, top, width } of bays ? rows : []) {
    flat(face, 0, length, y, sill);
    let u = 0;
    for (let i = 0; i < bays; i++) {
      const middle = (i + 0.5) / bays * length, a = middle - width / 2, b = middle + width / 2;
      flat(face, u, a, sill, top);
      flat(panes, a, b, sill, top);
      u = b;
    }
    flat(face, u, length, sill, top);
    y = top;
  }
  flat(face, 0, length, y, high);
  return { wall: [face], panes: panes.points.length ? [panes] : [] };
}

/** So far to the north and to the east. */
export const moved = ({ points, triangles }: Solid, north: number, east: number): Solid => ({ points: points.map(([x, y, z]) => [x + east, y, z + north]), triangles });
/** Half way round: what went east goes west. */
export const turned = ({ points, triangles }: Solid): Solid => ({ points: points.map(([x, y, z]) => [-x, y, -z]), triangles });
