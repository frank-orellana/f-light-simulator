import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkTrack, canSave } from '../src/editor/checks.ts';
import {
  GATE_DEFAULTS, addGate, moveItems, removeItems, addSlot, addStep, duplicateGate, headingToNext, moveStep, newTrack, pasteGate, snapToGrid,
  nextIsBehind, removeGate, removeSlot, removeStep, reverseStep, setSettings, updateGate, updateSlot, wrapAngle,
  twoWayStep, addObject, updateObject, duplicateObject,
} from '../src/editor/edits.ts';
import { surfacesOf } from '../src/editor/levels.ts';
import { parseMapObjects } from '../src/props.ts';
import { findMap } from '../src/maps.ts';
import { History } from '../src/editor/history.ts';
import { RUN_UP, readTestTrackHash, testFromSlot, testFromStep, testTrackHash } from '../src/editor/testRun.ts';
import { trackToJson } from '../src/editor/trackJson.ts';
import { parseTrack, parseTrackDraft } from '../src/race/track.ts';
import { findTrack, setTestTrack } from '../src/race/tracks.ts';

const near = (a: number | undefined, b: number, eps = 1e-9) => assert.ok(a !== undefined && Math.abs(a - b) < eps, `${a} != ${b}`);

/** Bare ground this high, for moveItems. */
const slope = (y: (x: number) => number) => ({
  follow: (from: readonly number[], x: number) => (Math.abs(from[1] - y(from[0])) < 0.05 ? y(x) : undefined),
  tiltAt: () => ({ pitch: 0, roll: 0 }),
});

test('a new track parses: a start/finish ahead of one slot', () => {
  const t = newTrack('test', 'town', [0, 0, 0], Math.PI / 2);
  parseTrack(JSON.parse(JSON.stringify({ ...t, sequence: [...t.sequence, { gate: 'sf' }] })));
  near(t.gates[0].position[0], 10);
});

test('addGate: default sizes, next free id, after a chosen step; a start/finish goes first on a circuit', () => {
  const t0 = newTrack('test', 'town');
  const a = addGate(t0, 'square', [0, 0, 30], 0);
  assert.equal(a.id, 'g1');
  assert.deepEqual(a.track.sequence.map((s) => s.gate), ['sf', 'g1']);
  assert.equal(a.track.gates[1].width, GATE_DEFAULTS.square.width);
  const b = addGate(a.track, 'pole', [5, 0, 50], 7, 0);
  assert.equal(b.id, 'g2');
  assert.equal(b.track.gates[2].side, 'right');
  near(b.track.gates[2].heading, wrapAngle(7));
  assert.deepEqual(b.track.sequence.map((s) => s.gate), ['sf', 'g2', 'g1']);
  const c = addGate(removeGate(b.track, 'sf'), 'startFinish', [0, 0, 0], 0, 5);
  assert.equal(c.id, 'sf');
  assert.equal(c.track.sequence[0].gate, 'sf');
  assert.equal(t0.gates.length, 1, 'the track given is never changed');
});

test('updateGate changes fields, drops cleared ones, and keeps the id; unknown ids change nothing', () => {
  const t = addGate(newTrack('test', 'town'), 'bar', [0, 0, 30], 0).track;
  const u = updateGate(t, 'g1', { width: 6, reach: undefined, position: [1, 2, 3], heading: 4 });
  const g = u.gates[1];
  assert.equal(g.width, 6);
  assert.equal('reach' in g, false);
  assert.deepEqual(g.position, [1, 2, 3]);
  near(g.heading, 4 - 2 * Math.PI);
  assert.equal(updateGate(t, 'nope', { width: 1 }), t);
});

