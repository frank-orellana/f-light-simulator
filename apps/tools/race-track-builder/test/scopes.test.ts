import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseTrack } from '@f-light/core/race/track';
import { parseMapObjects } from '@f-light/core/props';
import { mapEntry, mapFiles } from '../../mapLibrary.ts';
import { inspect, library, trackStore } from '../../trackLibrary.ts';
import { changeProject } from '../trackFiles.ts';
import { addRoad, editRoad, findPoint, insertPoint, moveRoad, pointId, removeRoad, slide } from '../src/roads.ts';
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
  const changed = history.apply(editRoad(original, road, { points }));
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
  assert.throws(() => editRoad(track, { ...temporary }, {}), 'a road from another revision');
  assert.throws(() => editRoad(track, permanent, { points: permanent.points.slice(0, 2) }));
  for (const change of [{ width: 0 }, { bank: 1 }, { position: road.points[1].position }]) {
    assert.throws(() => editRoad(track, permanent, { points: [{ ...road.points[0], ...change }, ...road.points.slice(1)] }));
  }
  assert.deepEqual(separate(track, town), { course: race, scenery: town });
});

test('roads are made on the map or in the race, carried on, closed and deleted without touching the other layer', () => {
  const { scenery: _, ...plain } = course;
  const slope = (x: number) => x / 10;
  const race = addRoad(plain, 'footpath', false, [0, 0, 0], Math.PI / 2, slope);
  assert.equal(race.id, 'road-1');
  const [road] = race.track.scenery!.roads;
  assert.deepEqual(road.points.map(p => p.position), [[-7.5, -0.67, 0], [7.5, 0.83, 0]]);
  const on = insertPoint(road, 1, slope);
  assert.deepEqual(on[2].position, [22.5, 2.33, 0], 'straight on, following the ground');
  assert.throws(() => editRoad(race.track, road, { points: on, closed: true }), 'a straight line is no loop');
  const bent = [...on.slice(0, 2), { position: [0, 0.08, 15] as [number, number, number] }];
  assert.throws(() => editRoad(race.track, road, { points: bent, closed: true }), 'turns over 90 degrees');
  const square = ([[0, 0], [20, 0], [20, 20], [0, 20]] as const).map(([x, z]) => ({ position: [x, 1, z] as [number, number, number] }));
  const loop = editRoad(race.track, road, { points: square, closed: true });
  assert.ok(loop.scenery!.roads[0].closed);
  assert.equal(findPoint(loop, pointId('road-1', 3))!.point.position[2], 20);
  assert.equal(findPoint(loop, pointId('road-1', 4)), undefined);
  const both = addRoad(loop, 'kartTrack', true, [100, 0, 0], 0, () => 0);
  assert.equal(both.id, 'map/road-2');
  const split = separate(both.track, { ...town, objects: [], roads: [] });
  assert.deepEqual([split.course.scenery!.roads.length, split.scenery.roads.map(r => r.id)], [1, ['road-2']]);
  const bare = both.track.scenery!.roads.reduce((t, r) => removeRoad(t, r), both.track);
  assert.ok(!('scenery' in bare));
  // Near the ground a dragged point follows it; a deck keeps its height.
  assert.deepEqual(slide([0, 0.08, 0], 10, 5, slope), [10, 1.08, 5]);
  assert.deepEqual(slide([0, 5, 0], 10, 5, slope), [10, 5, 5]);
});

test('a whole road moves, turns about a point and follows the ground, or keeps its deck level', () => {
  const slope = (x: number) => x / 10;
  const { scenery: _, ...plain } = course;
  const { track } = addRoad(plain, 'footpath', false, [0, 0, 0], 0, slope);
  const [road] = track.scenery!.roads;
  assert.deepEqual(road.points.map(p => p.position), [[0, 0.08, -7.5], [0, 0.08, 7.5]]);
  const places = (t: typeof track) => t.scenery!.roads[0].points.map(p => p.position);
  assert.deepEqual(places(moveRoad(track, road, [10, 0, 5], 0, [0, 0, 0], slope)), [[10, 1.08, -2.5], [10, 1.08, 12.5]]);
  assert.deepEqual(places(moveRoad(track, road, [0, 0, 0], Math.PI / 2, road.points[0].position, slope)), [[0, 0.08, -7.5], [15, 1.58, -7.5]]);
  const raised = moveRoad(track, road, [0, 4, 0], 0, [0, 0, 0], slope);
  assert.deepEqual(places(moveRoad(raised, raised.scenery!.roads[0], [10, 0, 0], 0, [0, 0, 0], slope)), [[10, 4.08, -7.5], [10, 4.08, 7.5]]);
  assert.throws(() => moveRoad(track, road, [10, 0, 0], 0, [0, 0, 0], (x, z) => (x < 5 ? 0 : z * 2)), 'too steep there');
});

