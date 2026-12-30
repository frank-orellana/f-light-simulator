// The menu's aircraft turns evenly, or stands still.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTurning } from '../src/render/turning.ts';

/** What it turns in each frame of so many ms, 60 a second. */
function turned(turning: ReturnType<typeof createTurning>, from: number, ms: number, may = true) {
  const steps: number[] = [];
  for (let now = from; now < from + ms; now += 1000 / 60) steps.push(turning.step(now, may));
  return steps;
}

test('it stands still while the flight is made ready, then turns, slowly at first', () => {
  let busy = true;
  const turning = createTurning(() => busy);
  assert.ok(turned(turning, 1000, 3000).every((step) => step === 0));
  busy = false;
  const steps = turned(turning, 4000, 2000);
  assert.equal(steps[0], 0);
  assert.ok(steps[2] > 0 && steps[2] < steps[60] / 5);
  assert.ok(Math.abs(steps[60] * 60 - 0.25) < 1e-6);
});

test('it turns in the end though the flight never gets ready', () => {
  const steps = turned(createTurning(() => true), 1000, 17_000);
  assert.equal(steps[60 * 14], 0);
  assert.ok(steps.at(-1)! > 0);
});

test('held, it stands still, and a frame that took long turns it no more than a tenth of a second', () => {
  const turning = createTurning(() => false);
  assert.ok(turned(turning, 1000, 500, false).every((step) => step === 0));
  turned(turning, 2000, 2000);
  assert.ok(turning.step(9000, true) <= 0.025 + 1e-9);
});
