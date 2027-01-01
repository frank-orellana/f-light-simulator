import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeTerrain, encodeTerrain, flattenToMesh } from '../src/place/simCore.ts';
import { joinEdges, seamSteps, type Ground } from '../src/place/terrainSeams.ts';

const COUNT = 4, CHUNK = 512;
const land = (x: number, z: number) => 6 * Math.sin(x / 90) + 4 * Math.cos(z / 70) + 2 * Math.sin((x + 2 * z) / 31);

/** Chunks of several grids and tolerances beside each other, each with heights a little its own, as from elevation tiles of another zoom. */
const grounds = (height = land): Ground[] => Array.from({ length: COUNT ** 2 }, (_, n) => {
  const [k, tolerance] = ([[7, 0.3], [6, 0.8], [5, 2], [4, 4]] as const)[(n * 7 + (n >> 2)) % 4], size = 2 ** k + 1, spacing = CHUNK / (size - 1);
  const x0 = (n % COUNT - COUNT / 2) * CHUNK, z0 = (Math.floor(n / COUNT) - COUNT / 2) * CHUNK;
  const heights = Float32Array.from({ length: size ** 2 }, (__, i) => height(x0 + (i % size) * spacing, z0 + Math.floor(i / size) * spacing) + 0.02 * k);
  return { size, heights, tolerance, weights: new Float32Array(size ** 2).fill(1) };
});
/** As buildTerrain ends, and the file read back. */
function built(all: Ground[]) {
  const chunks = all.map(({ size, heights, tolerance, weights }) => { flattenToMesh(heights, size, tolerance, weights); return { size, heights }; });
  return decodeTerrain(encodeTerrain(COUNT, CHUNK, chunks).buffer as ArrayBuffer);
}

test('chunks simplified one by one have steps between them; with their edges joined, none that stops a wheel', () => {
  const apart = seamSteps(built(grounds())), all = grounds();
  assert.ok(apart.length === 24 && apart[0].worst > 1, 'without it there are');
  joinEdges(all, COUNT);
  // The file's rounding and the game's: each side a centimetre or two off the same line.
  assert.ok((seamSteps(built(all))[0]?.worst ?? 0) < 0.04);
});

test('joining moves nothing but the edges, and those at the samples of the coarsest grid by no more than its tolerance', () => {
  const all = grounds(), before = all.map(({ heights }) => heights.slice());
  joinEdges(all, COUNT);
  for (const [n, { size, heights, tolerance }] of all.entries()) for (let i = 0; i < size ** 2; i++) {
    const col = i % size, row = (i - col) / size, edge = !col || !row || col === size - 1 || row === size - 1;
    if (!edge) assert.equal(heights[i], before[n][i], 'only the edge is moved');
    else if (size === 17) assert.ok(Math.abs(heights[i] - before[n][i]) <= tolerance + 0.1);
  }
});

test('level ground stays level, in no more triangles', () => {
  const all = grounds(() => 3);
  for (const { heights } of all) heights.fill(3);
  joinEdges(all, COUNT);
  for (const { size, heights, tolerance, weights } of all) assert.equal(flattenToMesh(heights, size, tolerance, weights).triangles.length, 6);
});
