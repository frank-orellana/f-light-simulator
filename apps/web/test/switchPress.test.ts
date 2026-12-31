import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SwitchPress } from '../src/input/switchPress.ts';

/** Which reads were presses: [time in ms, value]. */
const presses = (reads: [number, number | undefined][]) => {
  const s = new SwitchPress();
  return reads.filter(([at, value]) => s.read(value, at)).map(([at]) => at);
};

test('a switch that stays: each flip, either way, is one press', () => {
  assert.deepEqual(presses([[0, 1], [16, 1], [1000, -1], [1016, -1], [2000, 1], [2016, 1]]), [1000, 2000]);
});

test('one that springs back: a press as it goes in, none as it is let go', () => {
  assert.deepEqual(presses([[0, -1], [1000, 1], [1200, -1], [2000, 1], [2200, -1]]), [1000, 2000]);
});

test('where it stands at first, or as the radio comes back, is no press', () => {
  assert.deepEqual(presses([[0, 1], [500, undefined], [1000, -1], [1016, -1]]), []);
});
