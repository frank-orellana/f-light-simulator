// Where one of a city's models stands. Some have a stray flat piece at sea level, far under the building, and
// the ground's height that comes with them is off by it: they hung in the air, up to 48 m over their hill.
import type { Model } from './decks.ts';

/** A flat piece this far under all the rest is no part of a building, m. */
const STRAY = 3;
/** A recorded ground is believed until the building's foot is this far from it, m. */
const OFF = 3;
/** A foot no higher over the ground than this is brought down to it, m, unless the building is lower than TIMES as much: a walkway between two others. */
const HOVER = 6, TIMES = 2;
/** Heights nearer than this are one, m. */
const SAME = 0.05;

/** The model without its stray piece, its foot on the ground, and the ground's height (all in its units). ground: as recorded; metre: how long one is in them. */
export function grounded(model: Model, ground: number, metre: number): { model: Model; ground: number } {
  const { points, triangles } = model, heights = (list: Model['triangles']) => list.flat().map((i) => points[i][2]);
  const lowestOf = (list: Model['triangles']) => heights(list).reduce((a, b) => Math.min(a, b), Infinity);
  let kept = triangles, foot = lowestOf(triangles);
  const isFlat = (t: readonly number[]) => t.every((i) => points[i][2] < foot + SAME * metre);
  const rest = triangles.filter((t) => !isFlat(t)), next = lowestOf(rest);
  if (rest.length && next > foot + STRAY * metre) {
    kept = rest;
    foot = next;
    if (Math.abs(foot - ground) > OFF * metre) ground = foot;
  }
  const over = foot - ground, tall = heights(kept).reduce((a, b) => Math.max(a, b), -Infinity) - foot;
  if (over <= SAME * metre || over > HOVER * metre || tall < TIMES * over) return { model: kept === triangles ? model : { points, triangles: kept }, ground };
  return { model: { points: points.map(([x, y, z]) => [x, y, z < foot + SAME * metre ? Math.min(z, ground) : z]), triangles: kept }, ground };
}
