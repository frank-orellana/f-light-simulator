import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT, AIRCRAFT_CATEGORIES, FLIGHT_MODES } from '../src/aircraft.ts';
import { aircraftIn, canFly, firstAircraft } from '../src/menu.ts';
import { isShown, showUnreleased, UNRELEASED, type Unreleased } from '../src/release.ts';

test('every unreleased mode and aircraft exists', () => {
  for (const m of UNRELEASED.modes) assert.ok(FLIGHT_MODES.includes(m), m);
  for (const id of UNRELEASED.aircraft) assert.ok(AIRCRAFT.some((a) => a.id === id), id);
});

test('release builds hide every unreleased mode and aircraft', () => {
  showUnreleased(false);
  for (const m of UNRELEASED.modes) {
    assert.equal(isShown('modes', m), false, m);
    for (const a of AIRCRAFT) assert.equal(canFly(a.id, m), false, `${a.id} in ${m}`);
  }
  for (const id of UNRELEASED.aircraft) {
    assert.equal(isShown('aircraft', id), false, id);
    assert.ok(!AIRCRAFT_CATEGORIES.some((c) => aircraftIn(c).some((a) => a.id === id)), id);
  }
  for (const id of UNRELEASED.maps) assert.equal(isShown('maps', id), false, id);
  // Each type still opens on an aircraft that is shown.
  for (const c of AIRCRAFT_CATEGORIES) {
    const first = firstAircraft(c);
    if (first) assert.ok(isShown('aircraft', first.id), c);
  }
});

test('dev builds show everything', () => {
  showUnreleased(true);
  for (const m of UNRELEASED.modes) assert.ok(isShown('modes', m), m);
  for (const id of UNRELEASED.aircraft) assert.ok(isShown('aircraft', id), id);
  for (const id of UNRELEASED.maps) assert.ok(isShown('maps', id), id);
  for (const c of AIRCRAFT_CATEGORIES) {
    assert.deepEqual(aircraftIn(c).map((a) => a.id), AIRCRAFT.filter((a) => a.category === c).map((a) => a.id));
  }
  showUnreleased(false);
});

test('a listed aircraft or map is hidden only in release builds', () => {
  const list: Unreleased = { modes: [], aircraft: ['racer'], maps: ['town'] };
  showUnreleased(false);
  assert.equal(isShown('aircraft', 'racer', list), false);
  assert.equal(isShown('maps', 'town', list), false);
  assert.ok(isShown('aircraft', 'whoop', list));
  assert.ok(isShown('maps', 'marshfield', list));
  showUnreleased(true);
  assert.ok(isShown('aircraft', 'racer', list));
  assert.ok(isShown('maps', 'town', list));
  showUnreleased(false);
});
