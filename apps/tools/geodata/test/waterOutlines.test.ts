import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outlineSpans } from '@f-light/core/map';

const square = (x: number, z: number, half: number) => [x - half, z - half, x + half, z - half, x + half, z + half, x - half, z + half];
const reversed = (ring: number[]) => ring.map((_, i) => ring[ring.length - 2 - 2 * (i >> 1) + (i & 1)]);
const spans = (outlines: number[][], z: number) => {
  const out: number[][] = [];
  outlineSpans(outlines, z, 1, 1, (_, a, b) => out.push([a, b]));
  return out;
};

test('outlineSpans: islands are dry, and shapes that overlap are one water', () => {
  assert.deepEqual(spans([square(0, 0, 10)], 0.5), [[-10, 10]]);
  assert.deepEqual(spans([square(0, 0, 10)], 11), []);
  assert.deepEqual(spans([square(0, 0, 10), reversed(square(0, 0, 4))], 0.5), [[-10, -4], [4, 10]]);
  assert.deepEqual(spans([square(0, 0, 10), square(8, 0, 10)], 0.5), [[-10, 18]]);
});

test('outlineSpans: each line by itself, a slanted side where it is', () => {
  const out: number[][] = [];
  outlineSpans([[0, 0, 10, 0, 0, 10]], 0.5, 2, 6, (i, a, b) => out.push([i, a, b]));
  assert.deepEqual(out, [[0, 0, 9.5], [1, 0, 7.5], [2, 0, 5.5], [3, 0, 3.5], [4, 0, 1.5]]);
});
