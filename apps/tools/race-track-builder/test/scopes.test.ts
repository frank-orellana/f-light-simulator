import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseTrack } from '@f-light/core/race/track';
import { parseMapObjects } from '@f-light/core/props';
import { mapEntry, mapFiles } from '../../mapLibrary.ts';
import { inspect, trackStore } from '../../trackLibrary.ts';
import { changeProject } from '../trackFiles.ts';
import { editRoad, insertPoint } from '../src/roads.ts';
import { History } from '@f-light/core/editor/history';
import { combine, separate, changeScope } from '../src/scopes.ts';

const src = join(import.meta.dirname, '../../../../packages/core/src');
const town = parseMapObjects(JSON.parse(readFileSync(join(src, 'data/maps/town/objects.json'), 'utf8')));
const course = parseTrack(JSON.parse(readFileSync(join(src, 'data/tracks/town-karting.json'), 'utf8')));

test('group moves keep IDs unique, preserve roads and never leak permanent objects into course JSON', () => {
  const original = { ...course, scenery: { ...town, roads: [], objects: [town.objects[0], { ...town.objects[1], id: 'map/o' }] } };
  const working = combine(original, town);
  assert.deepEqual(separate(working, town), { course: original, scenery: town });
  const moved = changeScope(working, town.objects.slice(0, 2).map(o => 'map/' + o.id), false, town);
  const split = separate(moved.track, town);
  assert.equal(split.scenery.objects.length, town.objects.length - 2);
  assert.deepEqual(split.scenery.roads, town.roads);
  assert.equal(parseTrack(split.course).scenery!.objects.length, 4);
  assert.deepEqual(separate(working, town).scenery, town);
});

test('road edits survive a map draft, leave the released circuit alone and undo in one step', () => {
  const { root, request } = setup();
  const original = combine(course, town);
  const history = new History(original);
  const road = original.scenery!.roads[0];
  assert.ok(road.closed);
  const points = insertPoint(road, road.points.length - 1);
  const i = points.length - 1;
  assert.equal(points[i].position[0], (points[0].position[0] + points[i - 1].position[0]) / 2);
  points[i].bank = 0.1;
  points[i].width = 5;
  const changed = history.apply(editRoad(original, road, points));
  const { scenery, course: race } = separate(changed, town);
  assert.deepEqual(race, course);
  const saved = changeProject(root, 'new', 'new', { ...request, scenery }, false);
  assert.deepEqual(saved.map.live, town);
  assert.deepEqual(mapEntry(root, town.map).layer.roads[0].points[i], points[i]);
  assert.deepEqual(separate(history.undo(), town).scenery, town);
  assert.deepEqual(separate(history.redo(), town).scenery, scenery);
});

test('road validation rejects invalid edits and keeps race roads with reserved names independent', () => {
  const road = town.roads[0];
  const race = { ...course, scenery: { ...town, objects: [], roads: [{ ...road, id: 'map/' + road.id }] } };
  const track = combine(race, town);
  const [temporary, permanent] = track.scenery!.roads;
  assert.throws(() => editRoad(track, temporary, temporary.points));
  assert.throws(() => editRoad(track, permanent, permanent.points.slice(0, 2)));
  for (const change of [{ width: 0 }, { bank: 1 }, { position: road.points[1].position }]) {
    assert.throws(() => editRoad(track, permanent, [{ ...road.points[0], ...change }, ...road.points.slice(1)]));
  }
  assert.deepEqual(separate(track, town), { course: race, scenery: town });
});

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'map-drafts-'));
  const store = trackStore(root);
  const files = mapFiles(root, town.map);
  mkdirSync(dirname(files.released), { recursive: true });
  mkdirSync(store.released, { recursive: true });
  mkdirSync(dirname(store.registry), { recursive: true });
  writeFileSync(files.released, JSON.stringify(town));
  writeFileSync(join(store.released, course.id + '.json'), JSON.stringify(course));
  writeFileSync(store.registry, readFileSync(join(src, 'race/tracks.ts')));
  const request = { map: town.map, mapToken: mapEntry(root, town.map).token, includeCourse: false, includeMap: true,
    scenery: { ...town, objects: town.objects.slice(1) } };
  return { root, store, files, request, token: inspect(store, course.id).token };
}

test('a map alone can be drafted and promoted without changing a course, stale saves fail', () => {
  const { root, store, request, token } = setup();
  const result = changeProject(root, 'new', 'new', request, false);
  assert.deepEqual(result.map.live, town);
  assert.deepEqual(result.map.layer, request.scenery);
  assert.throws(() => changeProject(root, 'new', 'new', request, false), /conflict/);
  assert.throws(() => changeProject(root, 'new', 'new', { ...request, mapToken: result.map.token, reviewed: [] }, true), /conflict/);
  const release = changeProject(root, 'new', 'new', { ...request, mapToken: result.map.token, reviewed: [course.id + ':' + token] }, true);
  assert.deepEqual(release.map.live, request.scenery);
  assert.equal(release.map.draft, false);
  assert.equal(inspect(store, course.id).token, token);
  assert.equal(inspect(store, 'new').live, '');
});

test('a transfer survives reopen and refuses partial release or an intervening course edit', () => {
  const { root, store, request, token } = setup();
  const paired = { ...request, includeCourse: true, course: {
    ...course, scenery: { ...town, roads: [], objects: town.objects.slice(0, 1) },
  } };
  const saved = changeProject(root, course.id, token, paired, false);
  const review = { ...paired, mapToken: saved.map.token, reviewed: [course.id + ':' + saved.token] };
  assert.equal(mapEntry(root, town.map).paired, course.id);
  assert.throws(() => changeProject(root, 'new', 'new', { ...review, includeCourse: false }, true), /paired/);
  assert.throws(() => changeProject(root, course.id, token, review, true), /conflict/);
  assert.deepEqual(mapEntry(root, town.map).live, town);
  const released = changeProject(root, course.id, saved.token, review, true);
  assert.deepEqual(released.map.live, request.scenery);
  assert.equal(released.map.paired, null);
  assert.equal(parseTrack(JSON.parse(inspect(store, course.id).live)).scenery!.objects.length, 1);
});

test('restore both drafts if registration fails after the map write', () => {
  const { root, store, request, token } = setup();
  const id = 'new-test';
  writeFileSync(store.registry, 'invalid registry');
  const change = { ...request, includeCourse: true, reviewed: [course.id + ':' + token], course: { ...course, id } };
  const saved = changeProject(root, id, 'new', change, false);
  assert.throws(() => changeProject(root, id, saved.token, { ...change, mapToken: saved.map.token }, true), /no track imports/);
  assert.deepEqual(mapEntry(root, town.map), saved.map);
  assert.equal(inspect(store, id).token, saved.token);
});

test('a failed packaging check restores the previous course and working copy', () => {
  const { root, request, token, store } = setup();
  const update = { ...request, includeMap: false, includeCourse: true, course: { ...course, laps: 4 } };
  const saved = changeProject(root, course.id, token, update, false);
  assert.throws(() => changeProject(root, course.id, saved.token, update, true, () => {
    throw new Error('over budget');
  }), /over budget/);
  assert.equal(inspect(store, course.id).token, saved.token);
});
