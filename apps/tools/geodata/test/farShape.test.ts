import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MeshoptSimplifier } from 'meshoptimizer';
import { facesOf, type Solid } from '../src/place/solid.ts';

await MeshoptSimplifier.ready;
/** Boxes on the ground: [x, z, width, depth, height]. */
const boxes = (list: number[][]): Solid => {
  const solid: Solid = { points: [], triangles: [] };
  for (const [x, z, w, d, h] of list) {
    const o = solid.points.length;
    for (const y of [0, h]) solid.points.push([x, y, z], [x + w, y, z], [x + w, y, z + d], [x, y, z + d]);
    for (const [a, b, c, e] of [[0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0], [4, 7, 6, 5]]) solid.triangles.push([o + a, o + b, o + c], [o + a, o + c, o + e]);
  }
  return solid;
};
const far = ({ faces, own }: ReturnType<typeof facesOf>) => faces.slice(own);
const count = (faces: { corners: ArrayLike<number> }[]) => faces.reduce((n, f) => n + f.corners.length / 3, 0);

test('far away a building keeps its large roofs at their heights, and loses what is small on them', () => {
  const small = Array.from({ length: 30 }, (_, i) => [3 + (i % 10) * 5, 3 + Math.floor(i / 10) * 8, 3, 3, 13]);
  const made = facesOf(boxes([[0, 0, 60, 30, 12], [60, 0, 20, 50, 40], ...small])), shape = far(made);
  assert.ok(count(shape) > 0 && count(shape) <= 40, `${count(shape)} triangles`);
  const tops = shape.flatMap((f) => Array.from(f.corners, (i) => made.points[i]));
  assert.ok(Math.abs(Math.max(...tops.map((p) => p[1])) - 40) < 2);
  assert.ok(tops.some((p) => Math.abs(p[1] - 12) < 2 && p[0] < 30));
  assert.ok(Math.abs(Math.max(...tops.map((p) => p[0])) - 80) < 3 && Math.abs(Math.min(...tops.map((p) => p[0]))) < 3);
});

test('a spire stays', () => {
  const made = facesOf(boxes([[0, 0, 40, 40, 100], [17, 17, 6, 6, 160]]));
  assert.ok(Math.abs(Math.max(...far(made).flatMap((f) => Array.from(f.corners, (i) => made.points[i][1]))) - 160) < 3);
});

test('a building with only small parts has none', () => {
  assert.equal(far(facesOf(boxes([[0, 0, 2, 2, 2]]))).length, 0);
});

test('a part made by hand with nothing for far away is not drawn there as it is from near', () => {
  const { faces, large, own } = facesOf(boxes([[0, 0, 20, 20, 12]]), { whole: true, far: { points: [], triangles: [] } });
  assert.equal(large, own);
  assert.deepEqual(faces.slice(own).map((f) => new Set(Array.from(f.corners)).size), [1]); // a triangle of no size; none at all would mean: all of it
});
