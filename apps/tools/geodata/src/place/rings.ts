// The shapes that buildings made by hand are put together from (loganTower.ts, lincolnMemorial.ts):
// outlines one above the other, joined into a solid.
import type { Solid } from './solid.ts';

/** Its corners, m: how far north and how far east, going round anticlockwise as seen from above. */
export type Ring = [number, number][];
export interface Level { y: number; ring: Ring }

/** A solid of outlines one above the other, each with as many corners. floor: false: without what closes its foot, where another part hides that. Its top is always closed: what has no roof is not solid (core citySolids.ts). */
export function stack(levels: readonly Level[], { floor = true } = {}): Solid {
  const n = levels[0].ring.length, triangles: Solid['triangles'] = [];
  const points = levels.flatMap(({ y, ring }) => ring.map(([u, v]): [number, number, number] => [v, y, u]));
  for (let r = 0; r + 1 < levels.length; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + (i + 1) % n;
    triangles.push([a, b, b + n], [a, b + n, a + n]);
  }
  const top = (levels.length - 1) * n;
  for (let i = 1; i + 1 < n; i++) triangles.push([top, top + i, top + i + 1], ...(floor ? [[0, i + 1, i] as [number, number, number]] : []));
  return { points, triangles };
}

export const circle = (r: number, n: number, north = 0, east = 0): Ring => Array.from({ length: n }, (_, i) => [north + r * Math.sin(i / n * 2 * Math.PI), east + r * Math.cos(i / n * 2 * Math.PI)]);
/** Half its sides, round a middle. */
export const box = (n: number, e: number, north = 0, east = 0): Ring => [[north - n, east - e], [north - n, east + e], [north + n, east + e], [north + n, east - e]];

/** Several as one. */
export function joined(solids: readonly Solid[]): Solid {
  const points: Solid['points'] = [], triangles: Solid['triangles'] = [];
  for (const s of solids) {
    const from = points.length;
    points.push(...s.points);
    triangles.push(...s.triangles.map(([a, b, c]): [number, number, number] => [a + from, b + from, c + from]));
  }
  return { points, triangles };
}
