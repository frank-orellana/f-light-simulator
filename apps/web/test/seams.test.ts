import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Terrain, TerrainChunk } from '@f-light/core/terrain';
import { terrainBlocks } from '@f-light/core/terrainMesh';
import { GroundTriangles, Laid, layShapes, type GroundPart, type OnGround } from '../src/render/onGround.ts';
import { Seams } from '../src/render/seams.ts';

const LIFT = 0.01;
const land = (x: number, z: number) => 1.5 * Math.sin(x / 90) + Math.cos(z / 70);

/** Four blocks of four chunks, each of a grid of its own and off the land by up to 0.3 m along its sides, as pieces simplified one by one are. */
function terrain(): Terrain {
  const count = 4, chunk = 128;
  return { count, chunk, step: 0.01, chunks: Array.from({ length: count ** 2 }, (_, i) => {
    const size = [5, 9, 17][(i * 7) % 3], cell = chunk / (size - 1), x0 = (i % count - 2) * chunk, z0 = (Math.floor(i / count) - 2) * chunk;
    return { size, heights: Float32Array.from({ length: size ** 2 }, (_, k) => land(x0 + (k % size) * cell, z0 + Math.floor(k / size) * cell) + 0.3 * Math.sin(i * 5 + k * 3)) };
  }) };
}

/** A square turned by 0.2, laid on them. */
function lay(seams?: Seams, shaded = false) {
  const found = new GroundTriangles(seams), laid = new Laid(shaded), at = ([x, z]: number[]) => [x * Math.cos(0.2) - z * Math.sin(0.2), x * Math.sin(0.2) + z * Math.cos(0.2)];
  const [a, b, c, d] = [[-200, -180], [190, -180], [190, 200], [-200, 200]].map(at);
  found.begin(-250, -250, 250, 250);
  for (const block of terrainBlocks(terrain())) found.add({ ...block, x0: block.x - 128, z0: block.z - 128, x1: block.x + 128, z1: block.z + 128 });
  found.sort();
  laid.begin(0, 0, LIFT);
  laid.triangle(found, a[0], a[1], b[0], b[1], c[0], c[1]);
  laid.triangle(found, a[0], a[1], c[0], c[1], d[0], d[1]);
  return laid.take();
}

/** The height of what is laid at x, z. */
function heightOf({ positions: p, indices }: OnGround, x: number, z: number) {
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]), area = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a]);
    if (Math.abs(area) < 1e-4) continue; // upright
    const wb = ((x - p[a]) * (p[c + 2] - p[a + 2]) - (z - p[a + 2]) * (p[c] - p[a])) / area, wc = ((p[b] - p[a]) * (z - p[a + 2]) - (p[b + 2] - p[a + 2]) * (x - p[a])) / area;
    if (Math.min(wb, wc, 1 - wb - wc) >= -1e-5) return p[a + 1] * (1 - wb - wc) + p[b + 1] * wb + p[c + 1] * wc;
  }
  return NaN;
}

/** What is upright at a seam (x = at, or z = at) as far along it as s: from and to what height each triangle goes there, and the way it faces. */
function upright({ positions: p, indices }: OnGround, axis: 0 | 1, at: number, s: number) {
  const found: { low: number; high: number; faces: number }[] = [], across = 2 * axis, along = 2 - across;
  for (let t = 0; t < indices.length; t += 3) {
    const c = [0, 1, 2].map((k) => 3 * indices[t + k]);
    if (c.some((i) => Math.abs(p[i + across] - at) > 1e-3)) continue;
    const ys: number[] = [];
    for (let k = 0; k < 3; k++) {
      const i = c[k], j = c[(k + 1) % 3], si = p[i + along], sj = p[j + along];
      if ((si <= s) !== (sj <= s)) ys.push(p[i + 1] + (p[j + 1] - p[i + 1]) * (s - si) / (sj - si));
    }
    // Babylon's front is where its corners are seen clockwise in a left-handed world: against the cross product.
    const u = [0, 1, 2].map((k) => p[c[1] + k] - p[c[0] + k]), v = [0, 1, 2].map((k) => p[c[2] + k] - p[c[0] + k]);
    if (ys.length === 2 && Math.abs(ys[0] - ys[1]) > 2e-3) found.push({ low: Math.min(...ys), high: Math.max(...ys), faces: -Math.sign(axis ? u[0] * v[1] - u[1] * v[0] : u[1] * v[2] - u[2] * v[1]) });
  }
  return found.sort((a, b) => a.low - b.low);
}

