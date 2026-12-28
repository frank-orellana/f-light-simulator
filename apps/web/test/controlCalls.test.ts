import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEUTRAL, type Controls } from '@f-light/core/input';
import { createControlCalls, type Flown } from '../src/input/controlCalls.ts';

const PLANE: Flown = { category: 'airplane', flapMax: Math.PI / 6, trim: 0, onGround: true };
const DRONE: Flown = { category: 'drone', flapMax: 0, trim: 0, onGround: true };
const aux = (a: Controls['aux']): Controls => ({ ...NEUTRAL, aux: a });

test('a switch says what it did, on and off; one already on when the flight starts says nothing', () => {
  const calls = createControlCalls();
  assert.equal(calls.next(aux({ parkingBrake: 1 }), PLANE), undefined);
  assert.equal(calls.next(aux({ parkingBrake: 1 }), PLANE), undefined);
  assert.deepEqual(calls.next(aux({ parkingBrake: 0 }), PLANE), { control: 'parkingBrake', on: false });
  assert.deepEqual(calls.next(aux({ parkingBrake: 0, engineStop: 1 }), PLANE), { control: 'engineStop', on: true });
  // A reset lets go of every switch the keys and buttons held: not a press.
  assert.equal(calls.next(NEUTRAL, PLANE), undefined);
  // The game moves one itself.
  calls.rest();
  assert.equal(calls.next(aux({ engineStop: 1 }), PLANE), undefined);
});

test('one button for the flaps and turtle mode says only what the aircraft flown has', () => {
  const calls = createControlCalls(), both = aux({ flaps: 1 / 3, turtle: 1 });
  calls.next(NEUTRAL, DRONE);
  assert.deepEqual(calls.next(both, DRONE), { control: 'turtle', on: true });
  assert.equal(calls.next(both, DRONE), undefined);
  calls.rest();
  calls.next(NEUTRAL, PLANE);
  assert.deepEqual(calls.next(both, PLANE), { control: 'flaps', degrees: 10 });
  assert.equal(calls.next(aux({ flaps: 1 / 3 + 0.01, turtle: 1 }), PLANE), undefined, 'a knob\'s noise');
  assert.deepEqual(calls.next(NEUTRAL, PLANE), { control: 'flaps', degrees: 0 });
});

test('held controls are called once, as they are pressed; the trim in steps as it turns', () => {
  const calls = createControlCalls();
  calls.next(NEUTRAL, PLANE);
  assert.deepEqual(calls.next(aux({ brake: 1 }), PLANE), { control: 'brake', on: true });
  assert.equal(calls.next(aux({ brake: 1 }), PLANE), undefined);
  assert.equal(calls.next(NEUTRAL, PLANE), undefined);
  assert.equal(calls.next(aux({ brake: 1 }), { ...PLANE, onGround: false }), undefined, 'in the air it brakes nothing');
  assert.equal(calls.next(aux({ trim: 1 }), { ...PLANE, trim: 0.01 }), undefined);
  assert.deepEqual(calls.next(aux({ trim: 1 }), { ...PLANE, trim: 0.05 }), { control: 'trim', percent: 5 });
});

test('flaps past one notch are called once, on the ground or water with the power at half or more', () => {
  const calls = createControlCalls(), power = (throttle: number, flaps: number, onGround = true, flown: Flown = PLANE) =>
    calls.next({ ...aux({ flaps }), throttle }, { ...flown, onGround });
  calls.next(NEUTRAL, PLANE);
  assert.deepEqual(power(0.2, 2 / 3), { control: 'flaps', degrees: 20 });
  assert.equal(power(0.2, 2 / 3), undefined, 'low power: no warning');
  assert.deepEqual(power(0.6, 2 / 3), { control: 'takeoffFlaps' }, 'power comes on with the flaps too far down');
  assert.equal(power(0.9, 2 / 3), undefined, 'called once, not again while it lasts');
  // One notch is right for a take-off: no warning.
  assert.deepEqual(power(0.9, 1 / 3), { control: 'flaps', degrees: 10 });
  assert.equal(power(0.9, 1 / 3), undefined);
  // In the air, flaps down are not a take-off.
  const air = createControlCalls();
  air.next(NEUTRAL, PLANE);
  assert.deepEqual(air.next({ ...aux({ flaps: 2 / 3 }), throttle: 0.9 }, { ...PLANE, onGround: false }), { control: 'flaps', degrees: 20 });
  assert.equal(air.next({ ...aux({ flaps: 2 / 3 }), throttle: 0.9 }, { ...PLANE, onGround: false }), undefined);
});
