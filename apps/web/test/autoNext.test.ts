import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useAutoNext } from '../src/ui/useCalibration.ts';

/** Frames until it moves on by itself, `seconds` apart, after an input was found. */
function framesHeld(t: { mock: { method: typeof import('node:test').mock.method } }, seconds: number) {
  let now = 5000, due = false;
  t.mock.method(performance, 'now', () => now);
  const { tick } = useAutoNext(() => { due = true; });
  tick(true);
  for (let frames = 1; frames < 1000; frames++) {
    now += seconds * 1000;
    tick(false);
    if (due) return frames;
  }
  return Infinity;
}

test('an input held still for three seconds is taken by itself', (t) => {
  const seconds = framesHeld(t, 1 / 60) / 60;
  assert.ok(seconds > 2.9 && seconds < 3.1, `${seconds} s`);
});

test('a frame that hangs for seconds is no input held still: a trigger half pulled is not taken', (t) => {
  assert.ok(framesHeld(t, 4) > 5);
});
