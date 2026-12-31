import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DETAILS } from '../src/levels.ts';
import { cross, dot, sub, type Vec3 } from '../src/math.ts';
import { resizePart } from '../src/model/edits.ts';
import { leafQuads, type LeafCorner } from '../src/model/foliage.ts';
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

test('foliage: 3 folded cards a bunch in ultra, 3 flat in high, 2 in medium, and 2 for two bunches of three in low', () => {
  assert.deepEqual(DETAILS.map((d) => trianglesOf(tree(), d).get('')), [3 * 2 * 2, 4 * 2 * 2, 4 * 3 * 2, 4 * 3 * 4]);
});

test('foliage: flat cards are square-cornered and of their picture\'s proportions, which a bunch\'s cards take in turn', () => {
  leafQuads({ clumps, crops }, 'high').forEach(([a, b, , d], n) => {
    const i = Math.floor(n / 3), r = clumps[i][3], wide = (i + (n % 3)) % 2 === 0;
    assert.ok(Math.abs(length(a.p, b.p) - 2 * r) < 1e-6, 'its longer side is twice the reach');
    assert.ok(Math.abs(length(a.p, d.p) - 2 * r * (wide ? 0.5 : 1)) < 1e-6);
    assert.ok(Math.abs(dot(sub(b.p, a.p), sub(d.p, a.p))) < 1e-6);
  });
});

test('foliage: a bunch\'s cards are 48 degrees apart or more, near its middle and even round it', () => {
  const many = Array.from({ length: 500 }, (_, i): FoliagePart['clumps'][number] => [i * 3, 0, 0, 1]);
  for (const [level, count] of [['medium', 2], ['high', 3]] as const) {
    const quads = leafQuads({ clumps: many }, level), larger = length(quads[0][0].p, quads[0][1].p) / 2;
    many.forEach(([x], i) => {
      const own = quads.slice(i * count, (i + 1) * count);
      const out = own.map(([a, b, , d]) => cross(sub(b.p, a.p), sub(d.p, a.p)).map((v) => v / (4 * larger * larger)) as Vec3);
      for (let j = 0; j < count; j++) for (let k = 0; k < j; k++) assert.ok(Math.abs(dot(out[j], out[k])) <= Math.cos((48 * Math.PI) / 180));
      const middles = own.map((q) => [0, 1, 2].map((k) => q.reduce((sum, c) => sum + c.p[k], 0) / 4 - (k ? 0 : x)) as Vec3);
      for (const m of middles) assert.ok(Math.hypot(...m) < 0.4 && Math.hypot(...m) > 0);
      if (count === 3) for (const k of [0, 1, 2]) assert.ok(Math.abs(middles.reduce((sum, m) => sum + m[k], 0)) < 1e-6);
    });
  }
});

test('foliage: a card stays where it is from one level to the next, folded or not', () => {
  const middle = (corners: LeafCorner[]) => [0, 1, 2].map((k) => corners.reduce((sum, c) => sum + c.p[k], 0) / corners.length) as Vec3;
  const [medium, high, ultra] = (['medium', 'high', 'ultra'] as const).map((level) => leafQuads({ clumps, crops }, level));
  medium.forEach((q, n) => assert.ok(length(middle(q), middle(high[Math.floor(n / 2) * 3 + (n % 2)])) < 1e-6));
  high.forEach((q, n) => assert.ok(length(middle(q), middle([...ultra[n * 2], ...ultra[n * 2 + 1]])) < 1e-6));
});

test('foliage: an upright one keeps the top of its picture up', () => {
  const tops = (upright: boolean) => leafQuads({ clumps: Array.from({ length: 200 }, (_, i) => [i, 0, 0, 1]), upright }, 'high').map(([a, , , d]) => d.p[1] - a.p[1]);
  assert.ok(tops(true).every((up) => up > -0.1));
  assert.ok(tops(false).some((up) => up < -1));
});

test('foliage: low keeps the crown\'s outline, with 80 bunches or fewer', () => {
  const many = Array.from({ length: 400 }, (_, i): FoliagePart['clumps'][number] => [Math.cos(i * 2.4) * Math.sqrt(i) / 4, 5 + (i % 7), Math.sin(i * 2.4) * Math.sqrt(i) / 4, 0.8]);
  const size = (level: 'low' | 'medium') => { const xs = leafQuads({ clumps: many }, level).flat().map(({ p }) => p[0]); return Math.max(...xs) - Math.min(...xs); };
  assert.ok(leafQuads({ clumps: many }, 'low').length <= 160);
  assert.ok(Math.abs(size('low') / size('medium') - 1) < 0.1, `${size('low')} m beside ${size('medium')}`);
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

test('foliage: a draped one hangs nearly vertical and keeps card centres across levels', () => {
  const many = Array.from({ length: 120 }, (_, i): FoliagePart['clumps'][number] => [i * 2, 5, 0, 1]);
  const [med, high, ultra] = (['medium', 'high', 'ultra'] as const).map((level) => leafQuads({ clumps: many, crops: [[0, 0, 0.25, 1]], drape: true }, level));
  for (const [a, , , d] of high) {
    const up = sub(d.p, a.p);
    assert.ok(up[1] / Math.hypot(...up) > 0.95, `expected vertical card, got ${up}`);
  }
  const middle = (corners: LeafCorner[]) => [0, 1, 2].map((k) => corners.reduce((sum, c) => sum + c.p[k], 0) / corners.length) as Vec3;
  med.forEach((q, n) => assert.ok(length(middle(q), middle(high[Math.floor(n / 2) * 3 + (n % 2)])) < 1e-6));
  high.forEach((q, n) => assert.ok(length(middle(q), middle([...ultra[n * 2], ...ultra[n * 2 + 1]])) < 1e-6));
});

test('foliage: volumetric crown AO colours are finite and brighten toward the top outer crest', () => {
  const corners = leafQuads({ clumps }, 'high').flat();
  for (const { c } of corners) {
    assert.equal(c.length, 3);
    for (const v of c) assert.ok(Number.isFinite(v) && v >= 0.58 && v <= 1.0, `AO value out of range: ${v}`);
  }
  const lum = (c: Vec3) => c[0] + c[1] + c[2];
  const top = corners.reduce((best, cur) => (cur.p[1] > best.p[1] ? cur : best));
  const lowInner = corners.reduce((best, cur) => (cur.p[1] - Math.hypot(cur.p[0], cur.p[2]) < best.p[1] - Math.hypot(best.p[0], best.p[2]) ? cur : best));
  assert.ok(lum(top.c) > lum(lowInner.c), `expected top crest (${top.c}) brighter than lower inner (${lowInner.c})`);
});

test('foliage: bunches without a reach, and pieces outside the picture or empty, are refused', () => {
  for (const bad of [{ clumps: [] }, { clumps: [[0, 1, 0]] }, { clumps: [[0, 1, 0, 0]] }, { crops: [[0, 0, 1, 1.2]] }, { crops: [[0.5, 0, 0.5, 1]] }]) assert.throws(() => tree(bad), ModelError, JSON.stringify(bad));
});
