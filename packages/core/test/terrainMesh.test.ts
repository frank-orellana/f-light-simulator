import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { Terrain } from '../src/terrain.ts';
import { terrainHeight } from '../src/terrain.ts';
import { farBlock, terrainBlocks } from '../src/terrainMesh.ts';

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
  assert.equal(blocks.length, 9);
  let area = 0;
  for (const { x, z, positions: p, normals, indices } of blocks) {
    for (let i = 0; i < p.length; i += 3) {
      const below = terrainHeight(terrain, p[i] + x, p[i + 2] + z) - p[i + 1];
      assert.ok(Math.abs(below) < 0.01 || Math.abs(below - 6) < 0.01 || Math.abs(below - 0.04) < 0.01, 'on the ground or a skirt\'s foot');
      assert.ok(normals[i + 1] > 0.25);
    }
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
      area += ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2])) / 2; // skirts have none
      // The game tells a skirt by its corners' short normals, and sets it back as far as the ground (groundOffset.ts).
      const upright = Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a])) < 1e-3;
      for (const q of [a, b, c]) assert.ok(Math.abs(Math.hypot(normals[q], normals[q + 1], normals[q + 2]) - (upright ? 0.5 : 1)) < 1e-4, 'only a skirt is marked, all of it');
    }
  }
  assert.ok(Math.abs(Math.abs(area) - (count * chunk) ** 2) < 1, `${area}`);
});

test("the physics' ground is the one drawn, everywhere: on plains meshed wide, on rough ground and on cliffs", () => {
  const size = 33, count = 2, chunk = 128, step = 0.01;
  const shape = (x: number, z: number) => (x < -40 ? 0.02 * x : x < 20 ? 0.015 * Math.sin(x * 1.7 + z) : 3 * Math.sin(x / 5) * Math.cos(z / 7) + (z > 30 ? 40 : 0));
  const heights = (i: number) => Float32Array.from({ length: size * size }, (_, k) => Math.round(shape((i % count - 1 + (k % size) / 32) * chunk, (Math.floor(i / count) - 1 + Math.floor(k / size) / 32) * chunk) / step) * step);
  const terrain: Terrain = { count, chunk, step, chunks: Array.from({ length: count * count }, (_, i) => ({ size, heights: heights(i) })) };
  let looked = 0;
  for (const { x, z, positions: p, indices } of terrainBlocks(terrain)) for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]);
    if (Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a])) < 1e-3) continue; // a skirt
    for (const w of [[0.34, 0.33, 0.33], [0.7, 0.2, 0.1], [0.1, 0.65, 0.25], [0.48, 0.05, 0.47]]) {
      const [px, py, pz] = [0, 1, 2].map((d) => p[a + d] * w[0] + p[b + d] * w[1] + p[c + d] * w[2]);
      assert.ok(Math.abs(terrainHeight(terrain, px + x, pz + z) - py) < 1e-4, `${px + x}, ${pz + z}`);
      looked++;
    }
  }
  assert.ok(looked > 4000);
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
      if (Math.abs(n[1]) < 1e-6) out.push({ x: (a[0] + b[0] + c[0]) / 3 + 100, z: (a[2] + b[2] + c[2]) / 3 + 100, nx: n[0], nz: n[2] });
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

test('on a cliff a skirt reaches down to a neighbour of another grid', () => {
  const flat = { size: 3, heights: new Float32Array(9) }, count = 2, chunk = 100;
  // A fine chunk in the south-west with a spire of 40 m on its east side, between the coarse neighbour's points.
  const spire = { size: 9, heights: Float32Array.from({ length: 81 }, (_, k) => (k === 2 * 9 + 8 ? 40 : 0)) };
  const [{ positions: p }] = terrainBlocks({ count, chunk, step: 0.01, chunks: [spire, flat, flat, flat] });
  const under: number[] = [];
  for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]) < 1e-3 && Math.abs(p[i + 2] + 75) < 1e-3) under.push(p[i + 1]);
  assert.ok(under.includes(40) && Math.min(...under) < 0, `no gap under the spire: ${under}`);
  assert.ok(Math.min(...p.filter((_, i) => i % 3 === 1)) >= -48, 'no deeper than it needs');
});