test('removing a gate removes its steps; duplicating flies the copy right after the original', () => {
  let t = addGate(newTrack('test', 'town'), 'square', [0, 0, 30], 0).track;
  t = addStep(t, 'g1');
  assert.deepEqual(removeGate(t, 'g1').sequence.map((s) => s.gate), ['sf']);
  const d = duplicateGate(t, 'sf', [3, 0, 0]);
  assert.equal(d.id, 'g2');
  assert.equal(d.track.gates[2].kind, 'square', 'a copy of the start/finish is a square');
  assert.deepEqual(d.track.gates[2].position, [3, 0, 10]);
  assert.deepEqual(d.track.sequence.map((s) => s.gate), ['sf', 'g2', 'g1', 'g1']);
});

test('course steps move, reverse and go', () => {
  let t = addGate(newTrack('test', 'town'), 'square', [0, 0, 30], 0).track;
  t = addGate(t, 'square', [0, 0, 60], 0).track;
  assert.deepEqual(moveStep(t, 0, 2).sequence.map((s) => s.gate), ['g1', 'g2', 'sf']);
  assert.deepEqual(moveStep(t, 2, 0).sequence.map((s) => s.gate), ['g2', 'sf', 'g1']);
  assert.equal(moveStep(t, 1, 1), t);
  assert.equal(reverseStep(t, 1).sequence[1].reverse, true);
  assert.equal(reverseStep(reverseStep(t, 1), 1).sequence[1].reverse, undefined);
  assert.deepEqual(removeStep(t, 1).sequence.map((s) => s.gate), ['sf', 'g2']);
});

test('slots: added with the next id, moved, removed', () => {
  const a = addSlot(newTrack('test', 'town'), [3, 0, 0], 0);
  assert.equal(a.id, 's2');
  assert.deepEqual(updateSlot(a.track, 's2', { position: [4, 0, 0] }).slots[1].position, [4, 0, 0]);
  assert.equal(removeSlot(a.track, 's1').slots.length, 1);
});

test('settings stay consistent: one-way is one lap; endless formats fly no set laps', () => {
  const t = newTrack('test', 'town');
  const oneWay = setSettings(t, { layout: 'oneWay', format: 'bestLap' });
  assert.deepEqual([oneWay.format, oneWay.laps], ['laps', 1]);
  assert.equal(setSettings(t, { format: 'practice' }).laps, 0);
  assert.equal(setSettings(setSettings(t, { format: 'practice' }), { format: 'laps' }).laps, 3);
  assert.equal(setSettings(t, { laps: 0 }).laps, 1);
  assert.equal('suggested' in setSettings({ ...t, suggested: ['racer'] }, { suggested: [] }), false);
});

test('headingToNext faces a gate at the next one; nextIsBehind finds a course doubling back', () => {
  let t = addGate(newTrack('test', 'town'), 'square', [10, 0, 20], 0).track; // sf at z 10, g1 north-east of it
  near(headingToNext(t, 'sf'), Math.atan2(10, 10));
  assert.equal(nextIsBehind(t, 0), false);
  t = updateGate(t, 'g1', { position: [0, 0, -20] });
  assert.equal(nextIsBehind(t, 0), true);
  assert.equal(nextIsBehind(reverseStep(t, 0), 0), false, 'flown the other way it is ahead');
});

test('History: undo and redo; an edit after undo drops the redo; no-op edits are not kept', () => {
  const t0 = newTrack('test', 'town');
  const h = new History(t0);
  const t1 = h.apply(addGate(t0, 'square', [0, 0, 30], 0).track);
  h.apply(t1);
  assert.equal(h.canUndo, true);
  assert.equal(h.undo(), t0);
  assert.equal(h.canUndo, false);
  assert.equal(h.redo(), t1);
  h.undo();
  h.apply(addSlot(t0, [5, 0, 0], 0).track);
  assert.equal(h.canRedo, false);
  h.reset(t1);
  assert.equal(h.canUndo, false);
  assert.equal(h.value, t1);
});

