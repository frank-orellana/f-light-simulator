import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ComponentAirplane } from '../src/airplane.ts';
import { cadetSpec } from '../src/aircraft.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { mix, surfaces, type MixerSpec } from '../src/mixer.ts';
import { FLAT_WORLD } from '../src/world.ts';

const CADET = cadetSpec();

const mixed = (c: Partial<Controls>, m: MixerSpec = {}) => mix({ ...NEUTRAL, ...c }, m, surfaces());

test('the normal setup: right roll raises the right aileron, up elevator raises the tail, right rudder', () => {
  assert.deepEqual(mixed({ roll: 1, pitch: 0.5, yaw: 0.5, throttle: 0.3 }),
    { aileronLeft: 1, aileronRight: -1, tailLeft: -0.5, tailRight: -0.5, rudder: -0.5, flap: 0, throttle: 0.3 });
});

test('aileron differential: the down-going aileron moves less, both ways', () => {
  assert.deepEqual(mixed({ roll: 1 }, { differential: 0.4 }), { ...mixed({}), aileronLeft: 0.6, aileronRight: -1 });
  assert.deepEqual(mixed({ roll: -1 }, { differential: 0.4 }), { ...mixed({}), aileronLeft: -1, aileronRight: 0.6 });
});

test('flaperons: both ailerons drop with the flaps lever, roll still works and stays within throw', () => {
  const m = { flaperon: 0.5 };
  const flaps = { aux: { flaps: 1 } };
  assert.deepEqual([mixed(flaps, m).aileronLeft, mixed(flaps, m).aileronRight], [0.5, 0.5]);
  const rolled = mixed({ ...flaps, roll: 1 }, m);
  assert.deepEqual([rolled.aileronLeft, rolled.aileronRight], [1, -0.5]);
  assert.equal(mixed(flaps).aileronLeft, 0); // no flaperon mix, no effect
});

test('throttle curve: straight lines between evenly spaced points', () => {
  const m = { throttleCurve: [0, 0.6, 1] };
  assert.deepEqual([0, 0.25, 0.5, 1, 1.2].map((t) => mixed({ throttle: t }, m).throttle), [0, 0.3, 0.6, 1, 1]);
});

test('V-tail: elevator moves both halves together, rudder moves them opposite; no fin', () => {
  const m: MixerSpec = { tail: 'vTail' };
  assert.deepEqual(mixed({ pitch: 1 }, m), { ...mixed({}, m), tailLeft: -1, tailRight: -1 });
  assert.deepEqual(mixed({ yaw: 1 }, m), { ...mixed({}, m), tailLeft: -1, tailRight: 1 });
  assert.deepEqual(mixed({ pitch: 1, yaw: 1 }, m), { ...mixed({}, m), tailLeft: -1, tailRight: 0 }); // clamped
});

test('a V-tail Cadet flies: up pitches up, right rudder yaws right, both like the normal tail', () => {
  const angle = 0.6; // about 35° from flat; the halves together give the old stabiliser's lift and fin's side force
  const vTail = {
    ...CADET,
    stabiliser: { ...CADET.stabiliser, span: 0.62, dihedral: angle },
    fin: undefined,
    mixer: { tail: 'vTail' as const },
  };
  for (const [c, axis, sign] of [[{ pitch: 0.5 }, 0, -1], [{ yaw: 1 }, 1, 1]] as const) {
    const m = new ComponentAirplane(vTail);
    Object.assign(m.state, { onGround: false });
    m.state.position[1] = 300;
    m.state.velocity[2] = 13;
    for (let i = 0; i < 0.3 * 240; i++) m.step({ ...NEUTRAL, throttle: 0.55, ...c }, 1 / 240, FLAT_WORLD);
    assert.ok(m.state.rates[axis] * sign > 0.3, `axis ${axis}: ${m.state.rates[axis]}`);
  }
});
