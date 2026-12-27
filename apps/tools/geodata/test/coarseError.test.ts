import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coarseError } from '../src/place/worldTerrain.ts';

test('coarseError: a slope is kept by every step; a bump between samples is the gap, times its weight', () => {
  const size = 5, slope = new Float32Array(size * size).map((_, k) => k % size);
  assert.equal(coarseError(slope, size, 2), 0);
  assert.equal(coarseError(slope, size, 4), 0);
  const bump = new Float32Array(size * size);
  bump[1 * size + 1] = 3; // not on the step-2 grid
  assert.equal(coarseError(bump, size, 2), 3);
  const weights = new Float32Array(size * size).fill(1);
  weights[1 * size + 1] = 2;
  assert.equal(coarseError(bump, size, 2, weights), 6);
});