test('checkTrack lists what is wrong, by gate, step or slot', () => {
  let t = newTrack('test', 'town');
  const codes = () => checkTrack(t, { groundAt: () => 0, inArea: (x) => Math.abs(x) < 100 }).map((i) => `${i.level}:${i.code}:${i.gate ?? i.slot ?? i.detail}`);
  assert.ok(codes().some((c) => c.startsWith('error:invalid:sequence')), 'a circuit of one gate does not parse');
  t = addGate(t, 'square', [0, -2, 40], 0).track; // buried
  t = addGate(t, 'square', [500, 0, 40], 0).track; // outside
  t = removeStep(t, 2); // g2 unused
  t = addSlot(t, [0.5, 0, 0.5], 0).track;
  t = addSlot(t, [10, 2, 0], 0).track; // floating
  t = addGate(t, 'square', [0, 0, -40], 0).track; // after g1 at z 40, behind it
  const found = codes();
  for (const c of ['error:buried:g1', 'warning:outside:g2', 'warning:unusedGate:g2', 'warning:slotsTogether:s2', 'warning:slotOffGround:s3', 'warning:facesAway:g1']) {
    assert.ok(found.includes(c), `${c} in ${found.join(' ')}`);
  }
  assert.ok(!found.includes('warning:slotOffGround:s1'), 'a slot on the ground is fine');
  assert.equal(canSave(checkTrack(t, { groundAt: () => 0 })), false);
  assert.equal(canSave(checkTrack(findTrack('town-strip-loop')!)), true);
  assert.ok(checkTrack(moveStep(findTrack('town-strip-loop')!, 0, 3)).some((i) => i.code === 'noStartFinish'));
});

