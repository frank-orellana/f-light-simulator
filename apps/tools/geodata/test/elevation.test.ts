import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillHoles } from '../src/place/elevation.ts';
import { TILE } from '../src/place/tiles.ts';

const at = (x: number, y: number) => y * TILE + x;

test('fillHoles: a false hole and the low pixels around it take the whole zoom\'s height', () => {
  const heights = new Float32Array(TILE * TILE).fill(190);
  heights[at(10, 10)] = -16633;
  heights[at(11, 10)] = 15;
  heights[at(12, 10)] = 60;
  heights[at(0, 0)] = -81; // at the tile's corner
  heights[at(40, 40)] = 12; // above the sea, but alone
  fillHoles(heights, () => 185);
  assert.deepEqual([[10, 10], [11, 10], [12, 10], [0, 0], [40, 40], [13, 10]].map(([x, y]) => heights[at(x, y)]), [185, 185, 185, 185, 185, 190]);
});

test('fillHoles: real low ground stays: a cliff by a fjord, the sea floor, a valley below the sea', () => {
  const real = Float32Array.from({ length: TILE * TILE }, (_, i) => [5, -8, -300, -90][i % 4]);
  const heights = real.slice();
  fillHoles(heights, (x) => [400, 300, -20, -60][x % 4]);
  assert.deepEqual(heights, real);
});
