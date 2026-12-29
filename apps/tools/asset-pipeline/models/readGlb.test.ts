import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutCovered } from '../../../../packages/core/src/model/covered.ts';
import { modelMeshes, type PartMesh } from '../../../../packages/core/src/model/mesh.ts';
import { ModelError, parseModel, type Model, type ModelPart } from '../../../../packages/core/src/model/model.ts';
import { MODELS } from '../../../../packages/core/src/model/models.ts';
import { modelBounds, solidBoxes } from '../../../../packages/core/src/model/solids.ts';
import { modelGlb } from './glb.ts';
import { glbPieces, importGlb } from './readGlb.ts';

const own = { origin: 'own', licence: 'own' } as const;
const noTextures = () => { throw new Error('no pictures here'); };
const cadet = MODELS.find((m) => m.id === 'cadet')!, glb = modelGlb(cadet, 'high', noTextures);
const near = (a: readonly number[], b: readonly number[], eps: number, what: string) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= eps, `${what}: ${a.join()} vs ${b.join()}`));
const area = (meshes: readonly PartMesh[]) => meshes.reduce((sum, { positions: p, indices }) => {
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => p.slice(indices[t + k] * 3, indices[t + k] * 3 + 3));
    const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])];
    sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return sum;
}, 0);
const partsIn = (model: Model) => (model.parts[0] as ModelPart & { shape: 'group' }).parts;

test('importGlb: the Cadet\'s own file comes back the same: parts by name, size, sides, colours', () => {
  const { model, pictures } = importGlb(glb, { id: 'plane', source: own });
  assert.deepEqual(pictures, []);
  assert.equal(model.source.file, 'plane.glb');
  for (const id of ['aileron_L', 'elevator', 'prop', 'rudder', 'cockpit_cadet']) assert.ok(partsIn(model).some((p) => p.id === id), id);
  assert.equal(model.materials.white.colour, cadet.materials.white.colour);
  assert.equal(model.materials.metal.metal, 1);
  const { min, max } = modelBounds(model);
  near([min[0], min[1], max[0]], [-max[0], 0, max[0]], 1e-3, 'on the ground, in the middle');
  const left = partsIn(model).find((p) => p.id === 'aileron_L')!;
  assert.ok(left.at![0] < 0 && partsIn(model).find((p) => p.id === 'prop')!.at![2] > 0.5, 'left is left, and the nose ahead');
  const seen = withoutCovered(modelMeshes(cadet, 'high').filter((m) => m.seen !== 'never'), cadet.materials);
  assert.ok(Math.abs(area(modelMeshes(model, 'high', glbPieces(glb, 'plane.glb'))) / area(seen) - 1) < 1e-3, 'the same surface');

});

test('a mesh part: its box when measured or hit, stretched with it, and its shape when its piece is there', () => {
  const { model } = importGlb(glb, { id: 'plane', source: own, longest: 14 });
  const { min, max } = modelBounds(model);
  assert.ok(Math.abs(Math.max(...max.map((v, k) => v - min[k])) - 14) < 0.01, 'as long as asked');
  const prop = partsIn(model).find((p) => p.id === 'prop')!, alone: Model = { ...model, parts: [{ ...prop, at: [0, 1, 0], solid: true, size: [2, 1, 0.5] } as ModelPart] };
  assert.deepEqual(solidBoxes(alone).map((b) => b.size), [[2, 1, 0.5]]);
  assert.equal(modelMeshes(alone, 'high')[0].indices.length, 36);
  const drawn = modelMeshes(alone, 'high', glbPieces(glb, 'plane.glb'))[0], xs = drawn.positions.filter((_, i) => i % 3 === 0);
  near([Math.min(...xs), Math.max(...xs)], [-1, 1], 1e-6, 'fills its box');
});

test('moves: an outside model\'s aileron turns on the hinge of a wing nobody sees, on its own side', () => {
  const { model } = importGlb(glb, { id: 'plane', source: own });
  const wing = cadet.parts.find((p) => p.id === 'wing')!;
  const parts = partsIn(model).map((p): ModelPart => (p.id.startsWith('aileron') ? { ...p, moves: 'aileron' } : p));
  const rigged = parseModel({ ...model, parts: [{ ...model.parts[0], parts }, { ...wing, material: 'red', seen: 'never' }] });
  const moving = modelMeshes(rigged, 'high', glbPieces(glb, 'plane.glb')).filter((m) => m.moving && m.seen !== 'never');
  assert.deepEqual(moving.map((m) => [m.part, m.moving!.name]).sort(), [['imported/aileron_L', 'aileron_L'], ['imported/aileron_R', 'aileron_R']]);
  assert.throws(() => parseModel({ ...model, parts: [{ ...model.parts[0], parts }] }),
    (e: ModelError) => e.problems.length === 2 && e.problems[0] === 'imported/aileron_R.moves: no wing has a control aileron');
});

test('a cutout picture stays one: written as a mask, read as a cutout', () => {
  const leaf = { colour: '#ffffff', rough: 0.8, bothSides: true, texture: { file: 'leaves.png', size: 1, cutout: true } } as const;
  const hedge = parseModel({ version: 1, id: 'hedge', source: own, materials: { leaf }, parts: [{ id: 'b', shape: 'box', size: [1, 1, 1], material: 'leaf' }] });
  const { model, pictures } = importGlb(modelGlb(hedge, 'high', () => Uint8Array.from([1, 2, 3])), { id: 'x', source: own });
  assert.deepEqual(model.materials.leaf, { ...leaf, texture: { ...leaf.texture, file: 'x-1.png' } });
  assert.deepEqual([...pictures[0].bytes], [1, 2, 3]);
});

test('importGlb: says what it cannot take', () => {
  const changed = (change: (json: { extensionsRequired?: string[]; scenes: { nodes: number[] }[] }) => void) => {
    const view = new DataView(glb.buffer, glb.byteOffset), length = view.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as { scenes: { nodes: number[] }[] };
    change(json);
    const text = new TextEncoder().encode(JSON.stringify(json).padEnd(length + 100));
    const out = new Uint8Array(glb.length + text.length - length);
    out.set(glb.subarray(0, 20));
    new DataView(out.buffer).setUint32(12, text.length, true);
    out.set(text, 20);
    out.set(glb.subarray(20 + length), 20 + text.length);
    return () => importGlb(out, { id: 'x', source: own });
  };
  assert.throws(() => importGlb(new Uint8Array(40), { id: 'x', source: own }), /not a \.glb/);
  assert.throws(changed((j) => { j.extensionsRequired = ['KHR_draco_mesh_compression']; }), /needs KHR_draco_mesh_compression/);
  assert.throws(changed((j) => { j.scenes[0].nodes = []; }), /nothing to show/);
  assert.throws(() => importGlb(glb, { id: 'x', source: { origin: 'sketchfab', licence: 'CC-BY-4.0' } }), /source\.credit/);
});