test('a road moves between map and race, keeps its id on the way back, and pairs the two saves', () => {
  const { root, token, request } = setup();
  const original = combine(course, town);
  const id = 'map/' + town.roads[0].id;
  const out = changeScope(original, [id], false, town);
  const now = out.renamed.get(id)!;
  assert.equal(now, town.roads[0].id);
  assert.deepEqual(separate(changeScope(out.track, [now], true, town).track, town), { course, scenery: town });
  const split = separate(out.track, town);
  assert.deepEqual(split.course.scenery!.roads, [town.roads[0]]);
  assert.equal(split.scenery.roads.length, town.roads.length - 1);
  const saved = changeProject(root, course.id, token, { ...request, includeCourse: true, course: split.course, scenery: split.scenery }, false);
  assert.equal(saved.map.paired, course.id);
  // Another road in the race with an id the map's saved layer has: a new one, so the move still shows.
  const other = editRoad(out.track, out.track.scenery!.roads.find(r => r.id === now)!, { points: insertPoint(town.roads[0], 0) });
  assert.equal(changeScope(other, [now], true, town).renamed.get(now), id + '-2');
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

test('each part is released alone while the other keeps its draft', () => {
  const both = () => {
    const at = setup();
    const change = { ...at.request, includeCourse: true, course: { ...course, laps: 4 } };
    const saved = changeProject(at.root, course.id, at.token, change, false);
    assert.equal(saved.map.paired, null, 'two unrelated changes are not tied');
    return { ...at, saved, release: { ...change, mapToken: saved.map.token, reviewed: [course.id + ':' + saved.token] } };
  };
  const a = both();
  const race = changeProject(a.root, course.id, a.saved.token, { ...a.release, includeMap: false }, true);
  assert.equal(parseTrack(JSON.parse(inspect(a.store, course.id).live)).laps, 4);
  assert.equal(inspect(a.store, course.id).draft, null);
  assert.deepEqual(race.map, a.saved.map, 'the scenery draft stays');

  const b = both();
  const map = changeProject(b.root, course.id, b.saved.token, { ...b.release, includeCourse: false }, true);
  assert.deepEqual([map.map.draft, map.map.live], [false, b.request.scenery]);
  const kept = inspect(b.store, course.id);
  assert.deepEqual([JSON.parse(kept.live).laps, parseTrack(kept.draft!.track).laps, kept.token], [course.laps, 4, b.saved.token]);
});

test('a move undone unties the map from the race, and other races stay free of it', () => {
  const { root, store, request, token } = setup();
  const [kerb] = town.objects;
  const moved = { ...course, scenery: { ...town, roads: [], objects: [kerb] } };
  const tied = changeProject(root, course.id, token, { ...request, includeCourse: true, course: moved }, false);
  assert.equal(tied.map.paired, course.id);
  // Another race on the map: released on its own, and it may save the scenery, but not move things.
  const other = { ...course, id: 'other-race' };
  const change = { ...request, mapToken: tied.map.token, includeCourse: true, course: other,
    scenery: { ...town, objects: town.objects.slice(1, -1) } };
  const saved = changeProject(root, other.id, 'new', change, false);
  assert.equal(saved.map.paired, course.id);
  const next = { ...change, mapToken: saved.map.token };
  assert.throws(() => changeProject(root, other.id, saved.token, { ...next, scenery: { ...town, objects: town.objects.slice(2, -1) },
    course: { ...other, scenery: { ...town, roads: [], objects: [town.objects[1]] } } }, false), /paired/);
  assert.throws(() => changeProject(root, other.id, saved.token, { ...next, reviewed: [course.id + ':' + tied.token] }, true), /paired/);
  changeProject(root, other.id, saved.token, { ...next, includeMap: false }, true);
  assert.ok(inspect(store, other.id).live);
  // Back on the map.
  const back = changeProject(root, course.id, tied.token, { ...next, course: { ...course, laps: 4 }, scenery: { ...town, objects: town.objects.slice(0, -1) } }, false);
  assert.equal(back.map.paired, null);
  changeProject(root, course.id, back.token, { ...next, mapToken: back.map.token, includeMap: false }, true);
  assert.equal(mapEntry(root, town.map).draft, true);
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

test('a draft whose released files changed is saved as it was, and released only once compared', () => {
  const { root, store, files, request, token } = setup();
  const change = { ...request, includeCourse: true, course: { ...course, laps: 4 } };
  const saved = changeProject(root, course.id, token, change, false);
  assert.deepEqual([saved.map.from, library(store)[0].from], [town, course]);
  // Someone releases both meanwhile.
  const theirs = { ...town, objects: town.objects.slice(0, -1) };
  writeFileSync(files.released, JSON.stringify(theirs));
  writeFileSync(join(store.released, course.id + '.json'), JSON.stringify({ ...course, laps: 9 }));
  const now = { ...change, mapToken: mapEntry(root, town.map).token };
  const again = changeProject(root, course.id, inspect(store, course.id).token, now, false);
  assert.deepEqual([again.map.stale, again.map.from, library(store)[0].stale], [true, town, true], 'saving alone settles nothing');
  const release = { ...now, mapToken: again.map.token, reviewed: [course.id + ':' + again.token] };
  assert.throws(() => changeProject(root, course.id, again.token, release, true), /conflict/);
  const compared = changeProject(root, course.id, again.token, { ...release, rebase: ['race', 'scenery'] }, false);
  assert.deepEqual([compared.map.stale, compared.map.from, library(store)[0].stale, library(store)[0].from?.laps], [false, theirs, false, 9]);
  changeProject(root, course.id, compared.token, { ...release, mapToken: compared.map.token, reviewed: [course.id + ':' + compared.token] }, true);
  assert.equal(JSON.parse(inspect(store, course.id).live).laps, 4);
});
