import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atTrueHeight, bridgeHeights, legsDown, type Measured } from '../src/place/bridgeHeights.ts';

const near = (a: number, b: number, by = 0.05) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

/** The heights of corners alone. */
const heightsOf = (points: readonly (readonly [number, number, number])[], at: Measured) => atTrueHeight(points, [], at).heights;

test('a deck moves to where the scan has it, a pier\'s foot stays', () => {
  const at: Measured = [[0, 0, 4, 10], [30, 0, 4, 10], [60, 0, 4, 10]];
  const [deck, tower, beam, foot] = heightsOf([[30, 10, 0], [30, 25, 0], [30, 7.5, 0], [30, 0, 0]], at);
  near(deck, 14);
  near(tower, 29);
  near(beam, 11.5);
  near(foot, 0);
});

test('between two measurements the deck goes from one to the other', () => {
  const at: Measured = [[0, 0, 0, 10], [100, 0, -6, 10]];
  const heights = heightsOf([0, 25, 50, 75, 100].map((x) => [x, 10, 0] as const), at);
  near(heights[0], 10, 0.1);
  near(heights[2], 7);
  near(heights[4], 4, 0.1);
  for (let i = 1; i < heights.length; i++) assert.ok(heights[i] < heights[i - 1]);
});

test('a lower road beside a higher one keeps its own measurement', () => {
  const at: Measured = [[0, 0, 6, 0], [30, 0, 0, 12]];
  const [low, high] = heightsOf([[14, 0, 0], [16, 12, 0]], at);
  assert.ok(low > 5, `${low}`);
  near(high, 12, 0.6);
});

test('a road under another moves with it, only the pier under both is stretched', () => {
  const at: Measured = [[0, 0, 8, 40], [60, 0, 8, 40]];
  const [upper, lower, beam, foot] = heightsOf([[30, 40, 0], [30, 27, 0], [30, 24, 0], [60, 0, 0]], at);
  near(upper, 48);
  near(lower, 35);
  near(beam, 32);
  near(foot, 0);
});

test('one long slab bends where the scan has it higher in its middle', () => {
  const at: Measured = [[-150, 0, 0, 20], [-75, 0, 6, 20], [0, 0, 12, 20], [75, 0, 6, 20], [150, 0, 0, 20]];
  const slab = [[-150, 20, -5], [150, 20, -5], [150, 20, 5], [-150, 20, 5]] as const, sides = [[0, 1, 2], [0, 2, 3]] as const;
  const { heights, triangles, added } = atTrueHeight(slab, sides, at), points: (readonly number[])[] = [...slab];
  for (const [a, b, share] of added) points.push(points[a].map((v, k) => v + (points[b][k] - v) * share));
  const middle = heights.filter((_, i) => Math.abs(points[i][0]) < 1);
  assert.ok(middle.length >= 2);
  for (const y of middle) near(y, 32, 0.5);
  // As large as before and turned the same way.
  const areas = triangles.map(([a, b, c]) => ((points[b][0] - points[a][0]) * (points[c][2] - points[a][2]) - (points[c][0] - points[a][0]) * (points[b][2] - points[a][2])) / 2);
  near(areas.reduce((sum, area) => sum + area, 0), 3000, 1e-6);
  assert.ok(areas.every((area) => area > 0));
  assert.equal(atTrueHeight(slab, sides, [[0, 0, 3, 20]]).triangles.length, 2, 'a deck that is only too low is not cut');
});

test('a bridge is cut at the same places however its corners are numbered', () => {
  const at: Measured = [[-150, 0, 0, 20], [-75, 0, 6, 20], [0, 0, 12, 20], [75, 0, 6, 20], [150, 0, 0, 20]];
  // One end is farther from the middle, so that along the bridge is the same way each time.
  const slab = [[-155, 20, -5], [150, 20, -5], [150, 20, 5], [-155, 20, 5]] as const;
  const cutsOf = (order: number[]) => {
    const points = order.map((i) => slab[i]), n = (i: number) => order.indexOf(i);
    const { triangles, added } = atTrueHeight(points, [[n(0), n(1), n(2)], [n(0), n(2), n(3)]], at), all: (readonly number[])[] = [...points];
    for (const [a, b, share] of added) all.push(all[a].map((v, k) => v + (all[b][k] - v) * share));
    return { triangles: triangles.length, at: [...new Set(all.slice(4).map((p) => Math.round(p[0])))].sort((a, b) => a - b) };
  };
  const others = (left: number[]): number[][] => (left.length ? left.flatMap((i) => others(left.filter((j) => j !== i)).map((rest) => [i, ...rest])) : [[]]);
  const first = cutsOf([0, 1, 2, 3]);
  assert.ok(first.at.length >= 3, `${first.at.length} cuts`);
  for (const order of others([0, 1, 2, 3])) assert.deepEqual(cutsOf(order), first, `corners in the order ${order.join(', ')}`);
});

test('a leg that ends in the air goes on down, a beam between two legs does not', () => {
  /** A closed block, its triangles wound as the game's. */
  const block = (x0: number, x1: number, y0: number, y1: number, from: number) => ({
    points: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [k & 1 ? x1 : x0, k & 2 ? y1 : y0, k & 4 ? 2 : -2] as const),
    triangles: [[0, 4, 1], [1, 4, 5], [2, 3, 6], [3, 7, 6], [0, 1, 2], [1, 3, 2], [4, 6, 5], [5, 6, 7], [0, 2, 4], [2, 6, 4], [1, 5, 3], [3, 5, 7]].map((t) => t.map((i) => i + from) as unknown as readonly [number, number, number]),
  });
  const leg = block(-1, 1, 5, 40, 0), beam = block(61, 79, 20, 35, 8), legs = [block(59, 61, 0, 40, 16), block(79, 81, 0, 40, 24)], all = [leg, beam, ...legs];
  const heights = legsDown(all.flatMap((b) => b.points), all.flatMap((b) => b.triangles));
  assert.deepEqual([...new Set(heights.slice(0, 8))].sort((a, b) => a - b), [0, 40]);
  assert.deepEqual([...new Set(heights.slice(8, 16))].sort((a, b) => a - b), [20, 35]);
});

test('the measured bridges are Boston\'s, none by more than twenty metres', () => {
  const all = Object.values(bridgeHeights());
  assert.ok(all.some((b) => b.name === 'Longfellow-Bridge'));
  for (const b of all) for (const [, , off] of b.at) assert.ok(Math.abs(off) < 20);
});
