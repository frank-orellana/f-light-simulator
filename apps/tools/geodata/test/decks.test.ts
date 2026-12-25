import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDecks, type Model } from '../src/place/decks.ts';

type Point = [number, number, number];
/** A road as the city's files have it: a top, edges as deep as told along each side, no underside. ring: anticlockwise from above. */
function slab(ring: [number, number][], top: number, depth: (edge: number) => number): Model {
  const points: Point[] = ring.map(([x, y]) => [x, y, top]), triangles: Model['triangles'] = [];
  for (let i = 2; i < ring.length; i++) triangles.push([0, i - 1, i]);
  ring.forEach(([x, y], i) => {
    const j = (i + 1) % ring.length, n = points.length, d = depth(i);
    points.push([x, y, top - d], [...ring[j], top - d]);
    triangles.push([i, n, n + 1], [i, n + 1, j]);
  });
  return { points, triangles };
}
const both = (a: Model, b: Model): Model => ({ points: [...a.points, ...b.points], triangles: [...a.triangles, ...b.triangles.map((t) => t.map((i) => i + a.points.length) as [number, number, number])] });
const box = (x0: number, x1: number, y0: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Whether z at x, y is inside, as the game has it: the first level face above is a top. */
function inside({ points, triangles }: Model, x: number, y: number, z: number): boolean {
  let least = Infinity, top = false;
  for (const t of triangles) {
    const [a, b, c] = t.map((i) => points[i]), side = (p: readonly number[], q: readonly number[]) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const u = side(b, c), v = side(c, a), w = side(a, b), all = u + v + w;
    if (Math.abs(all) < 1e-9 || Math.min(u, v, w) * Math.sign(all) < 0 || Math.max(u, v, w) * Math.sign(all) < 0) continue;
    const above = (u * a[2] + v * b[2] + w * c[2]) / all - z;
    if (above > 0 && above < least) { least = above; top = all > 0; }
  }
  return top;
}

test('a deck without an underside gets one: free under it, solid in it and in its piers', () => {
  const road = both(slab(box(0, 60, 0, 10), 12, () => 1.6), slab(box(28, 32, 3, 7), 10.4, () => 10.4));
  assert.equal(inside(road, 10, 5, 5), true); // as the file has it
  const closed = closeDecks(road, 1);
  assert.equal(inside(closed, 10, 5, 5), false);
  assert.equal(inside(closed, 10, 5, 11), true);
  assert.equal(inside(closed, 30.1, 5.2, 5), true, 'the pier');
  assert.equal(inside(closed, 30.1, 5.2, 11), true, 'the deck over it');
});

test('an abutment under a deck\'s end stays solid, the rest of the deck is free under it', () => {
  // The deck's side has a corner where its abutment ends, 6 m in.
  const ring: [number, number][] = [[6, 0], [60, 0], [60, 10], [6, 10], [0, 10], [0, 0]];
  const closed = closeDecks(slab(ring, 8, (edge) => (edge < 3 ? 1.5 : 8)), 1);
  assert.equal(inside(closed, 3, 5.1, 4), true);
  assert.equal(inside(closed, 30, 5.1, 4), false);
});

test('a ramp between walls stays as it is, and so does a bridge that has its underside', () => {
  const ramp = slab(box(0, 20, 0, 8), 6, () => 6);
  assert.equal(closeDecks(ramp, 1).triangles.length, ramp.triangles.length);
  const whole = slab(box(0, 60, 0, 10), 12, () => 1.6);
  whole.points.push([0, 0, 10.4], [60, 0, 10.4], [60, 10, 10.4], [0, 10, 10.4]);
  const n = whole.points.length;
  whole.triangles.push([n - 4, n - 2, n - 3], [n - 4, n - 1, n - 2]);
  assert.equal(closeDecks(whole, 1), whole);
});

test('in feet as in metres', () => {
  const road = slab(box(0, 60, 0, 10), 12, () => 1.6), feet = { ...road, points: road.points.map((p) => p.map((v) => v * 3.2808) as Point) };
  assert.equal(closeDecks(feet, 3.2808).triangles.length, closeDecks(road, 1).triangles.length);
});
