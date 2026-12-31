import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Vec3 } from '../../../../packages/core/src/math.ts';
import { withoutHiddenLeaves } from './hiddenLeaves.ts';
import type { Cover } from './treeOutlines.ts';

/** Cards of the test's own, each square and of its own corners, in one mesh. */
const leaves = (cards: Vec3[][]) => ({
  leaf: true, picture: 0, at: cards.flat(), normals: cards.flat(), uv: cards.flatMap((): [number, number][] => [[0, 0], [1, 0], [1, 1], [0, 1]]),
  index: cards.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => 4 * i + k)),
});
/** A card across one axis, so far out and so far to each side. */
const card = (axis: number, out: number, half: number): Vec3[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
  const p = [0, 0, 0];
  p[axis] = out;
  p[(axis + 1) % 3] = a * half;
  p[(axis + 2) % 3] = b * half;
  return p as unknown as Vec3;
});
const box = [0, 1, 2].flatMap((axis) => [card(axis, -1, 1), card(axis, 1, 1)]);
const full: Cover = { width: 4, height: 4, at: () => 255 }, holed: Cover = { ...full, at: (x) => x < 2 ? 255 : 0 };
/** Which of the cards stay. */
const kept = (cards: Vec3[][], cover = full, share?: number) => {
  const { index } = withoutHiddenLeaves([leaves(cards)], () => cover, { share, size: 64 })[0];
  return cards.flatMap((_, i) => index.includes(4 * i) ? [i] : []);
};

test('a card that others hide from every side is left out, the rest stay', () => {
  assert.deepEqual(kept([...box, card(1, 0, 0.5)]), [0, 1, 2, 3, 4, 5]);
});

test('a card behind the empty parts of others is seen, and stays', () => {
  assert.ok(kept([...box, card(1, 0, 0.9)], holed, 0.01).includes(6));
});

test('of cards one behind another some may go, never the last that hides what is behind the tree', () => {
  assert.equal(kept([0, 0.001, 0.002].map((out) => card(1, out, 1)), full, 1).length, 1);
});

test('wood is not touched', () => {
  const wood = { ...leaves([card(1, 0, 0.5)]), leaf: false };
  assert.equal(withoutHiddenLeaves([leaves(box), wood], () => full, { size: 64 })[1].index.length, 6);
});
