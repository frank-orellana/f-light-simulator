import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, WHOOP, CADET } from '../src/aircraft.ts';
import { NEUTRAL } from '../src/input.ts';
import { migrateProfile, defaultProfile } from '../src/profile.ts';
import { FLAT_WORLD } from '../src/world.ts';

const charge = (battery: boolean, flight: Parameters<typeof createFlightModel>[0], seconds: number, throttle: number) => {
  const m = createFlightModel(flight, battery);
  m.reset([0, 0, 0], 0, { agl: 50, speed: flight.model === 'airplane' ? 15 : 0 });
  for (let i = 0; i < seconds * 120; i++) m.step({ ...NEUTRAL, throttle }, 1 / 120, FLAT_WORLD);
  return m.state.power!.charge;
};

test('the battery runs down only when the player chooses it; in minutes on a drone', () => {
  assert.equal(charge(false, { model: 'quad', spec: WHOOP }, 60, 0.5), 1, 'unlimited by default');
  const whoop = charge(true, { model: 'quad', spec: WHOOP }, 60, 0.5);
  assert.ok(whoop < 0.9 && whoop > 0.5, `a minute of a whoop: ${whoop}`);
  assert.ok(charge(true, { model: 'airplane', spec: CADET }, 60, 0.6) < 1, 'an airplane too');
  assert.equal(defaultProfile().realBattery, false);
  assert.equal(migrateProfile({ version: 2, realBattery: true }).realBattery, true);
});
