import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAircraft, offeredIn } from '../src/aircraft.ts';
import { backFrom, canFly, firstAircraft, resumeKind, startScreen, stepAircraft } from '../src/menu.ts';

test('the menu opens on the modes the first time, then on the last flight set up', () => {
  assert.equal(startScreen(true, false), 'mode');
  assert.equal(startScreen(false, false), 'select');
  assert.equal(startScreen(true, true), 'select'); // opened during a flight
  assert.equal(startScreen(false, false, 'training'), 'training');
  assert.equal(startScreen(true, true, 'training'), 'training');
  assert.equal(startScreen(false, false, 'race'), 'race');
  assert.equal(startScreen(false, false, 'mission'), 'mission');
  assert.equal(backFrom('maps'), 'select');
  assert.equal(backFrom('maps', 'training'), 'training');
  assert.equal(backFrom('select'), 'mode');
  assert.equal(backFrom('training'), 'mode');
  assert.equal(backFrom('race'), 'mode');
  assert.equal(backFrom('mission'), 'mode');
  assert.equal(backFrom('mode'), undefined);
});

test('aircraft step through their type, flyable or not, and stop at its ends', () => {
  assert.equal(stepAircraft('whoop', 1)?.id, 'racer');
  assert.equal(stepAircraft('whoop', -1), undefined); // the first: nothing before it
  assert.equal(stepAircraft('racer', 1), undefined);
  assert.equal(stepAircraft('cadet', 1)?.id, 'kestrel');
  assert.equal(stepAircraft('tourer', -1)?.id, 'kestrel');
  assert.equal(stepAircraft('nothing', 1), undefined);
  assert.equal(firstAircraft('drone')?.id, 'whoop');
  assert.equal(firstAircraft('helicopter')?.id, 'heliTrainer');
});

test('a flight starts only with a flyable aircraft in a playable mode', () => {
  assert.ok(canFly('whoop', 'freeflight'));
  assert.ok(canFly('cadet', 'training'));
  assert.ok(canFly('heliTrainer', 'freeflight'));
  assert.ok(canFly('heliPiston', 'training'));
  assert.ok(canFly('whoop', 'race'));
  assert.ok(canFly('tourer', 'mission'));
  assert.ok(!canFly('heliTrainer', 'mission'));
  assert.ok(!canFly(undefined, 'freeflight'));
});

test('an aircraft is offered only in its own modes', () => {
  const rc = findAircraft('heliTrainer')!, piston = findAircraft('heliPiston')!;
  assert.ok(offeredIn(rc, 'freeflight') && offeredIn(rc, 'training') && offeredIn(rc, 'race') && !offeredIn(rc, 'mission'));
  assert.ok(offeredIn(piston, 'mission') && !offeredIn(piston, 'race'));
  assert.ok(offeredIn(findAircraft('cadet')!, 'race')); // no list: every mode
});

test('a paused run resumes as it was, with another aircraft of its type, or only starts anew', () => {
  const flight = { aircraft: 'whoop', mode: 'freeflight' as const, map: 'marshfield' };
  assert.equal(resumeKind(flight, flight), 'same');
  assert.equal(resumeKind(flight, { ...flight, aircraft: 'racer' }), 'swap');
  assert.equal(resumeKind(flight, { ...flight, aircraft: 'cadet' }), undefined); // another category
  assert.equal(resumeKind(flight, { ...flight, map: 'town' }), undefined);
  assert.equal(resumeKind(flight, { ...flight, mode: 'race' }), undefined);
  assert.equal(resumeKind({ ...flight, map: undefined }, flight, 'marshfield'), 'same'); // the default map
  const lesson = { aircraft: 'cadet', mode: 'training' as const, map: 'town', tutorial: 'a' };
  assert.equal(resumeKind(lesson, lesson), 'same');
  assert.equal(resumeKind(lesson, { ...lesson, tutorial: 'b' }), undefined);
  assert.equal(resumeKind(lesson, { ...lesson, aircraft: 'kestrel' }), undefined); // fixed in a lesson
  const race = { aircraft: 'whoop', mode: 'race' as const, map: 'town', track: 'loop' };
  assert.equal(resumeKind(race, race), 'same');
  assert.equal(resumeKind(race, { ...race, aircraft: 'racer' }), undefined); // fixed in a race
  assert.equal(resumeKind(race, { ...race, track: 'other' }), undefined);
  const mission = { aircraft: 'tourer', mode: 'mission' as const, map: 'town', track: 'town-engine-out' };
  assert.equal(resumeKind(mission, { ...mission, level: 1 }), 'same'); // none is the first
  assert.equal(resumeKind(mission, { ...mission, level: 2 }), undefined);
});
