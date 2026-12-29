// An agent's edits (modelEdits.ts): made in order, all or none, with errors it can act on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newModel } from '../../../../packages/core/src/model/edits.ts';
import { parseModel, type Model } from '../../../../packages/core/src/model/model.ts';
import { applyEdits, Edit, FORMAT } from '../modelEdits.ts';
import { revisionOf } from '../src/agentProtocol.ts';

const start = newModel('shed'), first = start.parts[0].id;
const none = (): Model => { throw new Error('no such model'); };
const make = (edits: unknown[], model = start, find: (id: string) => Model = none) => applyEdits(model, edits.map((e) => Edit.parse(e)), find);
const partOf = (model: Model, id: string) => model.parts.find((p) => p.id === id)!;

test('every kind of edit', () => {
  const { model, made } = make([
    { do: 'material', name: 'red', set: { colour: '#cc0000', rough: 0.5 } },
    { do: 'add', part: { shape: 'cylinder', id: 'post', at: [1, 1, 0], radius: 0.1, height: 2, material: 'red' } },
    { do: 'change', part: 'post', set: { radius: 0.2, id: 'pole' } },
    { do: 'duplicate', part: 'pole', id: 'pole2' },
    { do: 'move', part: 'pole2', at: [-1, 1, 0], heading: 0.5 },
    { do: 'group', part: 'pole2', id: 'side' },
    { do: 'add', group: 'side', part: { shape: 'sphere', radius: 0.3, material: 'red' } },
    { do: 'resize', part: 'pole', factors: [1, 2, 1] },
    { do: 'renameMaterial', from: 'red', to: 'paint' },
    { do: 'remove', part: first },
    { do: 'settings', set: { category: 'nature', placing: { surface: 'grass' } } },
    { do: 'addModel', model: 'other' },
  ], start, (id) => newModel(id));
  assert.deepEqual(model.parts.map((p) => p.id), ['pole', 'side', 'other']);
  assert.equal((partOf(model, 'pole') as { height: number }).height, 4);
  assert.equal((partOf(model, 'pole') as { radius: number }).radius, 0.2);
  assert.equal((partOf(model, 'pole') as { material?: string }).material, 'paint');
  assert.equal(model.category, 'nature');
  assert.deepEqual(made, ['post', 'pole', 'pole2', 'side', 'side/sphere', 'other']);
  assert.equal(parseModel(JSON.parse(JSON.stringify(model))).id, 'shed');
});

test('null takes a field away', () => {
  const solid = make([{ do: 'change', part: first, set: { solid: true } }]).model;
  assert.equal(partOf(solid, first).solid, true);
  assert.ok(!('solid' in JSON.parse(JSON.stringify(make([{ do: 'change', part: first, set: { solid: null } }], solid).model.parts[0]))));
});

test('one wrong edit: nothing is made, and it says which and why', () => {
  const good = { do: 'duplicate', part: first };
  for (const [bad, why] of [
    [{ do: 'change', part: 'roof', set: {} }, /edit 2 of 2 \(change\): no part 'roof'; there are: .+/],
    [{ do: 'remove', part: 'roof' }, /no part 'roof'/],
    [{ do: 'add', part: { shape: 'box', id: first, size: [1, 1, 1] } }, /already/],
    [{ do: 'add', part: { shape: 'cube', size: [1, 1, 1] } }, /\(add\): .+/],
    [{ do: 'add', part: { shape: 'cylinder', material: 'gold', radius: 1, height: 1 } }, /gold/],
    [{ do: 'add', group: first, part: { shape: 'box', size: [1, 1, 1] } }, /not a group/],
    [{ do: 'removeMaterial', name: 'gold' }, /no material 'gold'/],
    [{ do: 'resize', part: first, factors: [1, 0, 1] }, /above 0/],
    [{ do: 'settings', set: { id: 'other' } }, /not a setting: id/],
    [{ do: 'addModel', model: 'shed' }, /copy of itself/],
    [{ do: 'addModel', model: 'gone' }, /no such model/],
  ] as const) assert.throws(() => make([good, bad]), (e: Error) => /Nothing was changed: edit 2 of 2/.test(e.message) && why.test(e.message), JSON.stringify(bad));
  assert.throws(() => make([{ do: 'remove', part: first }]), /last part stays/);
});

