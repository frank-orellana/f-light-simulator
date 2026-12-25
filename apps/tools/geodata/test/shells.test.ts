import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Model } from '../src/place/decks.ts';
import { turnShells } from '../src/place/shells.ts';

/** A box, its faces anticlockwise from outside; from: its first corner's number. */
function box([x0, x1]: [number, number], [z0, z1]: [number, number]): Model {
  const points = [z0, z1].flatMap((z) => [[x0, 0, z], [x1, 0, z], [x1, 10, z], [x0, 10, z]] as [number, number, number][]);
  const triangles = [[4, 5, 6, 7], [3, 2, 1, 0], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]] as [number, number, number][]);
  return { points, triangles };
}
const inOut = (m: Model): Model => ({ ...m, triangles: m.triangles.map(([a, b, c]) => [a, c, b]) });
const both = (a: Model, b: Model): Model => ({ points: [...a.points, ...b.points], triangles: [...a.triangles, ...b.triangles.map((t) => t.map((i) => i + a.points.length) as [number, number, number])] });

test('a deck that is inside out is turned, the one beside it left as it is', () => {
  const good = box([0, 20], [10, 12]), bad = box([30, 50], [10, 12]);
  assert.deepEqual(turnShells(both(good, inOut(bad)), 1), both(good, bad));
  const fine = both(good, bad);
  assert.equal(turnShells(fine, 1), fine);
});

test('a hall without a roof, its floor and walls only, is the right way round', () => {
  const hall = box([0, 20], [0, 8]), open = { ...hall, triangles: hall.triangles.slice(2) };
  assert.equal(turnShells(open, 1), open);
});
