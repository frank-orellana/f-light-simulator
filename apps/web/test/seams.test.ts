import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Terrain } from '@f-light/core/terrain';
import { terrainBlocks } from '@f-light/core/terrainMesh';
import { GroundTriangles, Laid, type OnGround } from '../src/render/onGround.ts';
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
function lay(seams?: Seams) {
  const found = new GroundTriangles(seams), laid = new Laid(false), at = ([x, z]: number[]) => [x * Math.cos(0.2) - z * Math.sin(0.2), x * Math.sin(0.2) + z * Math.cos(0.2)];
  const [a, b, c, d] = [[-200, -180], [190, -180], [190, 200], [-200, 200]].map(at);
  found.begin(-250, -250, 250, 250);
  for (const block of terrainBlocks(terrain())) found.add({ ...block, x0: block.x - 128, z0: block.z - 128, x1: block.x + 128, z1: block.z + 128 });
  for (const step of found.sew()) assert.equal(step, undefined);
  found.sort();
  laid.begin(0, 0, LIFT);
  laid.triangle(found, a[0], a[1], b[0], b[1], c[0], c[1]);
  laid.triangle(found, a[0], a[1], c[0], c[1], d[0], d[1]);
  return { ...laid.take(), outline: [[a, b], [b, c], [c, d], [d, a]] };
}

/** The sides that only one triangle has, other than along the outline: what lies there has a hole. */
function open({ positions: p, indices, outline }: OnGround & { outline: number[][][] }) {
  const sides = new Map<string, number[]>(), name = (i: number) => [0, 1, 2].map((k) => Math.round(p[3 * i + k] * 200)).join();
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [indices[t], indices[t + 1], indices[t + 2]];
    if (new Set(corners.map(name)).size < 3) continue;
    for (let k = 0; k < 3; k++) {
      const [i, j] = [corners[k], corners[(k + 1) % 3]], turned = `${name(j)} ${name(i)}`;
      if (!sides.delete(turned)) sides.set(`${name(i)} ${name(j)}`, [i, j]);
    }
  }
  const along = (i: number) => outline.some(([a, b]) => Math.abs((b[0] - a[0]) * (p[3 * i + 2] - a[1]) - (b[1] - a[1]) * (p[3 * i] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.02);
  return [...sides.values()].filter(([i, j]) => !(along(i) && along(j)) && Math.hypot(p[3 * i] - p[3 * j], p[3 * i + 1] - p[3 * j + 1], p[3 * i + 2] - p[3 * j + 2]) > 0.03).length;
}

/** The height of what is laid at x, z. */
function heightOf({ positions: p, indices }: OnGround, x: number, z: number) {
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]), area = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a]);
    const wb = ((x - p[a]) * (p[c + 2] - p[a + 2]) - (z - p[a + 2]) * (p[c] - p[a])) / area, wc = ((p[b] - p[a]) * (z - p[a + 2]) - (p[b + 2] - p[a + 2]) * (x - p[a])) / area;
    if (Math.min(wb, wc, 1 - wb - wc) >= -1e-5) return p[a + 1] * (1 - wb - wc) + p[b + 1] * wb + p[c + 1] * wc;
  }
  return NaN;
}

test('paving over pieces of ground that do not meet has no hole between them', () => {
  assert.ok(open(lay()) > 50, 'without the seams there are');
  assert.equal(open(lay(new Seams())), 0);
});

test('it lies on the ground or over it, never in it, and as it is away from the seams', () => {
  const sewn = lay(new Seams()), plain = lay();
  let most = 0, same = 0, all = 0;
  for (let x = -149; x < 150; x += 6.5) for (let z = -149; z < 150; z += 6.5) {
    const up = heightOf(sewn, x, z) - heightOf(plain, x, z);
    assert.ok(up > -1e-3, `${up} at ${x}, ${z}`);
    most = Math.max(most, up);
    all++;
    if (up < 0.02) same++;
  }
  assert.ok(most > 0.05 && most < 1, `${most}`);
  assert.ok(same / all > 0.2, `${same} of ${all}`);
});

test('one place has one height, where up to four pieces meet too, whichever is read first', () => {
  const ring = (x0: number, z0: number, y: number, seams: Seams) => {
    const c = [[x0, z0], [x0 + 10, z0], [x0 + 10, z0 + 10], [x0, z0 + 10]];
    c.forEach(([x, z], i) => { const [u, w] = c[(i + 1) % 4]; seams.add(x, y, z, u, y, w); });
  };
  for (const order of [[0, 1, 2, 3], [3, 1, 0, 2]]) {
    const seams = new Seams(), tops: number[] = [];
    for (const i of order) ring(i % 2 * 10, Math.floor(i / 2) * 10, [1, 1.2, 1.1, 1.05][i], seams);
    seams.join();
    for (let i = 0; i < 4; i++) {
      const y = [1, 1.2, 1.1, 1.05][i], out = [i % 2 * 20, Math.floor(i / 2) * 20];
      seams.sew([10, 10, y, 0, 1, 0, y, -1, -1], [out[0], 10, y, 0, 1, 0, y, -1, -1], [10, out[1], y, 0, 1, 0, y, -1, -1], (...corners) => { for (const q of corners) if (q[0] === 10 && q[1] === 10) tops.push(q[6]); });
    }
    assert.ok(tops.length >= 4 && tops.every((y) => y === 1.2), tops.join());
  }
});