/** Each place along the seams with a step: how much of it is open, and whether what closes it faces the lower side. */
function steps(laid: OnGround) {
  const all: { step: number; open: number; faces: boolean }[] = [];
  for (const axis of [0, 1] as const) for (const at of [-128, 0, 128]) for (let s = -147.3; s < 150; s += 2.9) {
    const [before, after] = [-0.002, 0.002].map((off) => (axis ? heightOf(laid, s, at + off) : heightOf(laid, at + off, s)));
    const low = Math.min(before, after), high = Math.max(before, after), edge = upright(laid, axis, at, s);
    let top = low;
    for (const { low: from, high: to } of edge) if (from <= top + 1e-3) top = Math.max(top, to);
    all.push({ step: high - low, open: high - top, faces: edge.every(({ faces }) => faces === (after < before ? 1 : -1)) });
  }
  return all;
}

test('paving over pieces of ground that do not meet has no hole between them', () => {
  const plain = steps(lay()), closed = steps(lay(new Seams()));
  assert.ok(plain.filter(({ open }) => open > 0.05).length > 100, 'without the seams there are');
  assert.deepEqual(closed.filter(({ open }) => open > 3e-3), []);
  assert.deepEqual(closed.filter(({ step, faces }) => step > 0.01 && !faces), [], 'seen from the lower side');
});

test('a street, which has the ground\'s light, has it on a seam\'s upright edge too', () => {
  const { positions: p, normals, indices } = lay(new Seams(), true);
  assert.equal(normals.length, p.length);
  let upright = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]);
    if (Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a])) > 1e-4) continue;
    upright++;
    // The ground's own, near upright here; one left out would be 0, one from another square anything.
    for (const k of [a, b, c]) assert.ok(normals[k + 1] > 0.9 && Math.hypot(normals[k], normals[k + 1], normals[k + 2]) < 1.001, `${normals.slice(k, k + 3)}`);
  }
  assert.ok(upright > 50);
});

test('it lies where the ground is drawn, which aircraft stand on: a seam raises nothing', () => {
  const closed = lay(new Seams()), plain = lay();
  for (let x = -149; x < 150; x += 6.5) for (let z = -149; z < 150; z += 6.5) assert.equal(heightOf(closed, x, z), heightOf(plain, x, z));
  assert.ok(closed.beside.length > 20, 'and what it goes down to is looked at again when the ground changes');
});

test('a neighbour that changes its level, and so its height, has the paving laid again', () => {
  /** A square of ground 10 m a side with a skirt all round. */
  const square = (x: number, y: number): GroundPart => {
    const c = [[0, 0], [10, 0], [10, 10], [0, 10]], positions = c.flatMap(([u, v]) => [u, y, v]), indices = [0, 1, 2, 0, 2, 3];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, n = positions.length / 3;
      for (const [k, low] of [[i, 0], [i, 6], [j, 0]]) positions.push(c[k][0], y - low, c[k][1]);
      indices.push(n, n + 1, n + 2);
    }
    return { x, z: 0, positions, normals: positions.map(() => 0), indices, x0: x, z0: 0, x1: x + 10, z1: 10 };
  };
  let beyond = 0.9, tiles: TerrainChunk[] = [];
  const now = { tiles: () => tiles, partsIn: () => [square(0, 1), square(10, beyond)], heightAt: (x: number) => (x < 10 ? 1 : beyond) };
  const make = () => {
    // Just over the line: no corner of it is looked at beyond that.
    const job = layShapes([{ shapes: { corners: [2, 2, 10.01, 2, 10.01, 8], indices: [0, 1, 2] }, lift: 0 }], 0, 0, now, new GroundTriangles(new Seams()), new Laid(false));
    for (;;) { const { done, value } = job.next(); if (done) return value!; }
  };
  const lowest = () => Math.min(...make().parts[0].positions.filter((_, i) => i % 3 === 1)), { footing } = make();
  assert.ok(Math.abs(lowest() - 0.899) < 1e-4);
  beyond = 0.7;
  tiles = [{ size: 2, heights: new Float32Array(4) }];
  footing.isLeft(tiles, now.heightAt, 0.01, 0);
  assert.equal(footing.isLeft(tiles, now.heightAt, 0.01, 2000), true);
  assert.ok(Math.abs(lowest() - 0.699) < 1e-4);
});
