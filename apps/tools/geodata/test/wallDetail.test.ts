import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finerForWalls, wallShare } from '../src/place/terrain.ts';

/** A grid of heights, `size` samples a side, `spacing` metres apart. */
const grid = (size: number, spacing: number, height: (x: number, z: number) => number) =>
  Float32Array.from({ length: size * size }, (_, i) => height((i % size) * spacing, Math.floor(i / size) * spacing));

test('only what is steeper than 41 degrees counts as a wall, whichever way it faces', () => {
  assert.equal(wallShare(grid(9, 8, () => 100), 9, 8), 0);
  assert.equal(wallShare(grid(9, 8, (x) => x * 0.8), 9, 8), 0);
  assert.equal(wallShare(grid(9, 8, (x) => x * 0.95), 9, 8), 1);
  assert.equal(wallShare(grid(9, 8, (_, z) => z * -0.95), 9, 8), 1);
  assert.equal(wallShare(grid(9, 8, (x, z) => (x + z) * 0.7), 9, 8), 1);
});

test('one cliff across flat ground counts for the squares it crosses', () => {
  assert.equal(wallShare(grid(9, 8, (x) => (x > 28 ? 50 : 0)), 9, 8), 1 / 8);
});

test('ground with walls gets one step finer, but not finer than its heights', () => {
  const plain = { k: 5, tolerance: 0.5 };
  assert.deepEqual(finerForWalls(plain, 0.05, 6), { k: 6, tolerance: 0.5 });
  assert.deepEqual(finerForWalls({ k: 4, tolerance: 4 }, 0.05, 6), { k: 5, tolerance: 6 }, 'far away it may stray more');
  assert.deepEqual(finerForWalls(plain, 0.01, 6), plain);
  assert.deepEqual(finerForWalls(plain, 0.5, 5), plain);
});
