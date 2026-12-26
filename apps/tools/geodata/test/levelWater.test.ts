import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelSamples, WATER_TOLERANCE, waterWeights } from '../src/place/levelWater.ts';

test('level ground is water; a slope and a lone pair are not', () => {
  // A river of 0.51 m between banks, two samples wide, and one that narrows to a single one.
  const heights = new Float32Array([
    4, 0.51, 0.51, 3, 5,
    5, 0.51, 0.51, 4, 6,
    6, 0.52, 0.51, 5, 7,
    7, 0.51, 6.00, 6, 8,
    8, 0.51, 7.00, 7, 9,
  ]);
  assert.deepEqual([...levelSamples(heights, 5)], [
    0, 1, 1, 0, 0,
    0, 1, 1, 0, 0,
    0, 1, 1, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
  ]);
});

test('water strays by its own tolerance, and never by more than the ground', () => {
  const level = new Uint8Array([0, 1]);
  const [land, water] = waterWeights(level, 3);
  assert.equal(land, 1);
  assert.ok(Math.abs(3 / water - WATER_TOLERANCE) < 1e-6);
  assert.deepEqual([...waterWeights(level, 0.1)], [1, 1]);
});
