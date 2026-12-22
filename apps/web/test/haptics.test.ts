import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buzz } from '../src/input/haptics.ts';

test('a VR remote pulses its one motor with the stronger strength', () => {
  const calls: number[][] = [];
  assert.equal(buzz({ hapticActuators: [{ async pulse(...a) { calls.push(a); } }], vibrationActuator: null }, 'crash'), true);
  assert.deepEqual(calls, [[1, 450]]);
});

test('a gamepad plays dual-rumble, listed or in a browser that lists nothing', () => {
  for (const effects of [undefined, ['dual-rumble', 'trigger-rumble']]) {
    const calls: unknown[] = [];
    assert.equal(buzz({ vibrationActuator: { effects, async playEffect(...a) { calls.push(a); } } }, 'missed'), true);
    assert.deepEqual(calls, [['dual-rumble', { duration: 300, strongMagnitude: 0.6, weakMagnitude: 0 }]]);
  }
});

test('a controller that cannot vibrate, or refuses, is left alone', async () => {
  assert.equal(buzz(null, 'gate'), false);
  assert.equal(buzz({}, 'gate'), false);
  assert.equal(buzz({ hapticActuators: [], vibrationActuator: null }, 'gate'), false);
  assert.equal(buzz({ vibrationActuator: { effects: [], playEffect: () => assert.fail('not listed') } }, 'gate'), false);
  buzz({ vibrationActuator: { playEffect: () => Promise.reject(new Error('InvalidStateError')) } }, 'gate');
  assert.equal(buzz({ hapticActuators: [{ pulse() { throw new Error('gone'); } }] }, 'gate'), false);
  await new Promise((done) => setTimeout(done, 5)); // an unhandled rejection would fail the test
});
