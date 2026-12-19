import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixSampler, type SceneryFix } from '../src/place/sceneryFixes.ts';
import { checkSettings } from '../src/place/settings.ts';
import { regionalDefaultsFor } from '../src/place/recipes.ts';
import { plantTreeRecords, treeGround } from '../src/place/features.ts';

const pond: SceneryFix = { kind: 'water', points: [[0, 0], [80, 0], [80, 40], [40, 40], [40, 80], [0, 80]] };
const island: SceneryFix = { kind: 'dry', points: [[10, 10], [30, 10], [30, 30], [10, 30]] };
const building: SceneryFix = { kind: 'hideOne', points: [[13.2, -19.1]] };

test('edits are validated before saving', () => {
  assert.deepEqual(checkSettings({ sceneryFixes: [pond, island, building] }), []);
  for (const points of [[], [[1, 2]], [[0, 0], [1, 1], [2, 2]], [[NaN, 0], [1, 2], [5, 3]]]) {
    assert.ok(checkSettings({ sceneryFixes: [{ ...pond, points } as SceneryFix] }).length);
  }
  assert.ok(checkSettings({ sceneryFixes: [{ ...building, points: pond.points }] }).length);
});

test('concave water, last edit wins on its own layer, exact building centre', () => {
  const edits: SceneryFix[] = [pond, island, building, { ...island, kind: 'noBuildings' }];
  const water = fixSampler(edits, 'water', 'dry');
  assert.equal(water(60, 60), undefined);
  assert.equal(water(20, 20), 'dry');
  assert.equal(water(60, 20), 'water');
  assert.equal(water(20, 60), 'water');
  const hidden = fixSampler(edits, 'hideOne', 'noBuildings');
  assert.equal(hidden(20, 20), 'noBuildings');
  assert.equal(hidden(13.2, -19.1), 'hideOne');
  assert.equal(hidden(13.3, -19.1), undefined);
});

test('plant edits override clearings but respect buildings, drawn water and later exclusions', () => {
  for (const state of ['MA', 'CA']) {
    const recipe = regionalDefaultsFor(state, 'US')!.features!([]);
    recipe.treeless = () => true;
    const fixes: SceneryFix[] = [{ ...pond, kind: 'treesHere' }, { ...island, kind: 'noTrees' }];
    const trees = () => plantTreeRecords(treeGround(recipe, () => 0, x => x > 50, fixes), 90);
    const planted = trees();
    assert.ok(planted.length);
    assert.ok(planted.every(({ x, z }) => x <= 50 && x >= 0 && z >= 0 && !(x > 10 && x < 30 && z > 10 && z < 30)));
    fixes.push(pond);
    assert.deepEqual(trees(), []);
  }
});
