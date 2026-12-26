import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atTrueHeight, bridgeHeights, type Measured } from '../src/place/bridgeHeights.ts';

const near = (a: number, b: number, by = 0.05) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('a deck moves to where the scan has it, a pier\'s foot stays', () => {
  const at: Measured = [[0, 0, 4, 10], [30, 0, 4, 10], [60, 0, 4, 10]];
  const [deck, tower, beam, foot] = atTrueHeight([[30, 10, 0], [30, 25, 0], [30, 7.5, 0], [30, 0, 0]], at);
  near(deck, 14);
  near(tower, 29);
  near(beam, 11.5);
  near(foot, 0);
});

test('between two measurements the deck goes from one to the other', () => {
  const at: Measured = [[0, 0, 0, 10], [100, 0, -6, 10]];
  const heights = atTrueHeight([0, 25, 50, 75, 100].map((x) => [x, 10, 0] as const), at);
  near(heights[0], 10, 0.1);
  near(heights[2], 7);
  near(heights[4], 4, 0.1);
  for (let i = 1; i < heights.length; i++) assert.ok(heights[i] < heights[i - 1]);
});

test('a lower road beside a higher one keeps its own measurement', () => {
  const at: Measured = [[0, 0, 6, 0], [30, 0, 0, 12]];
  const [low, high] = atTrueHeight([[14, 0, 0], [16, 12, 0]], at);
  assert.ok(low > 5, `${low}`);
  near(high, 12, 0.6);
});

test('the measured bridges are Boston\'s, none by more than twenty metres', () => {
  const all = Object.values(bridgeHeights());
  assert.ok(all.some((b) => b.name === 'Longfellow-Bridge'));
  for (const b of all) for (const [, , off] of b.at) assert.ok(Math.abs(off) < 20);
});
