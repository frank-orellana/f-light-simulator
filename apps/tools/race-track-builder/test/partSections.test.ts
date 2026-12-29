// Which parts the model editor lists as drawn, in the other detail, or seen by nobody.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ModelPart } from '../../../../packages/core/src/model/model.ts';
import { partStates } from '../src/partSections.ts';

const box = (id: string, more: object = {}) => ({ shape: 'box', id, size: [1, 1, 1], material: 'a', ...more }) as ModelPart;
const group = (id: string, parts: ModelPart[], more: object = {}) => ({ shape: 'group', id, parts, ...more }) as ModelPart;
const parts = [
  box('always'), box('fine', { detail: 'high' }), box('plain', { detail: 'low' }), box('hit', { detail: 'high', seen: 'never' }),
  group('camera', [box('body'), box('lens', { detail: 'high' })]),
  group('far', [box('wing')], { detail: 'low' }),
  group('inside', [box('battery')], { seen: 'never' }),
  group('empty', [], { detail: 'low' }),
];
const of = (detail: 'high' | 'low') => Object.fromEntries(partStates(parts, detail));

test('each part, with what its group says', () => {
  assert.deepEqual(of('high'), {
    always: 'drawn', fine: 'drawn', plain: 'other', hit: 'never', camera: 'drawn', 'camera/body': 'drawn', 'camera/lens': 'drawn',
    far: 'other', 'far/wing': 'other', inside: 'never', 'inside/battery': 'never', empty: 'other',
  });
});
test('a group with any part drawn is drawn', () => {
  const low = of('low');
  assert.deepEqual([low.camera, low['camera/lens'], low.fine, low.far, low.hit], ['drawn', 'other', 'other', 'drawn', 'never']);
});
test('a part in a list of levels is drawn in each of them', () => {
  const of = (level: 'low' | 'high' | 'ultra') => partStates([box('fine', { detail: ['high', 'ultra'] })], level).get('fine');
  assert.deepEqual([of('low'), of('high'), of('ultra')], ['other', 'drawn', 'drawn']);
});
