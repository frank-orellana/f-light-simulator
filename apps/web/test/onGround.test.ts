import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TerrainChunk } from '@f-light/core/terrain';
import { GroundTriangles, Laid, layShapes, type GroundPart, type OnGround, type Shapes } from '../src/render/onGround.ts';

const hills = (x: number, z: number) => 2 * Math.sin(x / 17) + Math.cos(z / 11);

/** Ground in cells of so many metres from (x0, z0), n a side, placed at its corner, with a skirt under its left side. */
function ground(x0: number, z0: number, cell: number, n: number): GroundPart {
  const positions: number[] = [], indices: number[] = [], at = (i: number, j: number) => j * (n + 1) + i;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) positions.push(i * cell, hills(x0 + i * cell, z0 + j * cell), j * cell);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) indices.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  const low = positions.length / 3;
  for (let j = 0; j <= n; j++) positions.push(0, -6, j * cell);
  for (let j = 0; j < n; j++) indices.push(at(0, j), low + j, at(0, j + 1), at(0, j + 1), low + j, low + j + 1);
  const normals = positions.map((_, k) => (k % 3 === 1 ? 1 : 0));
  return { x: x0, z: z0, positions, normals, indices, x0, z0, x1: x0 + n * cell, z1: z0 + n * cell };
}

/** The height of the ground's own triangle at a place in a cell, not that of the hills it stands for. */
function drawn(part: GroundPart, cell: number, x: number, z: number) {
  const u = (x - part.x0) / cell, v = (z - part.z0) / cell, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j;
  const h = (a: number, b: number) => hills(part.x0 + (i + a) * cell, part.z0 + (j + b) * cell);
  return s + t <= 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * s + (h(0, 1) - h(0, 0)) * t : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - s) + (h(1, 0) - h(1, 1)) * (1 - t);
}

function lay(parts: GroundPart[], box: [number, number, number, number], triangles: [number, number, number, number, number, number][], lift = 0.01) {
  const found = new GroundTriangles(), laid = new Laid(false);
  found.begin(...box);
  for (const part of parts) found.add(part);
  found.sort();
  laid.begin(10, 20, lift);
  for (const t of triangles) laid.triangle(found, ...t);
  return laid.take();
}

/** Each triangle's middle, as it lies in the map, and its area from above, negative where it faces down. */
const triangles = ({ positions: p, indices }: OnGround) => Array.from({ length: indices.length / 3 }, (_, t) => {
  const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[3 * t + k]), middle = (k: number) => (p[a + k] + p[b + k] + p[c + k]) / 3;
  return { x: 10 + middle(0), y: middle(1), z: 20 + middle(2), area: ((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a])) / 2 };
});
const area = (laid: OnGround) => triangles(laid).reduce((sum, t) => sum + t.area, 0);

test('a triangle over many of the ground lies on each of them, all of it, facing up', () => {
  const part = ground(-100, -100, 5, 40), laid = lay([part], [-90, -90, 90, 90], [[-90, -80, 90, -60, 10, 90]]);
  assert.ok(laid.indices.length / 3 > 600);
  for (const { x, y, z, area } of triangles(laid)) {
    assert.ok(area > -1e-6);
    if (area > 1e-3) assert.ok(Math.abs(y - drawn(part, 5, x, z) - 0.01) < 1e-4, `${y} at ${x}, ${z}`);
  }
  assert.ok(Math.abs(area(laid) - (180 * 170 - 20 * 100) / 2) < 0.1, `${area(laid)}`);
});

test('the same either way round, and across the seam of two parts', () => {
  const left = ground(-100, -100, 5, 20), right = ground(0, -100, 10, 20), box = [-60, -60, 80, 60] as [number, number, number, number];
  const one = lay([left, right], box, [[-60, -50, 80, -40, 5, -5]]), other = lay([left, right], box, [[-60, -50, 5, -5, 80, -40]]);
  assert.ok(Math.abs(area(one) - (140 * 45 - 10 * 65) / 2) < 0.1, `${area(one)}`);
  assert.ok(Math.abs(area(other) - area(one)) < 0.01);
  assert.ok(triangles(other).every((t) => t.area > -1e-6));
});

