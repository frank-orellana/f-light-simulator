import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addMaterial, addModel, addPart, duplicatePart, freeId, groupPart, newModel, partAt, partPaths, posePart, removeMaterial, removePart, renameMaterial, resizePart,
  takeAgain, updateMaterial, updatePart,
} from '../src/model/edits.ts';
import { modelToJson } from '../src/model/modelJson.ts';
import { filesOf, parseModel, type BoxPart, type CylinderPart, type SpherePart, type GroupPart, type Model, type ShapePart, type TubePart } from '../src/model/model.ts';
import { MODELS } from '../src/model/models.ts';
import { firstFrames } from '../src/model/place.ts';
import { modelBounds, solidBoxes } from '../src/model/solids.ts';
import { modelKind, propCredits } from '../src/props.ts';
import { axesOf } from '../src/turn.ts';

const near = (a: readonly number[], b: readonly number[], eps = 2e-4) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);
const model = (id: string) => MODELS.find((m) => m.id === id) as Model;

test('modelToJson: every built-in file is as the editor writes it, and reads back the same', () => {
  for (const m of MODELS) {
    const file = readFileSync(new URL(`../src/data/models/${m.id}.json`, import.meta.url), 'utf8');
    assert.equal(modelToJson(m), file, m.id);
    assert.deepEqual(parseModel(JSON.parse(modelToJson(m))), m);
  }
});

test('modelToJson: leaves keep the way they hang, and the weeping willow is of hanging ones', () => {
  const leaves = partAt(model('weepingWillow').parts, 'leaves');
  assert.ok(leaves?.shape === 'foliage' && leaves.drape);
  const m = updatePart(model('weepingWillow'), 'leaves', { upright: true });
  assert.deepEqual(parseModel(JSON.parse(modelToJson(m))), m);
});

test('parts: found, changed, copied and removed by path, the model given untouched', () => {
  const bridge = model('footbridge'), before = modelToJson(bridge);
  assert.deepEqual(partPaths(bridge.parts), ['deck', 'railing', 'railing/post', 'railing/handrail', 'railing/lowRail']);
  assert.equal(partAt(bridge.parts, 'railing/lowRail')?.shape, 'box');
  assert.equal(partAt(bridge.parts, 'deck/bar'), undefined);
  const thicker = updatePart(bridge, 'railing/lowRail', { size: [0.1, 0.08, 16], solid: undefined });
  const rail = partAt(thicker.parts, 'railing/lowRail') as BoxPart;
  assert.deepEqual(rail.size, [0.1, 0.08, 16]);
  assert.ok(!('solid' in rail));
  const copy = duplicatePart(bridge, 'railing/post');
  assert.equal(copy.path, 'railing/post2');
  assert.deepEqual(partPaths(copy.model.parts).slice(2, 4), ['railing/post', 'railing/post2']);
  assert.equal(removePart(copy.model, 'railing/post2').parts.length, 2);
  assert.equal(updatePart(bridge, 'nothing', { radius: 1 }), bridge);
  assert.equal(modelToJson(bridge), before);
  // The last part in a group takes the group with it; a model's last part stays.
  const pillar = model('pillar'), grouped = groupPart(pillar, 'column');
  assert.equal(grouped.path, 'group');
  assert.deepEqual(modelBounds(grouped.model), modelBounds(pillar), 'grouping moves nothing');
  const two = addPart(grouped.model, 'sphere');
  assert.deepEqual(partPaths(removePart(two.model, 'group/column').parts), ['sphere']);
  assert.equal(removePart(pillar, 'column'), pillar);
});

test('every new shape, and a new model, is valid', () => {
  let m = newModel('thing');
  parseModel(JSON.parse(modelToJson(m)));
  for (const shape of ['box', 'cylinder', 'sphere', 'tube', 'plate', 'lathe', 'wing', 'loft', 'foliage'] as const) {
    const added = addPart(m, shape);
    m = added.model;
    assert.equal(partAt(m.parts, added.path)?.shape, shape);
  }
  assert.deepEqual(m.parts.map((p) => p.id), ['box', 'box2', 'cylinder', 'sphere', 'tube', 'plate', 'lathe', 'wing', 'loft', 'foliage']);
  parseModel(JSON.parse(modelToJson(m)));
  assert.ok(modelBounds(m).min[1] >= 0, 'they stand on the ground');
  assert.equal(freeId(['a', 'a2'], 'a2'), 'a3');
});

