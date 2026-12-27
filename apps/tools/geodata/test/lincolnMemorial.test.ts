import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MeshoptSimplifier } from 'meshoptimizer';
import { lincolnMemorial } from '../src/place/lincolnMemorial.ts';
import { box, stack } from '../src/place/rings.ts';
import { facesOf, type Solid } from '../src/place/solid.ts';

/** More than nothing where the faces look out. */
const volume = ({ points, triangles }: Solid) => triangles.reduce((sum, [a, b, c]) => {
  const [p, q, r] = [points[a], points[b], points[c]];
  return sum - (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
}, 0);

test('a block of rings is closed and turned out', () => {
  assert.equal(Math.round(volume(stack([{ y: 1, ring: box(2, 3, 10, -4) }, { y: 6, ring: box(2, 3, 10, -4) }]))), 120);
});

test('the Lincoln Memorial: a drone fits between its columns, which show on every graphics level, and it is simple far away', async () => {
  await MeshoptSimplifier.ready;
  const parts = lincolnMemorial(), all = parts.flatMap((p) => p.solid.points);
  assert.equal(Math.max(...all.map((p) => p[1])), 31.2);
  // Its east front, halfway up the columns: twelve of them, with a gap of more than 2 m between each two.
  const { solid } = parts[1], z = solid.points.map((p) => p[2]), middle = (Math.min(...z) + Math.max(...z)) / 2;
  const front = solid.points.filter(([x, y]) => x > 15 && x < 19 && y > 12 && y < 13).map((p) => p[2] - middle).sort((a, b) => a - b);
  assert.equal(front.filter((v, i) => i > 0 && v - front[i - 1] > 2).length, 11);
  for (const p of parts) {
    const { faces, large, own } = facesOf(p.solid, p), count = (from: number, to: number) => faces.slice(from, to).reduce((n, f) => n + f.corners.length / 3, 0);
    assert.equal(large, own);
    assert.ok(count(own, faces.length) < 60);
  }
});
