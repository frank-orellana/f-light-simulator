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

test('only edges that do not fit have a skirt, seen from outside its chunk', () => {
  const count = 2, chunk = 100, bumpy = (size: number) => ({ size, heights: Float32Array.from({ length: size * size }, (_, k) => (k * 7919) % 5) });
  const flat = { size: 3, heights: new Float32Array(9) };
  /** Per triangle that stands upright: its middle, and the way it is seen from. */
  const skirts = (chunks: Terrain['chunks']) => {
    const [{ positions: p, indices }] = terrainBlocks({ count, chunk, step: 0.01, chunks }), out: { x: number; z: number; nx: number; nz: number }[] = [];
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((d) => p[3 * indices[t + k] + d]));
      const v = b.map((w, d) => w - a[d]), u = c.map((w, d) => w - a[d]); // the way that the game draws them from
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (Math.abs(n[1]) < 1e-6) out.push({ x: (a[0] + b[0] + c[0]) / 3 + 200, z: (a[2] + b[2] + c[2]) / 3 + 200, nx: n[0], nz: n[2] });
      else assert.ok(n[1] > 0, 'the ground is seen from above');
    }
    return out;
  };
  const middle = (s: { x: number; z: number }) => Math.abs(s.x - 100) < 1 && s.z > 1 && s.z < 199 || Math.abs(s.z - 100) < 1 && s.x > 1 && s.x < 199;
  const even = skirts([flat, flat, flat, flat]);
  assert.equal(even.filter(middle).length, 0);
  assert.equal(even.length, 16, 'two triangles for each of the eight outer edges');
  for (const s of even) assert.ok(s.nx * (s.x - 100) + s.nz * (s.z - 100) > 0, 'seen from outside');
  const uneven = skirts([bumpy(9), flat, flat, flat]).filter(middle);
  assert.ok(uneven.some((s) => s.nx > 0) && uneven.some((s) => s.nx < 0), 'from both chunks where they do not fit');
});
