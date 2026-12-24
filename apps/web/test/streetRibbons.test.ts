import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Street } from '@f-light/core/streetFile';
import { groundUnder, layRibbons, streetTiles, type GroundPart, type Stretch } from '../src/render/streetRibbons.ts';

const street = (points: [number, number][], more: Partial<Street> = {}): Street => ({ kind: 'minor', width_m: 8, points, ...more });
const nowhere = () => false;

/** Ground of cells metres a side, two triangles each, from (-200, -200) to (200, 200). */
function ground(height: (x: number, z: number) => number, cell: number): GroundPart {
  const n = 400 / cell, positions: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = i * cell - 200, z = j * cell - 200;
    positions.push(x, height(x, z), z);
    normals.push(0, 1, 0);
    if (i < n && j < n) { const k = j * (n + 1) + i; indices.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1); }
  }
  return { x: 0, z: 0, positions, normals, indices };
}
const lay = (tiles: Map<string, Stretch[]>, part: GroundPart, lift = 0) =>
  [...tiles].map(([key, list]) => layRibbons(list, 0, 0, groundUnder([part], tiles, 125)(key), lift));
/** The area of its triangles from above, m2: negative for one that faces down. */
function areas({ positions: p, indices }: { positions: number[]; indices: number[] }) {
  return Array.from({ length: indices.length / 3 }, (_, t) => {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[3 * t + k]);
    return ((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a])) / 2;
  });
}

test('a straight street on flat ground faces up, whole, at its height and with its edges known', () => {
  const tiles = streetTiles([street([[10, 10], [10, 50]])], 125, nowhere);
  assert.deepEqual([...tiles.keys()], ['0,0']);
  const [ribbons] = lay(tiles, ground(() => 3, 400), 0.02);
  const { positions, normals, at } = ribbons, all = areas(ribbons);
  assert.ok(all.every((area) => area > 0)); // counter-clockwise from above: Babylon draws no other side
  assert.ok(Math.abs(all.reduce((a, b) => a + b) - 8 * 40) < 1e-6);
  for (let i = 0; i < at.length / 2; i++) {
    assert.ok(Math.abs(positions[3 * i + 1] - 3.02) < 1e-9 && normals[3 * i + 1] > 0.999);
    assert.ok(Math.abs(at[2 * i] - (positions[3 * i] - 10)) < 1e-9 && at[2 * i + 1] === 4);
  }
});

test('a street lies on the ground as drawn: on the triangles, not on what they stand for', () => {
  const height = (x: number, z: number) => 2 * Math.sin(z / 12) + x * 0.05, cell = 20;
  // The drawn height: across the triangle of its cell.
  const drawn = (x: number, z: number) => {
    const i = Math.floor(x / cell) * cell, j = Math.floor(z / cell) * cell, u = (x - i) / cell, v = (z - j) / cell;
    const [a, b, c, d] = [height(i, j), height(i + cell, j), height(i, j + cell), height(i + cell, j + cell)];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  const [ribbons] = lay(streetTiles([street([[20, 5], [37, 60]])], 125, nowhere), ground(height, cell));
  const { positions: p, indices } = ribbons;
  assert.ok(indices.length > 12);
  for (let t = 0; t < indices.length; t += 3) {
    const [x, y, z] = [0, 1, 2].map((axis) => (p[3 * indices[t] + axis] + p[3 * indices[t + 1] + axis] + p[3 * indices[t + 2] + axis]) / 3);
    assert.ok(Math.abs(y - drawn(x, z)) < 1e-6, `off by ${y - drawn(x, z)} at ${x}, ${z}`);
  }
});

test('stretches meet at bends and tile edges; bridges and paving are left out', () => {
  const tiles = streetTiles([street([[40, 10], [160, 10], [160, 90]]), street([[0, 0], [50, 0]], { bridge: true })], 125, nowhere);
  const all = [...tiles.values()].flat();
  assert.ok(tiles.size > 1);
  for (let i = 1; i < all.length; i++) assert.deepEqual(all[i].from, all[i - 1].to);
  assert.equal(streetTiles([street([[100, 10], [160, 10]])], 125, (x) => x > 120).size, 0);
});

test('a line that turns straight back or repeats a point is drawn without gaps in its numbers', () => {
  const tiles = streetTiles([street([[0, 0], [0, 0], [0, 30], [0, 0]])], 125, nowhere);
  for (const ribbons of lay(tiles, ground(() => 0, 50))) {
    for (const n of [...ribbons.positions, ...ribbons.at]) assert.ok(Number.isFinite(n));
    assert.ok(areas(ribbons).every((area) => area >= 0));
  }
});
