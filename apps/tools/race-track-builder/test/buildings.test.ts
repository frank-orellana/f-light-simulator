import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newTrack, addObject, removeItems } from '@f-light/core/editor/edits';
import '@f-light/core/model/models';
import { parseMapObjects, type MapObjects } from '@f-light/core/props';
import { TOWN_AIRFIELD } from '@f-light/core/town';
import { buildingOnRay, removeBuilding, restoreBuilding, standing, withNoBuilding } from '../src/buildings.ts';
import { compareScenery, mergeScenery } from '../src/merge.ts';
import { sceneryChanges } from '../src/release.ts';
import { addRoad, removeRoad } from '../src/roads.ts';
import { combine, separate } from '../src/scopes.ts';

const structures = TOWN_AIRFIELD.structures;
const index = structures.findIndex((s) => s.kind === 'house'), house = structures[index];
const empty: MapObjects = { version: 1, map: 'town', objects: [], roads: [] };

test('a click finds the first building in the way, through those taken away', () => {
  const from: [number, number, number] = [house.x, 1, house.z - 100];
  const near = buildingOnRay(structures, from, [0, 0, 1])!;
  assert.equal(structures[near].kind, 'house');
  assert.notEqual(buildingOnRay(structures.map((s, i) => (i === near ? { ...s, removed: true } : s)), from, [0, 0, 1]), near);
  assert.equal(buildingOnRay(structures, [house.x, 50, house.z], [0, -1, 0]), index);
  assert.equal(buildingOnRay(structures, [house.x, 50, house.z], [0, 1, 0]), undefined);
});

test('removals keep to their layer, and other edits keep them', () => {
  let track = removeBuilding(newTrack('new', 'town'), house, true);
  assert.equal(standing(structures, track, String(index)), undefined);
  track = removeBuilding(track, structures[index + 1], false);
  assert.deepEqual(track.scenery!.removed!.map((b) => b.id), ['map/b1', 'b2']);
  const placed = addObject(track, 'tyreWall', [0, 0, 0], 0);
  const road = addRoad(placed.track, 'footpath', true, [0, 0, 0], 0, () => 0);
  track = removeRoad(road.track, road.track.scenery!.roads[0]);
  track = removeItems(track, [{ type: 'object', id: placed.id }]);
  const { course, scenery } = separate(track, empty);
  assert.deepEqual([course.scenery!.removed!.map((b) => b.id), scenery.removed!.map((b) => b.id)], [['b2'], ['b1']]);
  assert.deepEqual(combine(course, scenery).scenery!.removed!.map((b) => b.id).sort(), ['b2', 'map/b1']);
  assert.deepEqual(parseMapObjects(JSON.parse(JSON.stringify(scenery))), scenery);
  track = restoreBuilding(restoreBuilding(track, 'b2'), 'map/b1');
  assert.equal(track.scenery, undefined);
  assert.deepEqual(separate(track, empty).scenery, empty);
});

test('removals are counted for the review, and put together from two versions', () => {
  const removal = (id: string, i: number): MapObjects => ({ ...empty, removed: [{ id, kind: 'house', position: [structures[i].x, 0, structures[i].z] }] });
  const mine = removal('b1', index), theirs = removal('b1', index + 1);
  assert.deepEqual(sceneryChanges(empty, mine).removed, { added: 1, changed: 0, removed: 0 });
  const differences = compareScenery(empty, mine, theirs);
  assert.deepEqual(differences.map((d) => [d.what, d.id, d.by]), [['building', 'b1', 'theirs'], ['building', 'b1-2', 'mine']]);
  assert.equal(mergeScenery(theirs, differences, {}).removed!.length, 2);
  assert.ok(!('removed' in mergeScenery(theirs, compareScenery(theirs, empty, theirs), {})));
});

test('a removal whose building is not in the place any more is told', () => {
  const { removed } = removeBuilding(newTrack('new', 'town'), house, true).scenery!;
  assert.equal(withNoBuilding(structures, removed).length, 0);
  assert.equal(withNoBuilding(structures.filter((s) => s !== house), removed).length, 1);
});
