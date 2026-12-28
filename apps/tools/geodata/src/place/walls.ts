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

/**
 * What runs along a line of corners, on round to the first unless open: its section goes from below to above, each point so
 * far out of the line, m, and so high. An entablature with its cornice, a balustrade, a balcony's edge.
 */
export function course(line: readonly Place[], section: readonly (readonly [out: number, y: number])[], open = false): Solid {
  const n = line.length, points: Solid['points'] = [], triangles: Solid['triangles'] = [];
  const side = (i: number): Place => { const a = line[(i + n) % n], b = line[(i + 1) % n], d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(a[1] - b[1]) / d, (b[0] - a[0]) / d]; };
  for (let i = 0; i < n; i++) {
    const p = side(open && !i ? 0 : i - 1), q = side(open && i === n - 1 ? i - 1 : i), long = 1 + p[0] * q[0] + p[1] * q[1];
    for (const [out, y] of section) points.push([line[i][1] + out * (p[1] + q[1]) / long, y, line[i][0] + out * (p[0] + q[0]) / long]);
  }
  for (let i = 0; i < n - (open ? 1 : 0); i++) for (let k = 0; k + 1 < section.length; k++) {
    const a = i * section.length + k, b = (i + 1) % n * section.length + k;
    triangles.push([a, b, b + 1], [a, b + 1, a + 1]);
  }
  return { points, triangles };
}

/** What closes a shape without hollows from above, or a ceiling's lower side. */
export const sheet = (ring: readonly Place[], y: number, down = false): Solid => ({
  points: ring.map(([n, e]) => [e, y, n]), triangles: ring.slice(2).map((_, i) => down ? [0, i + 2, i + 1] : [0, i + 1, i + 2]),
});

/** So far to the north and to the east. */
export const moved = ({ points, triangles }: Solid, north: number, east: number): Solid => ({ points: points.map(([x, y, z]) => [x + east, y, z + north]), triangles });
/** Half way round: what went east goes west. */
export const turned = ({ points, triangles }: Solid): Solid => ({ points: points.map(([x, y, z]) => [-x, y, -z]), triangles });
