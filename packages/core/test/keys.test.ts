import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineInputs, DigitalSticks, DIGITAL_START, NEUTRAL, rampsLikeKeys } from '../src/input.ts';
import { AUX_GROUPS } from '../src/auxGroups.ts';
import { bindKey, defaultKeyRates, defaultKeys, KEY_ACTIONS, KEY_GROUPS, KEY_SWITCHES, normalizeKeyRates, normalizeKeys } from '../src/keys.ts';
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

test('every default key is different, and keys saved before flight mode get its default', () => {
  const codes = Object.values(defaultKeys());
  assert.equal(new Set(codes).size, codes.length);
  assert.equal(normalizeKeys({ view: 'KeyC' }).flightMode, 'KeyM');
  assert.equal(normalizeKeys({ view: 'KeyC' }).brake, 'KeyB');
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

test('key rates: defaults are the built-in feel; stored ones kept within range', () => {
  assert.deepEqual(migrateProfile({ version: 2 }).keyRates, defaultKeyRates());
  assert.deepEqual(defaultKeyRates(), { ...DIGITAL_START, throttle: 1 });
  assert.deepEqual(normalizeKeyRates({ roll: 0.3, pitch: 5, yaw: 'x', throttle: 0 }), {
    roll: 0.3, pitch: 1, yaw: DIGITAL_START.yaw, throttle: 0.25,
  });
});

test('a key press starts at the player rate and climbs to full; above full it stays', () => {
  const ramp = new DigitalSticks();
  assert.equal(ramp.read('roll', 1, 0, 0.3), 0.3);
  assert.equal(ramp.read('roll', 1, 1, 0.3), 1); // held past the ramp
  assert.equal(ramp.read('pitch', -1, 0, 0.6), -0.6);
  assert.equal(ramp.read('pitch', -1, 1, 0.6), -0.6); // pitch's full (0.4) is below: it stays
  assert.equal(new DigitalSticks().read('roll', 1, 0), DIGITAL_START.roll); // no rate: the default
});

test('keys added later: their default, or none when a saved key already holds it', () => {
  assert.equal(normalizeKeys({ view: 'KeyC' }).arm, 'KeyE');
  const keys = normalizeKeys({ reset: 'KeyE' });
  assert.equal(keys.reset, 'KeyE');
  assert.equal(keys.arm, '');
});

test('the Controls menu groups every key once, in the controller setup groups', () => {
  const grouped = Object.values(KEY_GROUPS).flat();
  assert.deepEqual([...grouped].sort(), [...KEY_ACTIONS].sort());
  for (const name of KEY_SWITCHES) {
    const group = (Object.keys(AUX_GROUPS) as (keyof typeof AUX_GROUPS)[]).find((g) => (AUX_GROUPS[g] as readonly string[]).includes(name))!;
    assert.ok((KEY_GROUPS[group] as readonly string[]).includes(name), `${name} in ${group}`);
  }
});

test('arm: any input that arms the motors arms them (the keyboard over a switch that reads off)', () => {
  const radio = { ...NEUTRAL, aux: { arm: 0, turtle: 0 } };
  const keys = { ...NEUTRAL, aux: { arm: 1, turtle: 1 } };
  assert.deepEqual(combineInputs([keys, radio]).aux, { arm: 1, turtle: 0 });
});

test('the keyboard throttle stays where it is put, or springs back to the middle', async () => {
  const { stepKeyThrottle, SPRING_THROTTLE_REST, normalizeKeyRates } = await import('../src/keys.ts');
  assert.equal(stepKeyThrottle(0.8, 0, 1, 0.1), 0.8);
  assert.ok(Math.abs(stepKeyThrottle(0.8, 1, 1, 0.1) - 0.9) < 1e-9);
  assert.ok(Math.abs(stepKeyThrottle(0.8, 0, 1, 0.1, true) - 0.6) < 1e-9);
  assert.equal(stepKeyThrottle(0.55, 0, 1, 0.1, true), SPRING_THROTTLE_REST);
  assert.ok(Math.abs(stepKeyThrottle(0.5, -1, 1, 0.1, true) - 0.4) < 1e-9);
  assert.equal(normalizeKeyRates({ springThrottle: true }).springThrottle, true);
  assert.equal(normalizeKeyRates({ springThrottle: 'yes' }).springThrottle, undefined);
});

test('d-pads and pairs of buttons ramp like keys; sticks and analog pairs do not', () => {
  const axes = 4;
  const button = (channel: number) => ({ channel, sign: 1 as const, rest: 0, min: 0, max: 1 });
  assert.equal(rampsLikeKeys({ ...button(6), opposite: button(7) }, axes), true);
  assert.equal(rampsLikeKeys({ ...button(6), opposite: button(2) }, axes), false); // a trigger axis
  assert.equal(rampsLikeKeys({ channel: 0, sign: 1, rest: 0, min: -1, max: 1 }, axes), false);
  assert.equal(rampsLikeKeys({ channel: 9, sign: 1, rest: 0, min: -1, max: 1, hat: 'x' }, axes), true);
  assert.equal(rampsLikeKeys(undefined, axes), false);
});