test('trackToJson writes the town track exactly as its file, and what it writes parses back', () => {
  const file = readFileSync(new URL('../src/data/tracks/town-strip-loop.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const track = findTrack('town-strip-loop')!;
  assert.equal(trackToJson(track), file);
  const edited = updateGate(reverseStep(track, 2), 'g1', { position: [0.12345, 0, 40], pitch: 0.2 });
  const back = parseTrack(JSON.parse(trackToJson(edited)));
  assert.equal(back.gates[1].position[0], 0.123);
  assert.equal(back.sequence[2].reverse, true);
  assert.equal(back.gates[1].pitch, 0.2);
});

test('testFromStep: a flying run up to a gate, to the end and back through the start/finish', () => {
  const town = findTrack('town-strip-loop')!;
  const whole = testFromStep(town, 0, () => 0);
  assert.equal(whole.layout, 'circuit');
  assert.equal(whole.start, 'flying');
  assert.equal(whole.sequence.length, town.sequence.length);
  const sf = town.gates.find((g) => g.id === 'sf')!;
  near(whole.slots[0].position[2], sf.position[2] - RUN_UP, 1e-6);
  const at = town.sequence.findIndex((s) => s.gate === 'g2'); // found, not counted: the course order changes in the builder
  const run = testFromStep(town, at, () => 0);
  assert.deepEqual(run.sequence.map((s) => s.gate), [...town.sequence.slice(at).map((s) => s.gate), 'sf']);
  assert.equal(run.layout, 'oneWay');
  parseTrack(JSON.parse(JSON.stringify(run)));
  const g2 = town.gates.find((g) => g.id === 'g2')!; // heading east: the run up is west of it
  near(run.slots[0].position[0], g2.position[0] - RUN_UP, 1e-6);
  near(run.slots[0].agl, g2.position[1] + g2.height / 2, 1e-6);
  const bar = testFromStep(town, town.sequence.findIndex((s) => s.gate === 'g5'), () => 0);
  assert.ok(bar.slots[0].agl! > town.gates.find((g) => g.id === 'g5')!.height, 'over a bar passed above');
});

test('testFromSlot keeps that slot alone; the test track goes through a URL hash and is found first', () => {
  const t = addSlot(newTrack('test', 'town'), [3, 0, 0], 0).track;
  assert.deepEqual(testFromSlot(t, 's2').slots.map((s) => s.id), ['s2']);
  const town = findTrack('town-strip-loop')!;
  const changed = { ...town, laps: 7 };
  assert.deepEqual(parseTrack(readTestTrackHash(testTrackHash(changed))), changed);
  assert.equal(readTestTrackHash('#other'), null);
  setTestTrack(changed);
  assert.equal(findTrack('town-strip-loop')!.laps, 7);
  setTestTrack(null);
  assert.equal(findTrack('town-strip-loop')!.laps, town.laps);
});

test('pasteGate: a copy with its size and rules at a new place; a second start/finish is a square', () => {
  const t0 = addGate(newTrack('test', 'town'), 'pole', [0, 0, 30], 0).track;
  const pole = { ...t0.gates.find((g) => g.id === 'g1')!, height: 5, side: 'left' as const, reach: 12 };
  const p = pasteGate(t0, pole, [10, 0, 50], Math.PI / 2);
  const copy = p.track.gates.find((g) => g.id === p.id)!;
  assert.equal(p.id, 'g2');
  assert.deepEqual([copy.kind, copy.height, copy.side, copy.reach], ['pole', 5, 'left', 12]);
  assert.deepEqual(copy.position, [10, 0, 50]);
  near(copy.heading, Math.PI / 2);
  assert.ok(p.track.sequence.some((s) => s.gate === p.id));
  const sf = t0.gates.find((g) => g.kind === 'startFinish')!;
  assert.equal(pasteGate(t0, sf, [0, 0, 0], 0).track.gates.at(-1)!.kind, 'square');
});

test('snapToGrid rounds across the ground and keeps the height', () => {
  assert.deepEqual(snapToGrid([1.26, 3.33, -0.74], 0.5), [1.5, 3.33, -0.5]);
});

test('moveItems moves gates and slots as one; a turn swings them about the pivot', () => {
  let t = newTrack('x', 'town', [0, 0, 0], 0); // sf at [0,0,10], slot s1 at origin
  t = addGate(t, 'square', [0, 2, 20], 0).track; // g1, in the air
  const moved = moveItems(t, [{ type: 'gate', id: 'sf' }, { type: 'gate', id: 'g1' }, { type: 'slot', id: 's1' }], [5, 0, 0]);
  assert.deepEqual(moved.gates.map((g) => g.position), [[5, 0, 10], [5, 2, 20]]);
  assert.deepEqual(moved.slots[0].position, [5, 0, 0]);
  assert.equal(t.gates[0].position[0], 0, 'the old track is unchanged');
  // A quarter turn about the slot: north of it becomes east of it, and the headings turn too.
  const turned = moveItems(t, [{ type: 'gate', id: 'sf' }, { type: 'slot', id: 's1' }], [0, 0, 0], Math.PI / 2, [0, 0, 0]);
  near(turned.gates[0].position[0], 10, 1e-3);
  near(turned.gates[0].position[2], 0, 1e-3);
  near(turned.gates[0].heading, Math.PI / 2);
  near(turned.slots[0].heading, Math.PI / 2);
  assert.deepEqual(turned.gates[1], t.gates[1], 'a gate not picked stays');
});

test('moveItems keeps gates on the ground on a level move; a climb lifts them all', () => {
  let t = newTrack('x', 'town', [0, 0, 0], 0);
  t = addGate(t, 'square', [0, 3, 20], 0).track; // g1: 3 m up, over ground at 0
  const ground = slope((x) => x / 10);
  const items = [{ type: 'gate' as const, id: 'sf' }, { type: 'gate' as const, id: 'g1' }];
  const level = moveItems(t, items, [10, 0, 0], 0, [0, 0, 0], ground);
  assert.equal(level.gates[0].position[1], 1, 'on the ground before, on it after');
  assert.equal(level.gates[1].position[1], 3, 'in the air: its height kept');
  const up = moveItems(t, items, [0, 2, 0], 0, [0, 0, 0], ground);
  assert.deepEqual(up.gates.map((g) => g.position[1]), [2, 5]);
});

test('removeItems deletes several gates, their steps and slots at once', () => {
  let t = newTrack('x', 'town', [0, 0, 0], 0);
  t = addGate(t, 'square', [0, 0, 20], 0).track;
  t = addGate(t, 'square', [0, 0, 30], 0).track;
  t = addSlot(t, [3, 0, 0], 0).track;
  const left = removeItems(t, [{ type: 'gate', id: 'g1' }, { type: 'gate', id: 'g2' }, { type: 'slot', id: 's2' }]);
  assert.deepEqual(left.gates.map((g) => g.id), ['sf']);
  assert.deepEqual(left.sequence, [{ gate: 'sf' }]);
  assert.deepEqual(left.slots.map((s) => s.id), ['s1']);
});

test('twoWayStep toggles a step to either way and back; reverseStep leaves a two-way step; JSON keeps it', () => {
  const track = findTrack('town-strip-loop')!;
  const both = twoWayStep(track, 1);
  assert.equal(both.sequence[1].twoWay, true);
  assert.equal(twoWayStep(both, 1).sequence[1].twoWay, undefined);
  assert.equal(reverseStep(both, 1), both);
  assert.equal(nextIsBehind(both, 1), false);
  assert.equal(parseTrack(JSON.parse(trackToJson(both))).sequence[1].twoWay, true);
});

test('race-only objects: added, changed, copied, moved with a gate and removed; the last one takes the scenery with it', () => {
  const t0 = newTrack('x', 'town', [0, 0, 0], 0);
  const a = addObject(t0, 'tyreWall', [1, 0, 0], 7);
  assert.equal(a.id, 'o1');
  assert.equal(t0.scenery, undefined, 'the old track is unchanged');
  near(a.track.scenery!.objects[0].heading, wrapAngle(7));
  const tilted = updateObject(a.track, 'o1', { heading: 0, pitch: 0.1, scale: 2 });
  const b = duplicateObject(tilted, 'o1', [3, 0, 0]);
  assert.deepEqual(b.track.scenery!.objects[1], { id: 'o2', kind: 'tyreWall', position: [4, 0, 0], heading: 0, pitch: 0.1, scale: 2 });
  assert.deepEqual(updateObject(tilted, 'o1', { pitch: 0, scale: 1 }).scenery!.objects[0], { id: 'o1', kind: 'tyreWall', position: [1, 0, 0], heading: 0 });
  assert.equal(updateObject(t0, 'o1', { pitch: 1 }), t0);
  // On a slope the object follows the ground; its gate and the object left out do not lift.
  const moved = moveItems(b.track, [{ type: 'gate', id: 'sf' }, { type: 'object', id: 'o1' }], [10, 0, 0], 0, [0, 0, 0], slope((x) => (x > 5 ? 2 : 0)));
  assert.deepEqual(moved.scenery!.objects.map((o) => o.position), [[11, 2, 0], [4, 0, 0]]);
  assert.deepEqual(moved.gates[0].position, [10, 2, 10]);
  const saved = parseTrackDraft(JSON.parse(trackToJson(moved)));
  assert.deepEqual(saved.scenery, moved.scenery);
  const bare = removeItems(moved, [{ type: 'object', id: 'o1' }, { type: 'object', id: 'o2' }]);
  assert.ok(!('scenery' in bare));
  assert.equal(bare.gates.length, 1);
  const road = { id: 'o1', kind: 'footpath', points: [{ position: [0, 0, 0] as [number, number, number] }, { position: [5, 0, 0] as [number, number, number] }] };
  const withRoad = { ...t0, scenery: { version: 1, map: 'town', objects: [], roads: [road] } };
  const c = addObject(withRoad, 'pillar', [0, 0, 0], 0);
  assert.equal(c.id, 'o2', 'ids are shared with roads');
  assert.deepEqual(removeItems(c.track, [{ type: 'object', id: 'o2' }]).scenery!.roads, [road]);
});

test('levels: the ground first, then each deck and roof over it, never the object itself', () => {
  const town = { ...findMap('town')!, structures: [
    { kind: 'hangar' as const, x: 100, z: 0, width: 10, length: 10, top: 4, ridge: 6, surface: 'concrete' as const },
  ] };
  const scenery = parseMapObjects({
    version: 1, map: 'town',
    objects: [{ id: 't', kind: 'tyreWall', position: [0, 5, 10], heading: 0 }],
    roads: [
      { id: 'low', kind: 'kartTrack', points: [{ position: [0, 0.05, 0] }, { position: [0, 0.05, 20] }] },
      { id: 'high', kind: 'kartTrack', points: [{ position: [0, 5, 0] }, { position: [0, 5, 20] }] },
    ],
  });
  const at = (x: number, z: number, except?: string) => surfacesOf(town, scenery, except ? [except] : []).levels(x, z).map((y) => Math.round(y * 100) / 100);
  assert.deepEqual(at(0, 10, 't'), [0, 0.05, 5]);
  assert.deepEqual(at(0, 10), [0, 0.05, 5.7], 'another object can stand on it');
  assert.deepEqual(at(50, 0), [0]);
  assert.deepEqual(at(100, 0), [0, 6], 'the ridge');
  assert.deepEqual(at(105 - 1e-6, 0), [0, 4], 'the eaves');
});

test('things follow the surface they stand on: up a ramp, under a deck, off its side, over a bump', () => {
  const map = { ...findMap('town')!, structures: [], bumps: [{ x: 200, z: 0, radius: 20, height: 2 }] };
  const scenery = parseMapObjects({
    version: 1, map: 'town', objects: [],
    roads: [{ id: 'ramp', kind: 'kartTrack', points: [{ position: [0, 0.08, 0] }, { position: [0, 0.08, 10] }, { position: [0, 5.08, 30] }, { position: [0, 5.08, 50] }] }],
  });
  const on = surfacesOf(map, scenery);
  near(on.follow([0, 0.08, 5], 0, 45), 5.08, 0.01);
  near(on.follow([0, 0, -5], 0, 20), 2.58, 0.05); // from the grass onto the road and up it
  assert.equal(on.follow([20, 0, 40], 0, 40), 0, 'from the ground beside it, under the deck');
  assert.equal(on.follow([0, 5.08, 40], 20, 40), 0, 'off its side, to the ground');
  assert.equal(on.follow([0, 3, 40], 0, 45), undefined, 'in the air');
  near(on.follow([170, 0, 0], 200, 0), 2, 1e-6);

  // Up the ramp: nose up as the road is; facing back down it, nose down; across it, leaning.
  const grade = Math.atan2(5, 20);
  near(on.tiltAt([0, 2.58, 20], 0).pitch, grade, 0.01);
  near(on.tiltAt([0, 2.58, 20], Math.PI).pitch, -grade, 0.01);
  near(Math.abs(on.tiltAt([0, 2.58, 20], Math.PI / 2).roll), grade, 0.01);
  assert.deepEqual(on.tiltAt([3.9, 5.08, 40], 0), { pitch: 0, roll: 0 }, 'beside a drop');

  const track = addObject({ ...newTrack('x', 'town'), scenery }, 'tyreWall', [0, 2.58, 20], 0).track;
  const upright = moveItems(track, [{ type: 'object', id: 'o1' }], [0, 0, 4], 0, [0, 0, 0], on).scenery!.objects[0];
  near(upright.position[1], 3.58, 0.02);
  assert.equal(upright.pitch, undefined);
  const laid = updateObject(track, 'o1', on.tiltAt([0, 2.58, 20], 0));
  const turned = moveItems(laid, [{ type: 'object', id: 'o1' }], [0, 0, 0], Math.PI, [0, 0, 20], on).scenery!.objects[0];
  near(turned.pitch, -grade, 0.01);
  const flat = moveItems(laid, [{ type: 'object', id: 'o1' }], [0, 0, 20], 0, [0, 0, 0], on).scenery!.objects[0];
  assert.ok(!('pitch' in flat), 'level again on the flat deck');
  const leaning = updateObject(track, 'o1', { pitch: 0.8 });
  near(moveItems(leaning, [{ type: 'object', id: 'o1' }], [0, 0, 20], 0, [0, 0, 0], on).scenery!.objects[0].pitch, 0.8);
});
