import assert from 'node:assert/strict';
import { test } from 'node:test';
import earcut from 'earcut';
import { fillHoles, flatPieces, roofSolid, type RoofGrid } from '../src/place/scannedRoofs.ts';
import type { Solid } from '../src/place/solid.ts';
import { loganTower } from '../src/place/loganTower.ts';

const W = 100, H = 80;
/** Heights by place, m, in cells of half a metre; the scan's own noise on them. */
const grid = (at: (x: number, z: number) => number): RoofGrid => ({
  width: W, height: H, cell: 0.5,
  roof: Float32Array.from({ length: W * H }, (_, o) => at((o % W + 0.5) / 2, (Math.floor(o / W) + 0.5) / 2) + Math.sin(o * 12.9898) * 0.04),
});
const triangulate = (rings: [number, number][][]) => {
  const all = rings.flat(), holes = rings.slice(0, -1).map((_, i) => rings.slice(0, i + 1).flat().length), t = earcut(all.flat(), holes);
  return Array.from({ length: t.length / 3 }, (_, i) => [all[t[3 * i]], all[t[3 * i + 1]], all[t[3 * i + 2]]] as [[number, number], [number, number], [number, number]]);
};
const box = (x: number, z: number, x0: number, x1: number, z0: number, z1: number) => x > x0 && x < x1 && z > z0 && z < z1;
/** What it holds, m³: right only if every face is there and turned out. */
const volume = ({ points, triangles }: Solid) => triangles.reduce((sum, t) => {
  const [a, b, c] = t.map((i) => points[i]);
  return sum - (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
}, 0);
const near = (is: number, want: number, by: number, what: string) => assert.ok(Math.abs(is - want) <= by, `${what}: ${is}, not ${want}`);

test('a hall with a tower on it: two roofs, a closed solid of the right size', () => {
  const g = grid((x, z) => (box(x, z, 5, 45, 5, 35) ? (box(x, z, 20, 30, 12, 22) ? 25 : 10) : NaN));
  assert.equal(new Set(flatPieces(g).of).size, 3); // and what is no roof
  const solid = roofSolid(g, triangulate), tops = solid.points.map((p) => p[1]);
  near(Math.max(...tops), 25, 0.1, 'top');
  // Its walls go 1.2 m into the ground, where it is open: the third of that slab that its missing underside would add.
  near(volume(solid), 40 * 30 * 10 + 10 * 10 * 15 + 40 * 30 * 1.2 * 2 / 3, 100, 'volume');
  assert.ok(solid.triangles.length < 60, `${solid.triangles.length} triangles`);
});

test('a sloping roof is one piece, at its height at each end', () => {
  const g = grid((x, z) => (box(x, z, 5, 45, 5, 35) ? 8 + (x - 5) / 10 : NaN)), solid = roofSolid(g, triangulate);
  assert.equal(new Set(flatPieces(g).of).size, 2);
  const at = (x: number) => Math.max(...solid.points.filter((p) => Math.abs(p[0] - x) < 1).map((p) => p[1]));
  near(at(5), 8, 0.2, 'low end');
  near(at(45), 12, 0.2, 'high end');
});

test('a footbridge starts at its underside, and has one', () => {
  const g = { ...grid((x, z) => (box(x, z, 5, 45, 15, 21) ? 14 : NaN)), under: new Float32Array(W * H).fill(10) }, solid = roofSolid(g, triangulate);
  near(Math.min(...solid.points.map((p) => p[1])), 10, 1e-6, 'underside');
  near(volume(solid), 40 * 6 * 4, 60, 'volume');
});

test('a small hole in a roof is the scan\'s, a yard is not', () => {
  const g = grid((x, z) => (box(x, z, 5, 45, 5, 35) && !box(x, z, 10, 12, 10, 15) && !box(x, z, 20, 34, 12, 24) ? 10 : NaN)), roof = fillHoles(g);
  const at = (x: number, z: number) => roof[Math.floor(z * 2) * W + Math.floor(x * 2)];
  near(at(11, 12), 10, 0.1, 'hole');
  assert.ok(Number.isNaN(at(27, 18)));
});

test('Logan\'s tower: every part closed and turned out', () => {
  for (const part of loganTower()) {
    const points = Array.from({ length: part.points.length / 3 }, (_, i): [number, number, number] => [part.points[3 * i] / 100, part.points[3 * i + 1] / 100, part.points[3 * i + 2] / 100]);
    const triangles = Array.from({ length: part.triangles.length / 3 }, (_, i): [number, number, number] => [part.triangles[3 * i], part.triangles[3 * i + 1], part.triangles[3 * i + 2]]);
    assert.ok(volume({ points, triangles }) > 5);
  }
});
