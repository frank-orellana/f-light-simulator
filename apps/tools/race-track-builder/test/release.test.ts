import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import '@f-light/core/model/models';
import { parseMapObjects, type MapObjects } from '@f-light/core/props';
import type { TrackProblem } from '@f-light/core/race/check';
import { parseTrack } from '@f-light/core/race/track';
import { checkRelease, raceChanges, sceneryChanges } from '../src/release.ts';

const data = join(import.meta.dirname, '../../../../packages/core/src/data');
const town = parseMapObjects(JSON.parse(readFileSync(join(data, 'maps/town/objects.json'), 'utf8')));
const race = parseTrack(JSON.parse(readFileSync(join(data, 'tracks/town-karting.json'), 'utf8')));

test('what a release changes: objects, roads and gates counted, rules apart, a tilt of 0 is nothing', () => {
  const [first, second, ...rest] = town.objects;
  const now = { ...town, objects: [{ ...first, pitch: 0 }, { ...second, heading: second.heading + 1 }, ...rest.slice(1), { ...first, id: 'new' }] };
  const { objects, roads } = sceneryChanges(town, now);
  assert.deepEqual([objects, roads], [{ added: 1, changed: first.pitch ? 2 : 1, removed: 1 }, undefined]);
  assert.deepEqual(raceChanges(null, race), { fresh: true });
  assert.deepEqual(Object.values(raceChanges(race, structuredClone(race))).filter(Boolean), []);
  const gates = race.gates.map((g, i) => (i ? g : { ...g, width: g.width + 1 }));
  assert.deepEqual(raceChanges(race, { ...race, gates }).gates, { added: 0, changed: 1, removed: 0 });
  const laps = raceChanges(race, { ...race, laps: race.laps + 1 });
  assert.deepEqual([laps.rules, laps.gates], [true, undefined]);
});

test('a race released alone is checked on the released scenery, and on the draft only to warn', () => {
  const draft = { ...town, objects: [] };
  const error = [{ level: 'error', code: 'buried' }] as unknown as TrackProblem[];
  const on = (bad: MapObjects) => (scenery: MapObjects) => (scenery === bad ? error : []);
  assert.deepEqual(checkRelease(on(town), town, draft, false), { problems: error, needsDraft: true, breaksLater: false });
  assert.deepEqual(checkRelease(on(town), town, draft, true), { problems: [], needsDraft: false, breaksLater: false });
  assert.deepEqual(checkRelease(on(draft), town, draft, false), { problems: [], needsDraft: false, breaksLater: true });
  assert.deepEqual(checkRelease(on(town), town, null, false), { problems: error, needsDraft: false, breaksLater: false });
  assert.deepEqual(checkRelease(() => error, town, draft, false), { problems: error, needsDraft: false, breaksLater: false });
});
