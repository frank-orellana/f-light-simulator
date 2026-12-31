import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heightInCell, layOnMesh, flattenToMesh, FLAT, rtinFor, squareTo } from '../src/rtin.ts';

/** The height of the mesh at grid point (x, y): from the triangle holding it. */
function meshHeight(heights: Float32Array, size: number, mesh: ReturnType<ReturnType<typeof rtinFor>['mesh']>, x: number, y: number) {
  const { vertices: v, triangles: t } = mesh;
  for (let k = 0; k < t.length; k += 3) {
    const [a, b, c] = [t[k], t[k + 1], t[k + 2]].map((i) => [v[2 * i], v[2 * i + 1]]);
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    const wa = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
    const wb = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
    const wc = 1 - wa - wb;
    if (wa < -1e-9 || wb < -1e-9 || wc < -1e-9) continue;
    const h = (p: number[]) => heights[p[1] * size + p[0]];
    return wa * h(a) + wb * h(b) + wc * h(c);
  }
  throw new Error(`no triangle over ${x}, ${y}`);
}

const hills = (size: number) => {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) heights[y * size + x] = 20 * Math.sin(x / 5) * Math.cos(y / 7) + (x === 9 && y === 20 ? 8 : 0);
  }
  return heights;
};

test('flat ground is two triangles', () => {
  const rtin = rtinFor(33);
  const mesh = rtin.mesh(rtin.errors(new Float32Array(33 * 33).fill(4)), 0.1);
  assert.equal(mesh.triangles.length, 6);
  assert.equal(mesh.vertices.length, 8);
});

test('only grids of 2^k + 1 samples', () => {
  assert.throws(() => rtinFor(30));
});

test('every sample is within the tolerance of the mesh', () => {
  const size = 65, heights = hills(size), rtin = rtinFor(size);
  for (const tolerance of [0.3, 2]) {
    const mesh = rtin.mesh(rtin.errors(heights), tolerance);
    assert.ok(mesh.triangles.length / 3 < (size - 1) ** 2 * 2, 'simpler than the full grid');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        assert.ok(Math.abs(meshHeight(heights, size, mesh, x, y) - heights[y * size + x]) <= tolerance + 1e-4, `${x},${y}`);
      }
    }
  }
});

test('errors for one tolerance give the same mesh there', () => {
  const size = 65, heights = hills(size), rtin = rtinFor(size);
  for (const tolerance of [0.01, 0.3, 2]) assert.deepEqual(rtin.mesh(rtin.errors(heights, tolerance), tolerance), rtin.mesh(rtin.errors(heights), tolerance));
  const weights = Float32Array.from(heights, (_, i) => (i % size < 30 && i % 3 ? 20 : 1)); // some may stray less
  for (const tolerance of [0.3, 2, 8]) assert.deepEqual(rtin.mesh(rtin.errors(heights, tolerance, weights), tolerance), rtin.mesh(rtin.errors(heights, Infinity, weights), tolerance));
});

test('a lone spike is kept', () => {
  const size = 33, heights = new Float32Array(size * size);
  heights[10 * size + 7] = 5;
  const rtin = rtinFor(size);
  const mesh = rtin.mesh(rtin.errors(heights), 0.5);
  const kept = [...Array(mesh.vertices.length / 2).keys()].some((i) => mesh.vertices[2 * i] === 7 && mesh.vertices[2 * i + 1] === 10);
  assert.ok(kept);
});

test('after flattening, the grid is the mesh: meshed again, no error left', () => {
  const size = 65, heights = hills(size);
  const original = heights.slice();
  const mesh = flattenToMesh(heights, size, 1);
  for (let i = 0; i < heights.length; i++) assert.ok(Math.abs(heights[i] - original[i]) <= 1 + 1e-4);
  const rtin = rtinFor(size);
  const again = rtin.mesh(rtin.errors(heights), FLAT);
  assert.ok(again.triangles.length <= mesh.triangles.length);
  for (let y = 0; y < size; y += 3) {
    for (let x = 0; x < size; x += 3) {
      assert.ok(Math.abs(meshHeight(heights, size, again, x, y) - heights[y * size + x]) < 1e-3);
    }
  }
});

test('samples that count more stray less, and their mesh is still the ground', () => {
  const size = 65, heights = hills(size), original = heights.slice();
  // A lake across the middle.
  const lake = (i: number) => Math.abs((i % size) - 30) < 9;
  const weights = Float32Array.from(heights, (_, i) => (lake(i) ? 10 : 1));
  for (let i = 0; i < heights.length; i++) if (lake(i)) heights[i] = original[i] = -4;
  flattenToMesh(heights, size, 3, weights);
  let land = 0;
  for (let i = 0; i < heights.length; i++) {
    const off = Math.abs(heights[i] - original[i]);
    if (lake(i)) assert.ok(off <= 0.3 + 1e-4);
    else land = Math.max(land, off);
  }
  assert.ok(land > 0.3 && land <= 3 + 1e-4);
});

test('square to the surface, a slope strays more up and down than flat ground, and a cliff may move a little to its side', () => {
  const size = 33;
  assert.ok(squareTo(new Float32Array(size * size), size, 4).every((w) => w === 1));
  // Rise over run 0.75 one way: 4/5 of a height's error is its distance, at the edges too.
  for (const w of squareTo(Float32Array.from({ length: size * size }, (_, i) => (i % size) * 3), size, 4)) assert.ok(Math.abs(w - 0.8) < 1e-6);
  // A cliff of 200 m that wavers by a sample or so.
  const cliff = Float32Array.from({ length: size * size }, (_, i) => 200 / (1 + Math.exp(-((i % size) - 16 - Math.sin(Math.floor(i / size))))));
  const rtin = rtinFor(size), count = (weights?: Float32Array) => rtin.mesh(rtin.errors(cliff, 4, weights), 4).triangles.length;
  assert.ok(count(squareTo(cliff, size, 4)) < 0.7 * count());
});

test('the ground between the samples is the triangle drawn there, however large', () => {
  const size = 33, heights = Float32Array.from({ length: size * size }, (_, i) => {
    const x = i % size, y = Math.floor(i / size);
    return x < 14 ? 0.1 * x + 0.2 * y : Math.sin(x * 1.3) * 3 + Math.cos(y * 0.9 + x) * 4; // plain and rough: large triangles and the smallest
  });
  const rtin = rtinFor(size), mesh = rtin.mesh(rtin.errors(heights), 0.5), stood = new Float32Array(heights), { vertices: v, triangles: t } = mesh;
  for (let k = 0; k < t.length; k += 99) layOnMesh(heights, stood, size, mesh, k, k + 99);
  let sizes = 0;
  for (let k = 0; k < t.length; k += 3) {
    const corners = [t[k], t[k + 1], t[k + 2]].map((i) => [v[2 * i], v[2 * i + 1], heights[v[2 * i + 1] * size + v[2 * i]]]);
    sizes |= Math.max(...corners.map((c) => c[0])) - Math.min(...corners.map((c) => c[0]));
    for (const w of [[0.34, 0.33, 0.33], [0.7, 0.2, 0.1], [0.1, 0.65, 0.25], [0.2, 0.15, 0.65], [0.48, 0.47, 0.05]]) {
      const [x, y, h] = [0, 1, 2].map((i) => corners.reduce((sum, c, j) => sum + c[i] * w[j], 0)), col = Math.floor(x), row = Math.floor(y);
      assert.ok(Math.abs(heightInCell(stood, size, col, row, x - col, y - row) - h) < 1e-5, `${x}, ${y}`);
    }
  }
  assert.ok(sizes & 1 && sizes > 7, 'the smallest and large ones');
});
