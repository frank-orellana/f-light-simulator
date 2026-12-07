import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineInputs, NEUTRAL } from '../src/input.ts';
import { bindKey, defaultKeys, normalizeKeys } from '../src/keys.ts';
import { migrateProfile } from '../src/profile.ts';

test('profiles saved before key bindings get the defaults', () => {
  assert.deepEqual(migrateProfile({ version: 2, updatedAt: 1, controllers: {} }).keys, defaultKeys());
});

test('stored keys are kept and bad ones replaced', () => {
  const keys = normalizeKeys({ throttleUp: 'KeyI', view: 7, reset: '' });
  assert.equal(keys.throttleUp, 'KeyI');
  assert.equal(keys.view, 'KeyV');
  assert.equal(keys.reset, 'KeyR');
  assert.deepEqual(normalizeKeys(null), defaultKeys());
});

test('binding a key already in use swaps the two actions', () => {
  const keys = bindKey(defaultKeys(), 'throttleUp', 'KeyS');
  assert.equal(keys.throttleUp, 'KeyS');
  assert.equal(keys.throttleDown, 'KeyW');
  assert.equal(bindKey(defaultKeys(), 'view', 'KeyC').view, 'KeyC');
});

test('inputs add up; throttle takes the highest', () => {
  const radio = { roll: 0.75, pitch: -0.25, yaw: 0, throttle: 0.75 };
  const keys = { roll: 0.5, pitch: 0.5, yaw: -1, throttle: 0.25 };
  assert.deepEqual(combineInputs([radio, keys]), { roll: 1, pitch: 0.25, yaw: -1, throttle: 0.75 });
  assert.deepEqual(combineInputs([radio]), radio);
  assert.deepEqual(combineInputs([]), NEUTRAL);
});

test('aux controls combine by kind: levers take the highest, switches the last input', () => {
  const stick = { ...NEUTRAL };
  const keys = { ...NEUTRAL, aux: { flaps: 0.5, flightMode: 0 } };
  const radio = { ...NEUTRAL, aux: { flaps: 0.25, flightMode: 2 } };
  assert.deepEqual(combineInputs([stick, keys, radio]).aux, { flaps: 0.5, flightMode: 2 });
  assert.equal(combineInputs([stick]).aux, undefined);
});
