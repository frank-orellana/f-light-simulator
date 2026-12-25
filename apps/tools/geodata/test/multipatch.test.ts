import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zlibSync } from 'fflate';
import { outward, parseMultipatch } from '../src/place/multipatch.ts';
import type { Solid } from '../src/place/solid.ts';

/** As a server sends it: rings of x, y, z that end where they start, with their types. */
function pack(parts: { type: number; ring: [number, number, number][] }[]): string {
  const points = parts.flatMap((p) => p.ring), out = Buffer.alloc(44 + 8 * parts.length + 24 * points.length + 16);
  out.writeInt32LE(parts.length, 36);
  out.writeInt32LE(points.length, 40);
  let start = 0;
  parts.forEach((p, i) => { out.writeInt32LE(start, 44 + 4 * i); out.writeInt32LE(p.type, 44 + 4 * (parts.length + i)); start += p.ring.length; });
  const xy = 44 + 8 * parts.length;
  points.forEach(([x, y, z], i) => { out.writeDoubleLE(x, xy + 16 * i); out.writeDoubleLE(y, xy + 16 * i + 8); out.writeDoubleLE(z, xy + 16 * points.length + 16 + 8 * i); });
  return Buffer.concat([Buffer.alloc(12), Buffer.from(zlibSync(out, { level: 6 }))]).toString('base64');
}
const cross = ({ points }: Solid, [a, b, c]: readonly number[]) => {
  const [p, q, r] = [points[a], points[b], points[c]], u = q.map((v, k) => v - p[k]), v = r.map((w, k) => w - p[k]);
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};
const square = (s: number, z: number): [number, number, number][] => [[-s, -s, z], [s, -s, z], [s, s, z], [-s, s, z], [-s, -s, z]];

test('a multipatch: an outline with a hole in it, then a fan', () => {
  const solid = parseMultipatch(pack([{ type: 2, ring: square(5, 9) }, { type: 3, ring: square(2, 9) }, { type: 1, ring: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }]), (x, y, z) => [x, z, y]);
  const area = solid.triangles.map((t) => Math.hypot(...cross(solid, t)) / 2);
  assert.equal(area.length, 8 + 2);
  assert.ok(Math.abs(area.slice(0, 8).reduce((a, b) => a + b) - (100 - 16)) < 1e-9);
  assert.equal(solid.points[0][1], 9); // up is y
});

/** Two boxes side by side, 10 and 20 m tall, that share a wall drawn from the ground to 20 m, and have no underside. */
function pair(): Solid {
  const points: [number, number, number][] = [], triangles: Solid['triangles'] = [];
  const quad = (...q: [number, number, number][]) => { const n = points.length; points.push(...q); triangles.push([n, n + 1, n + 2], [n, n + 2, n + 3]); };
  for (const [x0, x1, y] of [[-10, 0, 10], [0, 10, 20]]) {
    quad([x0, y, 0], [x1, y, 0], [x1, y, 10], [x0, y, 10]);
    quad([x0, 0, 0], [x1, 0, 0], [x1, y, 0], [x0, y, 0]);
    quad([x0, 0, 10], [x1, 0, 10], [x1, y, 10], [x0, y, 10]);
  }
  quad([-10, 0, 0], [-10, 0, 10], [-10, 10, 10], [-10, 10, 0]);
  quad([10, 0, 0], [10, 0, 10], [10, 20, 10], [10, 20, 0]);
  quad([0, 0, 0], [0, 0, 10], [0, 10, 10], [0, 10, 0]); // inside
  quad([0, 10, 0], [0, 10, 10], [0, 20, 10], [0, 20, 0]);
  return { points, triangles };
}

test('faces that point any way are turned out, and the wall inside is left out', () => {
  const given = pair();
  for (let turn = 0; turn < 2; turn++) {
    const solid = outward({ points: given.points, triangles: given.triangles.map(([a, b, c], i) => ((i * 7 + turn) % 3 ? [a, b, c] : [a, c, b])) });
    assert.equal(solid.triangles.length, given.triangles.length - 2);
    // What each is wound to points in: over the closed shape that makes its volume, less nothing for the missing underside at 0.
    const volume = -solid.triangles.reduce((sum, t) => sum + cross(solid, t).reduce((s, n, k) => s + n * solid.points[t[0]][k], 0) / 6, 0);
    assert.ok(Math.abs(volume - 3000) < 1e-6, `${volume}`);
  }
});
