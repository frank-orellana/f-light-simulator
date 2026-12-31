import { test } from 'node:test';
import assert from 'node:assert/strict';
import { welded, withoutBuried } from '../src/model/buried.ts';
import { modelMeshes } from '../src/model/mesh.ts';
import { parseModel } from '../src/model/model.ts';

type Size = [number, number, number];
const box = (id: string, at: Size, size: Size, material = 'white', more: object = {}) => ({ id, shape: 'box', at, size, material, ...more });
/** How many triangles are left of each part. */
const left = (...parts: object[]) => {
  const m = parseModel({
    version: 1, id: 'm', source: { origin: 'own', licence: 'own' },
    materials: { white: { colour: '#ffffff' }, glass: { colour: '#203040', opacity: 0.4 }, leaves: { colour: '#ffffff', texture: { file: 'l.png', size: 1, cutout: true } } }, parts,
  });
  const meshes = modelMeshes(m, 'high'), kept = withoutBuried(meshes, meshes, m.materials);
  return meshes.map(({ part }) => (kept.find((k) => k.part === part)?.indices.length ?? 0) / 3);
};
const block = box('block', [0, 1, 0], [2, 2, 2]);

test('buried: what is inside a solid part goes, and of a post let into it the end alone', () => {
  assert.deepEqual(left(block, box('core', [0, 1, 0], [1, 1, 1])), [12, 0]);
  assert.deepEqual(left(block, box('post', [0, 2, 0], [0.2, 1, 0.2])), [12, 10]);
  assert.deepEqual(left(block, box('standing', [0, 2.5, 0], [0.2, 1, 0.2])), [12, 10]); // against it: its foot
});

test('buried: what is in the surface and faces out stays, of two the same too', () => {
  assert.deepEqual(left(block, box('flush', [0, 1.5, 0], [1, 1, 1])), [12, 2]);
  assert.deepEqual(left(block, { ...block, id: 'twin' }), [12, 12]);
});

test('buried: glass, leaves, open and hollow shapes, and what turns or only others see hide nothing', () => {
  const core = box('core', [0, 1, 0], [1, 1, 1]);
  assert.deepEqual(left({ ...block, material: 'glass' }, core), [12, 12]);
  assert.deepEqual(left({ ...block, material: 'leaves' }, core), [12, 12]);
  assert.deepEqual(left({ ...block, seen: 'outside' }, core), [12, 12]);
  // An L: the core stands in its corner, inside its box and not in it.
  const corner = { id: 'corner', shape: 'plate', outline: [[-2, -2], [2, -2], [2, -1], [-1, -1], [-1, 2], [-2, 2]], thickness: 4, material: 'white' };
  assert.equal(left(corner, box('core', [0.5, 0.5, 0.5], [1, 1, 1]))[1], 12);
});

test('welded: each corner once, and none without a triangle', () => {
  const up = [0, 1, 0];
  const shape = { positions: [0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 9, 9, 9], normals: [...up, ...up, ...up, ...up, ...up, ...up, ...up], indices: [0, 1, 2, 3, 4, 5] };
  assert.deepEqual(welded(shape), { positions: [0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1], normals: [...up, ...up, ...up, ...up], indices: [0, 1, 2, 2, 1, 3] });
  assert.equal(welded({ ...shape, normals: [...up, ...up, ...up, 1, 0, 0, 1, 0, 0, 1, 0, 0, ...up] }).positions.length, 18); // a sharp edge
});
