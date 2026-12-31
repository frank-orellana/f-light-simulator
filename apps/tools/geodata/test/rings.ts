// Shapes to test buildings with: outlines one above the other, joined into a solid.
import type { Solid } from '../src/place/solid.ts';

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

/** Half its sides, round a middle. */
export const box = (n: number, e: number, north = 0, east = 0): Ring => [[north - n, east - e], [north - n, east + e], [north + n, east + e], [north + n, east - e]];
