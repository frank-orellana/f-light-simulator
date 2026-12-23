import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Terrain } from '../src/terrain.ts';
import { terrainHeight } from '../src/terrain.ts';
import { terrainBlocks } from '../src/terrainMesh.ts';

test('the ground is made in blocks, on the terrain, seen from above', () => {
  const size = 9, count = 6, chunk = 100, f = (x: number, z: number) => 5 * Math.sin(x / 40) + 0.03 * z;
  const terrain: Terrain = {
    count, chunk, step: 0.01,
    chunks: Array.from({ length: count * count }, (_, i) => ({
      size,
      heights: Float32Array.from({ length: size * size }, (_, k) => f((i % count - 3 + (k % size) / 8) * chunk, (Math.floor(i / count) - 3 + Math.floor(k / size) / 8) * chunk)),
    })),
  };
  const blocks = terrainBlocks(terrain);
  assert.equal(blocks.length, 4);
  let area = 0;
  for (const { x, z, positions: p, normals, indices } of blocks) {
    for (let i = 0; i < p.length; i += 3) {
      const below = terrainHeight(terrain, p[i] + x, p[i + 2] + z) - p[i + 1];
      assert.ok(Math.abs(below) < 0.01 || Math.abs(below - 6) < 0.01 || Math.abs(below - 0.04) < 0.01, 'on the ground or a skirt\'s foot');
      assert.ok(normals[i + 1] > 0.5);
    }
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
      area += ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2])) / 2; // skirts have none
    }
  }
  assert.ok(Math.abs(Math.abs(area) - (count * chunk) ** 2) < 1, `${area}`);
});
