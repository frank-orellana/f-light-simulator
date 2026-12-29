import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DETAILS, levelFor } from '../src/levels.ts';
import { modelMeshes, trianglesOf } from '../src/model/mesh.ts';
import { levelsOf, parseModel, type Model, type ModelPart } from '../src/model/model.ts';
import { MODELS } from '../src/model/models.ts';

const box = (id: string, detail?: unknown) => ({ id, shape: 'box', size: [1, 1, 1], material: 'a', ...(detail ? { detail } : {}) }) as ModelPart;
const model = (parts: ModelPart[]): Model => ({ version: 1, id: 'thing', source: { origin: 'own', licence: 'own' }, materials: { a: { colour: '#808080' } }, parts }) as Model;
const drawn = (parts: ModelPart[], level: typeof DETAILS[number]) => modelMeshes(model(parts), level).map((m) => m.part);

test('levelFor: the nearest there is, of two as near the lighter', () => {
  assert.deepEqual(DETAILS.map((d) => levelFor(d, ['high', 'low'])), ['low', 'low', 'high', 'high']);
  assert.deepEqual(DETAILS.map((d) => levelFor(d, ['medium', 'ultra'])), ['medium', 'medium', 'medium', 'ultra']);
  assert.deepEqual(DETAILS.map((d) => levelFor(d, DETAILS)), [...DETAILS]);
});

test('levelsOf: low and high, and those a part names, in a group too', () => {
  assert.deepEqual(levelsOf(model([box('a'), box('b', 'high')])), ['low', 'high']);
  assert.deepEqual(levelsOf(model([{ id: 'g', shape: 'group', parts: [box('a', ['high', 'ultra'])] } as ModelPart])), ['low', 'high', 'ultra']);
});

test('levelsOf: all four with foliage, unless it or its group names some', () => {
  const leaves = (detail?: unknown) => ({ id: 'l', shape: 'foliage', clumps: [[0, 1, 0, 1]], material: 'm', ...(detail ? { detail } : {}) }) as ModelPart;
  assert.deepEqual(levelsOf(model([leaves()])), [...DETAILS]);
  assert.deepEqual(levelsOf(model([leaves('high')])), ['low', 'high']);
  assert.deepEqual(levelsOf(model([{ id: 'g', shape: 'group', detail: 'high', parts: [leaves()] } as ModelPart])), ['low', 'high']);
});

test('a part is in the levels it names; a level the model has not shows its nearest', () => {
  const parts = [box('all'), box('fine', ['high', 'ultra']), box('best', 'ultra'), box('plain', 'low')];
  assert.deepEqual(DETAILS.map((d) => drawn(parts, d).join(' ')), ['all plain', 'all plain', 'all fine', 'all fine best']);
  assert.equal(trianglesOf(model(parts), 'medium').get(''), 24);
  assert.equal(trianglesOf(model(parts), 'ultra').get(''), 36);
});

test('a detail that is no level, or a list of one or of the same twice, is refused', () => {
  for (const bad of ['best', ['high'], ['high', 'high'], ['high', 'best']]) assert.throws(() => parseModel(model([box('a', bad)])), /detail/, String(bad));
  parseModel(model([box('a', ['high', 'ultra'])]));
});

test('a model with two levels looks the same in medium as in low, and in ultra as in high', () => {
  for (const m of MODELS.filter((x) => levelsOf(x).length === 2).slice(0, 20)) {
    assert.deepEqual(modelMeshes(m, 'medium'), modelMeshes(m, 'low'), m.id);
    assert.deepEqual(modelMeshes(m, 'ultra'), modelMeshes(m, 'high'), m.id);
  }
});