test('far away, no gap opens on a cliff between two blocks, nor beside the next coarser version', () => {
  const size = 65, count = 4, chunk = 256, step = chunk / (size - 1);
  // A rough wall 150 m high that runs across the seam between the blocks, x = 0.
  const f = (x: number, z: number) => 150 * Math.min(1, Math.max(0, (z + 128 + 12 * Math.sin(x / 9)) / 25)) + 6 * Math.sin(x / 5) * Math.sin(z / 4);
  const at = (c: number, k: number) => (c - 2) * chunk + k * step;
  const terrain: Terrain = {
    count, chunk, step: 0.01,
    chunks: Array.from({ length: count * count }, (_, i) => ({
      size, heights: Float32Array.from({ length: size * size }, (_, k) => f(at(i % count, k % size), at(Math.floor(i / count), Math.floor(k / size)))),
    })),
  };
  const far = (i: number) => {
    const making = farBlock(terrain, i);
    let next = making.next();
    while (!next.done) next = making.next();
    return next.value;
  };
  /** The seam's skirts in one version: from z to z, the ground at both, and how deep. */
  const seam = ({ positions: p, indices, versions }: ReturnType<typeof far>, version: number, x: number) => {
    const out: { from: number; to: number; y0: number; y1: number; deep: number }[] = [], { start, count: n } = versions[version];
    for (let t = start; t < start + n; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]);
      if (p[a] !== x || p[b] !== x || p[c] !== x || p[a + 2] !== p[b + 2]) continue; // each skirt's first triangle: top, foot, the other top
      const [s, e] = p[a + 2] < p[c + 2] ? [a, c] : [c, a];
      out.push({ from: p[s + 2], to: p[e + 2], y0: p[s + 1], y1: p[e + 1], deep: p[a + 1] - p[b + 1] });
    }
    return (z: number) => {
      const s = out.find(({ from, to }) => from <= z && z <= to);
      assert.ok(s, `a skirt at ${z}`);
      const y = s.y0 + (s.y1 - s.y0) * (z - s.from) / (s.to - s.from);
      return { y, foot: y - s.deep };
    };
  };
  const west = far(0), east = far(1);
  for (const [w, e] of [[0, 0], [1, 1], [2, 2], [0, 1], [1, 0], [1, 2], [2, 1]]) {
    const a = seam(west, w, chunk), b = seam(east, e, -chunk);
    for (let z = 0.5 - chunk; z < chunk; z++) {
      const [high, low] = [a(z), b(z)].sort((p, q) => q.y - p.y);
      assert.ok(high.foot <= low.y, `versions ${w} and ${e}: sky from ${high.foot} to ${low.y} at ${z}`);
    }
  }
});

test('far away the ground takes fewer triangles, off by no more than it says, and the shore stays where it is', () => {
  const size = 65, count = 2, chunk = 512, step = chunk / (size - 1);
  // Hills in the west, falling to a flat shore 1.5 m high, and the sea east of it.
  const f = (x: number, z: number) => (x > 300 ? 0 : x > -100 ? 1.5 : 1.5 + (-100 - x) * 0.05 + 6 * (1 - Math.cos((x + 100) / 60)) + 2 * Math.sin(z / 30) ** 2);
  const at = (c: number, k: number) => (c - 1) * chunk + k * step;
  const terrain: Terrain = {
    count, chunk, step: 0.01,
    chunks: Array.from({ length: count * count }, (_, i) => ({
      size, heights: Float32Array.from({ length: size * size }, (_, k) => f(at(i % count, k % size), at(Math.floor(i / count), Math.floor(k / size)))),
    })),
  };
  const [exact] = terrainBlocks(terrain), making = farBlock(terrain, 0);
  let next = making.next();
  while (!next.done) next = making.next();
  const { positions: p, indices, versions } = next.value;
  let before = 0;
  for (const { error, start, count: n } of versions) {
    assert.ok(n > before && n < exact.indices.length, `${n} of ${exact.indices.length}`);
    before = n;
    let area = 0;
    for (let t = start; t < start + n; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((d) => p[3 * indices[t + k] + d]));
      const twice = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (Math.abs(twice) < 1e-6) continue; // a skirt
      area += Math.abs(twice) / 2;
      const [x, y, z] = [0, 1, 2].map((d) => (a[d] + b[d] + c[d]) / 3), h = terrainHeight(terrain, x, z);
      assert.ok(Math.abs(y - h) <= error + 0.05, `${y - h} off`);
      if (h > 0.1) assert.ok(y > 0.05, 'no land under the sea');
    }
    assert.ok(Math.abs(area - (count * chunk) ** 2) < 10, `${area}`);
  }
});

test('blocks worked out at once, after others or after one left halfway are what they are alone', () => {
  // Chunks of two grids, rough enough for more edges, corners and triangles than the lists have room for at first.
  const count = 4, chunk = 512, rough = (size: number, n: number) => ({ size, heights: Float32Array.from({ length: size * size }, (_, k) => 40 + 30 * Math.sin(k * 12.9898 + n) + (k % 7)) });
  const terrain = (): Terrain => ({ count, chunk, step: 0.01, chunks: Array.from({ length: count * count }, (_, i) => rough(i % 3 ? 65 : 33, i)) });
  type Making = ReturnType<typeof farBlock>;
  const finish = (making: Making) => { for (;;) { const step = making.next(); if (step.done) return step.value; } };
  const alone = [0, 1, 2, 3].map((i) => finish(farBlock(terrain(), i))), exact = terrainBlocks(terrain());
  const t = terrain(), left = farBlock(t, 2), one = farBlock(t, 0), other = farBlock(t, 1);
  for (let k = 0; k < 5; k++) { left.next(); one.next(); other.next(); }
  assert.deepEqual(terrainBlocks(terrain()), exact);
  assert.deepEqual(finish(other), alone[1]);
  assert.deepEqual(finish(one), alone[0]);
  assert.deepEqual(finish(farBlock(t, 3)), alone[3]);
  assert.deepEqual(terrainBlocks({ ...t, chunks: t.chunks.map(() => rough(3, 1)) }).map((b) => b.indices.length > 0), [true, true, true, true], 'a smaller map after it');
  assert.ok(exact[0].positions.length > 3 * 8192 && exact[0].indices.length > 3 * 8192);
});

test('a map left behind goes from memory, though the lists its ground was worked out in are kept', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const left = (() => {
    const terrain: Terrain = { count: 2, chunk: 100, step: 0.01, chunks: Array.from({ length: 4 }, () => ({ size: 9, heights: new Float32Array(81).fill(5) })) };
    assert.equal(terrainBlocks(terrain).length, 1);
    return new WeakRef(terrain);
  })();
  await setImmediate(); // a WeakRef holds on until then
  collect();
  assert.equal(left.deref(), undefined);
});