test('posePart: the first copy stands where the handles put it, inside turned groups too', () => {
  const m: Model = {
    ...newModel('m'), parts: [{
      id: 'g', shape: 'group', at: [2, 1, -1], heading: 0.8, pitch: 0.3, mirror: 'x', parts: [
        { id: 'b', shape: 'box', at: [1, 0, 0], roll: 0.4, size: [1, 1, 1], material: 'grey', repeat: { count: 3, step: [0, 1, 0] } },
      ],
    }],
  };
  const axes = axesOf(-1.2, 0.5, 0.9);
  const moved = posePart(m, 'g/b', [5, 4, 3], axes);
  const frame = firstFrames(moved.parts, 'g/b')?.frame;
  assert.ok(frame && near(frame.at, [5, 4, 3]));
  assert.ok(near(frame.axes.flat(), axes.flat()));
  // Moved only: its turn stays as it was.
  assert.equal(partAt(posePart(m, 'g/b', [0, 0, 0]).parts, 'g/b')?.roll, 0.4);
  assert.equal(partAt(posePart(m, 'g', [0, 0, 0]).parts, 'g')?.at, undefined, 'nothing written for 0, 0, 0');
});

test('resizePart: along its own axes; round stays round; a group as a whole', () => {
  let m = newModel('m');
  for (const shape of ['cylinder', 'sphere', 'tube'] as const) m = addPart(m, shape).model;
  const get = <T extends ShapePart>(path: string, f: [number, number, number]) => partAt(resizePart(m, path, f).parts, path) as T;
  assert.deepEqual(get<BoxPart>('box', [2, 1, 0.5]).size, [2, 1, 0.5]);
  const can = get<CylinderPart>('cylinder', [1, 3, 2]);
  assert.deepEqual([can.radius, can.height], [0.5, 1.5]);
  assert.deepEqual(get<SpherePart>('sphere', [1, 2, 1]).stretch, [1, 2, 1]);
  assert.deepEqual([get<SpherePart>('sphere', [2, 2, 2]).radius, get<SpherePart>('sphere', [2, 2, 2]).stretch], [0.5, undefined]);
  const longer = get<TubePart>('tube', [2, 1, 1]), whole = get<TubePart>('tube', [2, 2, 2]);
  assert.deepEqual([longer.path[0][0], longer.radius, whole.radius], [-0.8, 0.03, 0.06]);
  const limb = resizePart(updatePart(m, 'tube', { path: [[0, 0, 0], [0, 1, 0]], radius: [0.1, 0.05] }), 'tube', [2, 2, 2]);
  assert.deepEqual((partAt(limb.parts, 'tube') as TubePart).radius, [0.2, 0.1]);
  // Pulled down to nothing: still a box.
  parseModel(JSON.parse(modelToJson(resizePart(m, 'box', [0, 1, 1]))));
  const wall = model('tyreWall'), big = resizePart(wall, 'wall', [1, 2, 1]);
  const a = modelBounds(wall), b = modelBounds(big);
  assert.ok(near(b.max, a.max.map((v) => v * 2), 1e-3) && near(b.min, a.min.map((v) => v * 2), 1e-3));
  assert.equal((partAt(big.parts, 'wall') as GroupPart).parts.length, 1);
});

test('materials: added, changed, renamed everywhere, and removed only when unused', () => {
  const kerb = model('kerb');
  const added = addMaterial(kerb, 'red', { colour: '#00ff00' });
  assert.equal(added.name, 'red2');
  assert.deepEqual(removeMaterial(added.model, 'red2').materials, kerb.materials);
  assert.equal(removeMaterial(kerb, 'red'), kerb, 'in use');
  assert.deepEqual(updateMaterial(kerb, 'red', { rough: undefined, glow: 1 }).materials.red, { colour: '#c22a22', glow: 1 });
  const renamed = renameMaterial(updatePart(kerb, 'section/block', { faces: { top: 'red' } }), 'red', 'blue');
  const block = partAt(renamed.parts, 'section/block') as BoxPart;
  assert.deepEqual([block.material, block.faces], [['blue', 'white'], { top: 'blue' }]);
  assert.deepEqual(Object.keys(renamed.materials), ['blue', 'white']);
  assert.equal(renameMaterial(kerb, 'red', 'white'), kerb, 'taken');
});

