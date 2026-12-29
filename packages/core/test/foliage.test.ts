import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DETAILS } from '../src/levels.ts';
import { cross, dot, sub, type Vec3 } from '../src/math.ts';
import { resizePart } from '../src/model/edits.ts';
import { leafQuads } from '../src/model/foliage.ts';
import { modelMeshes, trianglesOf } from '../src/model/mesh.ts';
import { ModelError, parseModel, type FoliagePart, type PictureCrop } from '../src/model/model.ts';
import { modelBounds } from '../src/model/solids.ts';

const clumps: FoliagePart['clumps'] = [[2, 5, 0, 1], [-2, 5, 0, 1], [0, 7, 1, 0.5], [0, 3, -1, 0.5]];
const crops: PictureCrop[] = [[0, 0, 0.5, 0.25], [0.5, 0.5, 1, 1]];
const tree = (more: object = {}) => parseModel({
  version: 1, id: 'm', source: { origin: 'own', licence: 'own' },
  materials: { leaves: { colour: '#ffffff', bothSides: true, texture: { file: 'leaves.png', size: 3, cutout: true } } },
  parts: [{ id: 'leaves', shape: 'foliage', clumps, crops, material: 'leaves', ...more }],
});
const length = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));

test('foliage: 3 folded cards a bunch in ultra, 3 flat in high, 2 in medium, and 2 for every second bunch in low', () => {
  assert.deepEqual(DETAILS.map((d) => trianglesOf(tree(), d).get('')), [2 * 2 * 2, 4 * 2 * 2, 4 * 3 * 2, 4 * 3 * 4]);
});

test('foliage: flat cards are square-cornered, of the picture\'s proportions, and square to each other in a bunch', () => {
  const quads = leafQuads({ clumps, crops }, 'high');
  quads.forEach(([a, b, , d], i) => {
    const [, , , r] = clumps[Math.floor(i / 3)], wide = crops[Math.floor(i / 3) % 2][3] === 0.25;
    assert.ok(Math.abs(length(a.p, b.p) - 2 * r) < 1e-6, 'its longer side is twice the reach');
    assert.ok(Math.abs(length(a.p, d.p) - 2 * r * (wide ? 0.5 : 1)) < 1e-6);
    assert.ok(Math.abs(dot(sub(b.p, a.p), sub(d.p, a.p))) < 1e-6);
  });
  const out = quads.slice(0, 3).map(([a, b, , d]) => cross(sub(b.p, a.p), sub(d.p, a.p)));
  for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) assert.ok(Math.abs(dot(out[i], out[j])) < 1e-6);
});

test('foliage: its places in the picture are the crops\', whatever size the texture says', () => {
  const [mesh] = modelMeshes(tree(), 'high'), us = mesh.uvs.filter((_, i) => i % 2 === 0), vs = mesh.uvs.filter((_, i) => i % 2);
  assert.deepEqual([Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)], [0, 1, 0, 1]);
  assert.ok(!mesh.uvs.some((v) => v > 1));
});

test('foliage: its normals point out of the crown, of unit length', () => {
  for (const level of DETAILS) for (const { p, n } of leafQuads({ clumps }, level).flat()) {
    assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-6);
    if (Math.abs(p[0]) > 0.01) assert.equal(Math.sign(n[0]), Math.sign(p[0]));
  }
});

test('foliage: a bunch added at the end leaves the others as they were', () => {
  const place = (list: FoliagePart['clumps']) => leafQuads({ clumps: list }, 'ultra').slice(0, 24).flat().map(({ p, uv }) => [p, uv]);
  assert.deepEqual(place([...clumps, [0, 5, 0, 0.5]]), place(clumps));
});

test('foliage: measured by its bunches; one resized whole is larger, one pulled only spreads', () => {
  assert.deepEqual(modelBounds(tree()), { min: [-3, 2.5, -1.5], max: [3, 7.5, 1.5] });
  const after = (f: Vec3) => (resizePart(tree(), 'leaves', f).parts[0] as FoliagePart).clumps[0];
  assert.deepEqual(after([2, 2, 2]), [4, 10, 0, 2]);
  assert.deepEqual(after([2, 1, 1]), [4, 5, 0, 1]);
});

test('foliage: bunches without a reach, and pieces outside the picture or empty, are refused', () => {
  for (const bad of [{ clumps: [] }, { clumps: [[0, 1, 0]] }, { clumps: [[0, 1, 0, 0]] }, { crops: [[0, 0, 1, 1.2]] }, { crops: [[0.5, 0, 0.5, 1]] }]) assert.throws(() => tree(bad), ModelError, JSON.stringify(bad));
});
