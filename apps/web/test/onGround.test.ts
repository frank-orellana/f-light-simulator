import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TerrainChunk } from '@f-light/core/terrain';
import { createLines, GroundTriangles, Laid, layShapes, slabTop, type GroundPart, type OnGround, type Shapes, joined } from '../src/render/onGround.ts';
import { ribbonOf } from '../src/render/ribbon.ts';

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

test("paving over the map's own slab lies on the slab's top, all of it, and on the ground beside it", () => {
  const land = ground(-100, -100, 40, 5), LIFT = 0.03;
  for (const heading of [0, 0.8, -2.5]) {
    const slab = { x: 7, z: -4, width: 30, length: 90, top: 5, heading };
    // Wider and longer than the slab, across it.
    const shapes: Shapes = { corners: [-70, -60, 80, -60, 80, 60, -70, 60], indices: [0, 1, 2, 0, 2, 3] };
    const job = layShapes([{ shapes, lift: LIFT }], 0, 0, { tiles: () => [], partsIn: () => [land, slabTop(slab)], heightAt: () => 0 }, new GroundTriangles(), new Laid(false));
    let step = job.next();
    while (!step.done) step = job.next();
    const { positions: p, indices } = step.value!.parts[0];
    /** The highest that lies at a place. */
    const highest = (x: number, z: number) => {
      let y = -Infinity;
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]], area = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a]);
        const wb = ((x - p[a]) * (p[c + 2] - p[a + 2]) - (z - p[a + 2]) * (p[c] - p[a])) / area, wc = ((p[b] - p[a]) * (z - p[a + 2]) - (p[b + 2] - p[a + 2]) * (x - p[a])) / area;
        if (Math.min(wb, wc, 1 - wb - wc) >= -1e-5) y = Math.max(y, p[a + 1] * (1 - wb - wc) + p[b + 1] * wb + p[c + 1] * wc);
      }
      return y;
    };
    for (let x = -69.3; x < 80; x += 3.7) for (let z = -59.1; z < 60; z += 3.7) {
      // As onPaving (worldFiles.ts) has it: along the heading, and across.
      const dx = x - slab.x, dz = z - slab.z, along = Math.abs(dx * Math.sin(heading) + dz * Math.cos(heading)), across = Math.abs(dx * Math.cos(heading) - dz * Math.sin(heading));
      if (Math.abs(along - 45) < 0.01 || Math.abs(across - 15) < 0.01) continue;
      const under = along < 45 && across < 15 ? slab.top : drawn(land, 40, x, z);
      assert.ok(Math.abs(highest(x, z) - under - LIFT) < 1e-3, `${heading}: ${x}, ${z}`);
    }
  }
});

test('what is laid on a pier and what lies on the ground beside it become one', () => {
  const one = (x: number, y: number) => ({ positions: new Float32Array([x, y, 0, x + 1, y, 0, x, y, 1]), normals: new Float32Array(0), sides: new Float32Array([1, 0, -1, 1, 0, 1, 1, 0, y]), indices: new Uint32Array([0, 1, 2]) });
  const { positions, normals, indices, sides } = joined(one(0, 1), one(5, 3));
  assert.deepEqual([...sides].slice(8, 10).concat(sides[17]), [1, 1, 3]);
  assert.deepEqual([...indices], [0, 1, 2, 3, 4, 5]);
  assert.deepEqual([positions.length, positions[9], positions[10], normals.length], [18, 5, 3, 0]);
});

test("each corner of a painted line knows the line's middle beside it, also where the ground cuts it and at a bend", () => {
  const land = ground(-100, -100, 5, 40), half = 0.14, lines = createLines();
  for (const { from, to } of ribbonOf([[-60, -50], [10, 5], [70, 8]], half)) {
    const first = lines.corners.length / 2;
    for (const [{ left, right }, out] of [[from, -1], [to, 1]] as const) for (const [[x, z], side] of (out < 0 ? [[left, -1], [right, 1]] : [[right, 1], [left, -1]]) as [[number, number], number][]) {
      lines.corners.push(x, z);
      lines.sides.push((right[0] - left[0]) / 2, (right[1] - left[1]) / 2, side);
    }
    lines.indices.push(first, first + 1, first + 3, first + 1, first + 2, first + 3);
  }
  const now = { tiles: () => [], partsIn: () => [land], heightAt: () => 0 }, job = layShapes([{ shapes: lines, lift: 0 }, { shapes: { corners: [0, 0, 9, 0, 0, 9], indices: [0, 1, 2] }, lift: 0 }], 10, 20, now, new GroundTriangles(), new Laid(false));
  let step = job.next();
  while (!step.done) step = job.next();
  const [{ positions: p, sides }, plain] = step.value!.parts;
  assert.ok(sides.length === p.length && p.length > 3 * 100);
  assert.equal(plain.sides.length, 0); // not those of the layer before
  for (let i = 0; i < p.length; i += 3) {
    const [x, z] = [10 + p[i] - sides[i] * sides[i + 2], 20 + p[i + 2] - sides[i + 1] * sides[i + 2]];
    const off = Math.min(...[[-60, -50, 10, 5], [10, 5, 70, 8]].map(([ax, az, bx, bz]) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
    }));
    assert.ok(off < 1e-3, `${off} beside the middle at ${x}, ${z}`);
    assert.ok(Math.abs(sides[i + 2]) < 1.001 && Math.abs(Math.hypot(sides[i], sides[i + 1]) - half) < 0.01);
  }
});
