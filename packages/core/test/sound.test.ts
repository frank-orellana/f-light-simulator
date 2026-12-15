import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AircraftState } from '../src/flightModel.ts';
import { migrateProfile } from '../src/profile.ts';
import { DEFAULT_SOUND_VOLUME, normalizeVolume, soundLevels } from '../src/sound.ts';

const state = (patch: Partial<AircraftState>): AircraftState => ({
  position: [0, 0, 0], velocity: [0, 0, 0], orientation: [0, 0, 0, 1], rates: [0, 0, 0],
  onGround: true, crashed: false, ...patch,
});

test('the motor is silent when stopped, louder and higher as it spins up', () => {
  const power = (rpm: number) => ({ rpm, volts: 11, amps: 0, charge: 1, thrust: 0 });
  assert.equal(soundLevels(state({ power: power(0) })).engine, 0);
  const slow = soundLevels(state({ power: power(3000) })), fast = soundLevels(state({ power: power(12000) }));
  assert.equal(fast.engineHz, 400); // two blades at 200 rev/s
  assert.ok(slow.engine > 0 && slow.engine < fast.engine);
  assert.equal(fast.engine, 1);
});

test('the wind grows with airspeed; a crash silences the motor', () => {
  const still = soundLevels(state({})), flying = soundLevels(state({ velocity: [0, 0, 30] }));
  assert.equal(still.wind, 0);
  assert.ok(flying.wind > 0 && flying.windHz > still.windHz);
  const power = { rpm: 9000, volts: 11, amps: 10, charge: 1, thrust: 5 };
  assert.equal(soundLevels(state({ power, crashed: true })).engine, 0);
});

test('a helicopter sounds by its rotor speed', () => {
  const rotor = { rpm: 1, engine: 0.5, governor: true } as AircraftState['rotor'];
  const s = soundLevels(state({ rotor }));
  assert.ok(s.engineHz > 50 && s.engine > 0.3);
});

test('a piston engine sounds its own way; wheels rolling on the ground are heard, not in the air', () => {
  const electric = { rpm: 9000, volts: 11, amps: 10, charge: 1, thrust: 5 };
  const engine = { rpm: 2400, volts: 0, amps: 0, charge: 1, thrust: 500 };
  assert.equal(soundLevels(state({ power: electric })).piston, false);
  assert.equal(soundLevels(state({ power: engine })).piston, true);
  assert.equal(soundLevels(state({ velocity: [0, 0, 0.2] })).roll, 0, 'standing still');
  const slow = soundLevels(state({ velocity: [0, 0, 5] })).roll, fast = soundLevels(state({ velocity: [0, 0, 30] })).roll;
  assert.ok(slow > 0 && slow < fast && fast === 1);
  assert.equal(soundLevels(state({ velocity: [0, 0, 30], onGround: false })).roll, 0, 'flying');
  const rotor = { rpm: 1, engine: 0.5, governor: true } as AircraftState['rotor'];
  assert.equal(soundLevels(state({ rotor, velocity: [0, 0, 5] })).roll, 0, 'skids');
});

test('volume: kept within 0..1, the default when missing or bad, and in old profiles', () => {
  assert.equal(normalizeVolume(2), 1);
  assert.equal(normalizeVolume(-1), 0);
  assert.equal(normalizeVolume('x'), DEFAULT_SOUND_VOLUME);
  assert.equal(migrateProfile({ version: 2, updatedAt: 1, controllers: {} }).soundVolume, DEFAULT_SOUND_VOLUME);
  assert.equal(migrateProfile({ version: 2, updatedAt: 1, controllers: {}, soundVolume: 0 }).soundVolume, 0);
});
