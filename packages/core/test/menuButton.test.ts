import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultMenuChannel, type Binding } from '../src/input.ts';

const pad = { standard: true, axes: 4, buttons: 17 };
const button = (channel: number): Binding => ({ channel, rest: 0, min: 0, max: 1, sign: 1 });

test('B opens the flight menu only when free on a standard pad', () => {
  assert.equal(defaultMenuChannel(undefined, pad, 1), 5);
  assert.equal(defaultMenuChannel({ brake: button(5) }, pad, 1), null);
  assert.equal(defaultMenuChannel({ menu: button(8) }, pad, 1), null);
  assert.equal(defaultMenuChannel(undefined, { ...pad, standard: false }, 1), null);
});

test("a standard gamepad's Start opens the menu when nothing else uses it", () => {
  assert.equal(defaultMenuChannel(undefined, pad), 13);
  assert.equal(defaultMenuChannel({ roll: button(0) }, pad), 13);
});

test('the player binding wins over Start', () => {
  assert.equal(defaultMenuChannel({ menu: button(12) }, pad), null);
  assert.equal(defaultMenuChannel({ reset: button(13) }, pad), null);
  assert.equal(defaultMenuChannel({ flaps: { ...button(10), opposite: button(13) } }, pad), null);
});

test('only on a standard gamepad with a Start button', () => {
  assert.equal(defaultMenuChannel(undefined, { ...pad, standard: false }), null);
  assert.equal(defaultMenuChannel(undefined, { ...pad, buttons: 8 }), null);
});