test('models in models: a copy, with its materials and sources, that the other cannot change', () => {
  const wall = model('tyreWall'), kerb = model('kerb');
  const { model: both, path } = addModel(kerb, wall);
  parseModel(JSON.parse(modelToJson(both)));
  assert.equal(path, 'tyreWall');
  assert.equal((partAt(both.parts, path) as GroupPart).from, 'tyreWall');
  assert.equal(solidBoxes(both).length, solidBoxes(kerb).length + solidBoxes(wall).length);
  // A material of the same name that looks different gets another name; the parts follow.
  const red = updateMaterial(kerb, 'red', { colour: '#123456' }), mixed = addModel(red, wall).model;
  assert.equal(mixed.materials.red.colour, '#123456');
  assert.deepEqual(mixed.materials.red2, wall.materials.red);
  assert.deepEqual((partAt(mixed.parts, 'tyreWall/wall/stack/tyre') as ShapePart).material, ['red2', 'white2']);
  assert.equal(addModel(both, wall).path, 'tyreWall2');

  // Taken again when asked: as it is now, where it stands, without the paint only the old one used.
  const moved = updatePart(mixed, 'tyreWall', { at: [3, 0, 0] });
  const shorter = updatePart(updateMaterial(wall, 'red', { colour: '#00ff00' }), 'wall/stack', { repeat: undefined });
  const again = takeAgain(moved, 'tyreWall', shorter);
  parseModel(JSON.parse(modelToJson(again)));
  assert.deepEqual(partAt(again.parts, 'tyreWall')!.at, [3, 0, 0]);
  assert.equal(partAt(again.parts, 'tyreWall/wall/stack')!.repeat, undefined);
  assert.equal(again.materials.red2.colour, '#00ff00');
  assert.equal(takeAgain(moved, 'tyreWall', kerb), moved, 'only the model it is a copy of');
});

test('models in models: an aircraft on a map has no pilot, no roles, and is one box; in a solid group nothing is solid by itself', () => {
  const cadet = model('cadet'), parked = addModel(model('kerb'), cadet);
  parseModel(JSON.parse(modelToJson(parked.model)));
  const group = partAt(parked.model.parts, parked.path) as GroupPart;
  assert.equal(group.solid, true);
  assert.ok(!JSON.stringify(group).includes('"role"') && !JSON.stringify(group).includes('"pilot"'));
  // Into an aircraft: its own controls fly it, and nothing is solid.
  const both = addModel(cadet, cadet).model;
  parseModel(JSON.parse(modelToJson(both)));
  assert.ok(!JSON.stringify(partAt(both.parts, 'cadet')).includes('"controls"'));
  assert.deepEqual(solidBoxes(addModel(cadet, model('tyreWall')).model), []);
  const inside = updatePart(groupPart(model('pillar'), 'column').model, 'group/column', { solid: undefined });
  parseModel(JSON.parse(modelToJson(addModel(updatePart(inside, 'group', { solid: true }), model('tyreWall'), 'group').model)));
});

test('models in models: an outside model brings its file and its credit, and takes them away when it goes', () => {
  const credit = 'Truck by A (CC BY 4.0)', source = { origin: 'sketchfab', licence: 'CC-BY-4.0', author: 'A', url: 'https://a', credit, file: 'truck.glb' } as const;
  const truck = parseModel({
    ...newModel('truck'), source, parts: [{ id: 'cab', shape: 'mesh', piece: 'truck.glb/Cab', size: [1, 1, 1], material: 'grey', solid: true }],
  });
  const { model: yard, path } = addModel(model('kerb'), truck);
  parseModel(JSON.parse(modelToJson(yard)));
  assert.deepEqual(filesOf(yard), ['truck.glb']);
  assert.deepEqual(propCredits([modelKind(yard)!]), [credit]);
  assert.deepEqual(addModel(yard, truck).model.includes, [source], 'once');
  // Through another model too.
  assert.deepEqual(addModel(model('pillar'), { ...yard, id: 'yard' }).model.includes, [source]);
  assert.equal(removePart(yard, path).includes, undefined);
  assert.throws(() => parseModel({ ...yard, includes: undefined }), /its file is no source/);
});