test('a revision is the content: the same after a save and an undo, another after a change', () => {
  assert.equal(revisionOf(start), revisionOf(parseModel(JSON.parse(JSON.stringify(start)))));
  assert.notEqual(revisionOf(start), revisionOf(make([{ do: 'change', part: first, set: { mass: 2 } }]).model));
});

test('the format told to agents is what the parser takes', () => {
  const parts = [
    { shape: 'box', size: [1, 2, 3], bevel: 0.1, faces: { left: 'm', top: 'm' }, at: [0, 1, 0], heading: 0.1, pitch: 0.1, roll: 0.1, repeat: { count: 2, step: [2, 0, 0] }, solid: true, detail: 'high', mass: 1 },
    { shape: 'cylinder', radius: 1, height: 1, topRadius: 0.5, hole: 0.2, sides: 12, mirror: 'xz' },
    { shape: 'sphere', radius: 1, stretch: [1, 2, 1], dome: true, sides: 12 },
    { shape: 'tube', path: [[0, 0, 0], [0, 1, 0], [1, 1, 0]], radius: 0.05, hole: 0.02 },
    { shape: 'tube', path: [[0, 0, 0], [0, 1, 0]], radius: [0.05, 0.02], sides: 6 },
    { shape: 'plate', outline: [[0, 0], [1, 0], [0, 1]], thickness: 0.1 },
    { shape: 'lathe', profile: [[0, 0], [0.2, 0], [0, 1]], sides: 12 },
    { shape: 'loft', sections: [{ z: 0, width: 1, height: 1 }, { z: 1, width: 0.5, height: 0.5, y: 0.1, round: 0.5 }] },
    { shape: 'foliage', clumps: [[0, 1, 0, 0.5], [1, 1, 0, 0.4]], crops: [[0, 0, 0.5, 1], [0.5, 0, 1, 1]] },
    { shape: 'group', solid: 'round', parts: [{ id: 'in', shape: 'box', size: [1, 1, 1], material: 'm' }] },
    ...(/airfoil \(([^)]+)\)/.exec(FORMAT)![1].split(', ').map((airfoil) => ({ shape: 'wing', span: 1, chord: 0.2, airfoil, tipChord: 0.1, sweep: 0.1, thicknessRatio: 0.12, controls: [{ kind: 'aileron', from: 0.5, to: 0.9, chord: 0.2, throw: 0.4 }], mirror: 'x' }))),
    ...(['pilot', 'outside', 'never'].map((seen) => ({ shape: 'box', size: [1, 1, 1], seen }))),
  ];
  make([
    { do: 'material', name: 'm', set: { colour: '#112233', rough: 0.1, metal: 0.2, glow: 0.3, opacity: 0.4, bothSides: true, texture: { file: 'leaves.png', size: 1, cutout: true } } },
    ...parts.map((part, i) => ({ do: 'add', part: { ...part, id: `p${i}`, ...(part.shape === 'group' ? {} : { material: 'm' }) } })),
  ]);
  const values = (name: string) => [...new RegExp(` ${name} ((?:'\\w+'\\|?)+)`).exec(FORMAT)![1].matchAll(/\w+/g)].map(String);
  for (const surface of [...FORMAT.matchAll(/surface ((?:'\w+'\|?)+)/g)].flatMap((m) => [...m[1].matchAll(/\w+/g)].map(String))) make([{ do: 'settings', set: { placing: { surface } } }]);
  for (const role of values('role')) make([{ do: 'change', part: first, set: { role } }]);
  for (const kind of values('moves')) {
    make([
      { do: 'add', part: { shape: 'wing', material: start.parts[0].shape === 'box' ? start.parts[0].material : '', span: 1, chord: 0.2, airfoil: 'symmetric', controls: [{ kind, from: 0, to: 1, chord: 0.3, throw: 0.4 }] } },
      { do: 'change', part: first, set: { moves: kind } },
    ]);
  }
});
