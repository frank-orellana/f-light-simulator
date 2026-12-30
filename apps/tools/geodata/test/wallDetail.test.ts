import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellAt, finerForWalls, wallShare } from '../src/place/terrain.ts';
import { cellMean } from '../src/place/usgsFine.ts';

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
  assert.deepEqual(finerForWalls({ k: 4, tolerance: 4 }, 0.05, 6), { k: 5, tolerance: 8 }, 'far away it may stray more');
  assert.deepEqual(finerForWalls(plain, 0.01, 6), plain);
  assert.deepEqual(finerForWalls(plain, 0.5, 5), plain);
});

test('chunks that meet take the same height on their shared edge, whichever is finer', () => {
  const rows = [[8, 16, 32], [16, 4, 8]], side = 512, spacingOf = (ci: number, cj: number) => rows[Math.min(cj, 1)][ci];
  const cell = (x: number, z: number) => cellAt(spacingOf, 3, x, z);
  /** A cliff of 100 m askew, and the height that a chunk writes at a spot of the ground. */
  const cliff = (x: number, z: number) => (x + 0.3 * z > 600 ? 100 : 0), height = (x: number, z: number) => cellMean(cliff, x, z, cell(x, z))!;
  const chunk = (ci: number, cj: number) => {
    const n = side / spacingOf(ci, cj) + 1, step = side / (n - 1), at = new Map<string, number>();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) at.set(`${ci * side + i * step},${cj * side + j * step}`, height(ci * side + i * step, cj * side + j * step));
    return at;
  };
  for (const [one, other, spots] of [[chunk(0, 0), chunk(1, 0), 33], [chunk(1, 0), chunk(1, 1), 33], [chunk(0, 1), chunk(1, 1), 33]] as const) {
    const shared = [...one.keys()].filter((spot) => other.has(spot));
    assert.equal(shared.length, spots);
    for (const spot of shared) assert.equal(one.get(spot), other.get(spot), spot);
  }
  assert.equal(cell(256, 256), 8, 'inside a chunk its own');
  assert.equal(cell(512, 256), 16, 'on an edge the wider of the two');
  assert.equal(cell(512, 512), 16, 'on a corner the widest of the four');
  assert.equal(cell(1024, 512), 32);
  assert.equal(cell(-8, 0), 8, 'past the terrain the nearest chunk\'s');
});

test('a spot beside a cliff is the mean of its square, not its top or foot by chance', () => {
  const cliff = (e: number) => (e > 0 ? 100 : 0);
  assert.equal(cellMean(cliff, 0, 0, 8), 50);
  assert.equal(cellMean(cliff, 2, 0, 8), 75);
  assert.equal(cellMean(cliff, 6, 0, 8), 100);
  assert.equal(cellMean((e) => e * 0.5, 7, 3, 16), 3.5, 'an even slope stays');
  assert.equal(cellMean((e) => (e > 0 ? undefined : 20), 0, 0, 8), 20, 'only what is known');
  assert.equal(cellMean((e) => (e > 0 ? undefined : 20), 3, 0, 8), undefined);
});
