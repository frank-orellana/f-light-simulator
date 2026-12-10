import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAircraft } from '../src/aircraft.ts';
import { cameraTilt, hasSetup, normalizeSetups, withSetup } from '../src/setup.ts';

const whoop = findAircraft('whoop')!.flight!.look;
const cadet = findAircraft('cadet')!.flight!.look;

test("a drone's FPV camera angle: its own until set, then the player's", () => {
  assert.equal(cameraTilt(whoop), 20);
  assert.equal(cameraTilt(whoop, { cameraTilt: 12 }), 12);
  assert.ok(Math.abs(withSetup(whoop, { cameraTilt: 12 }).cockpit.fpv!.tilt - 12 * Math.PI / 180) < 1e-9);
  assert.equal(withSetup(whoop, {}), whoop);
  // Airplanes have no FPV camera: nothing to set.
  assert.equal(cameraTilt(cadet), undefined);
  assert.equal(withSetup(cadet, { cameraTilt: 30 }), cadet);
  assert.ok(hasSetup(whoop) && !hasSetup(cadet));
});

test('stored setups: kept when valid, clamped to the range, dropped otherwise', () => {
  assert.deepEqual(normalizeSetups({ whoop: { cameraTilt: 15 }, a: { cameraTilt: 99 }, b: { cameraTilt: 'x' }, c: null }), {
    whoop: { cameraTilt: 15 }, a: { cameraTilt: 60 },
  });
  assert.deepEqual(normalizeSetups(undefined), {});
  assert.deepEqual(normalizeSetups([1]), {});
});