test('of a part only the first count indices, and nothing where there is no ground', () => {
  const part = ground(0, 0, 10, 10), whole: [number, number, number, number, number, number] = [0, 0, 100, 0, 0, 100];
  assert.ok(Math.abs(area(lay([{ ...part, count: 6 }], [0, 0, 100, 100], [whole])) - 100) < 0.01); // one cell
  assert.equal(lay([part], [200, 0, 300, 100], [[200, 0, 300, 0, 200, 100]]).indices.length, 0);
  assert.equal(lay([], [0, 0, 100, 100], [whole]).indices.length, 0);
});

test('its lists used again hold nothing of the one before, and what was taken stays as it was', () => {
  const part = ground(0, 0, 10, 10), found = new GroundTriangles(), laid = new Laid(false);
  const next = (size: number) => {
    found.begin(0, 0, 100, 100);
    found.add(part);
    found.sort();
    laid.begin(0, 0, 0);
    laid.triangle(found, 0, 0, size, 0, 0, size);
    return laid.take();
  };
  const first = next(80), kept = [...first.positions];
  assert.ok(Math.abs(area(next(40)) - 800) < 0.01);
  assert.deepEqual([...first.positions], kept);
});

/** Ground of one tile that can be changed for another, so much higher; what is asked of it, and a job's state between tiles. */
function changingGround() {
  const part = ground(0, 0, 10, 10), raised = (by: number): GroundPart => ({ ...part, positions: Array.from(part.positions, (v, k) => (k % 3 === 1 ? v + by : v)) });
  let height = 0, tiles: TerrainChunk[] = [], asked = 0;
  const change = (by: number) => { height = by; tiles = [{ size: 2, heights: new Float32Array(4) }]; };
  change(0);
  const now = { tiles: () => tiles, partsIn: () => { asked++; return [raised(height)]; }, heightAt: (x: number, z: number) => hills(x, z) + height };
  const found = new GroundTriangles(), laid = new Laid(false);
  // Off the lines of the ground's cells: on them the drawn height is the one looked up.
  const shapes: Shapes = { corners: [3, 4, 94, 7, 6, 91], indices: [0, 1, 2] };
  const start = (layers = [{ shapes, lift: 0.01 }]) => layShapes(layers, 10, 20, now, found, laid);
  const finish = (job: ReturnType<typeof start>) => { for (;;) { const { done, value } = job.next(); if (done) return value || undefined; } };
  return { part, change, now, start, finish, asked: () => asked };
}

test('ground that changes while it is laid on: laid once more, then no more', () => {
  const { part, change, now, start, finish } = changingGround(), job = start();
  job.next(); // its triangles are read
  change(3);
  assert.equal(finish(job), undefined);
  const { parts, footing } = finish(start())!;
  for (const { x, y, z, area } of triangles(parts[0])) if (area > 1e-3) assert.ok(Math.abs(y - drawn(part, 10, x, z) - 3.01) < 1e-4);
  assert.equal(footing.isLeft(now.tiles(), now.heightAt, 0.01, 0), false);
  assert.equal(footing.isLeft(now.tiles(), now.heightAt, 0.01, 9000), false);
});

test('other tiles of the same height are no reason to lay again, though the drawn ground is not quite the one looked up; higher ones are', () => {
  const { change, now, start, finish } = changingGround(), { parts, footing } = finish(start())!, { positions: p } = parts[0];
  assert.ok(Array.from({ length: p.length / 3 }, (_, i) => Math.abs(p[3 * i + 1] - 0.01 - now.heightAt(10 + p[3 * i], 20 + p[3 * i + 2]))).some((off) => off > 0.01));
  change(0);
  footing.isLeft(now.tiles(), now.heightAt, 0.01, 0);
  assert.equal(footing.isLeft(now.tiles(), now.heightAt, 0.01, 2000), false);
  change(0.02);
  footing.isLeft(now.tiles(), now.heightAt, 0.01, 3000);
  assert.equal(footing.isLeft(now.tiles(), now.heightAt, 0.01, 5000), true);
});

test('a job left half way leaves nothing in the next; without shapes no ground is asked for', () => {
  const { start, finish, asked } = changingGround(), whole = finish(start())!.parts[0], left = start();
  left.next();
  left.next();
  left.next();
  assert.deepEqual(finish(start())!.parts[0], whole);
  assert.equal(whole.normals.length, 0);
  const before = asked(), none = finish(start([{ shapes: { corners: [], indices: [] }, lift: 0.01 }]))!;
  assert.equal(none.parts[0].indices.length, 0);
  assert.equal(asked(), before);
});
