import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doesWhatTheDefaultDoes } from '../src/controllers/defaults.ts';
import { remapMode, type Mapping } from '../src/input.ts';

/** A gamepad's setup as the database holds it, with its calibration. */
const usual = (): Mapping => ({
  roll: { channel: 2, rest: 0, min: -1, max: 1, sign: 1, dead: 0.08 },
  pitch: { channel: 3, rest: 0, min: -1, max: 1, sign: 1, dead: 0.08 },
  throttle: { channel: 1, rest: 0, min: -1, max: 1, sign: -1, dead: 0.08, springs: true },
  flightMode: { channel: 4, rest: 0, min: 0, max: 1, sign: 1, step: true },
  flaps: { channel: 9, rest: 0, min: 0, max: 1, sign: 1, step: true, opposite: { channel: 8, rest: 0, min: 0, max: 1, sign: 1 } },
  brake: { channel: 10, rest: 0, min: 0, max: 1, sign: 1 },
});
/** Deep copy, so each test changes its own. */
const copy = (m: Mapping): Mapping => JSON.parse(JSON.stringify(m));

test('the defaults do what the defaults do', () => {
  assert.equal(doesWhatTheDefaultDoes(usual(), usual()), true);
});

test('calibration alone is not a change: centre, range and dead zone', () => {
  const m = copy(usual());
  m.roll = { ...m.roll!, rest: 0.12, min: -0.9, max: 0.8, dead: 0.2 };
  m.pitch = { ...m.pitch!, rest: -0.05, dead: 0 };
  m.throttle = { ...m.throttle!, rest: 0.4, min: -0.7, dead: undefined };
  m.brake = { ...m.brake!, max: 0.6 };
  m.flaps = { ...m.flaps!, opposite: { ...m.flaps!.opposite!, min: 0.1 } };
  assert.equal(doesWhatTheDefaultDoes(m, usual()), true);
});

test('a button moved to another channel is a change', () => {
  const m = copy(usual());
  m.brake = { ...m.brake!, channel: 11 };
  assert.equal(doesWhatTheDefaultDoes(m, usual()), false);
});

test('a direction turned round is a change, on a stick and on a switch', () => {
  const stick = copy(usual());
  stick.pitch = { ...stick.pitch!, sign: -1 };
  assert.equal(doesWhatTheDefaultDoes(stick, usual()), false);
  const aux = copy(usual());
  aux.brake = { ...aux.brake!, sign: -1 };
  assert.equal(doesWhatTheDefaultDoes(aux, usual()), false);
});

test('the way a control works is a change: a step, a split pair, the other way of a pair', () => {
  const step = copy(usual());
  step.flightMode = { ...step.flightMode!, step: false };
  assert.equal(doesWhatTheDefaultDoes(step, usual()), false);
  const pair = copy(usual());
  pair.flaps = { ...pair.flaps!, opposite: undefined };
  assert.equal(doesWhatTheDefaultDoes(pair, usual()), false);
  const other = copy(usual());
  other.flaps = { ...other.flaps!, opposite: { ...other.flaps!.opposite!, channel: 7 } };
  assert.equal(doesWhatTheDefaultDoes(other, usual()), false);
});

test('a control removed or added is a change', () => {
  const removed = copy(usual());
  delete removed.brake;
  assert.equal(doesWhatTheDefaultDoes(removed, usual()), false);
  const added: Mapping = { ...copy(usual()), gear: { channel: 6, rest: 0, min: 0, max: 1, sign: 1, step: true } };
  assert.equal(doesWhatTheDefaultDoes(added, usual()), false);
});

test('another stick mode is not a change once the default is put in that mode', () => {
  const mode2 = remapMode(usual(), 2, 4);
  assert.equal(doesWhatTheDefaultDoes(mode2, remapMode(usual(), 2, 4)), true);
  // Not put in the mode, the same sticks read as changed: the dialog does the remap first.
  assert.equal(doesWhatTheDefaultDoes(mode2, usual()), false);
});

test('the stick power kept on a stick that springs back is the way it works', () => {
  const m = copy(usual());
  m.throttle = { ...m.throttle!, fromRest: true };
  assert.equal(doesWhatTheDefaultDoes(m, usual()), false);
});

test('an empty mapping is not the default of any controller', () => {
  assert.equal(doesWhatTheDefaultDoes({}, usual()), false);
  assert.equal(doesWhatTheDefaultDoes({}, {}), true);
});
