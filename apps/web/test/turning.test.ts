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
  assert.ok(steps[8] > 0 && steps[8] < steps[70] / 5);
  assert.ok(Math.abs(steps[70] * 60 - 0.25) < 1e-6);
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

test('it waits for frames in time, but not for long', () => {
  let busy = true;
  const turning = createTurning(() => busy);
  turning.step(1000, true);
  busy = false;
  const at = (now: number) => turning.step(now, true);
  for (const now of [1100, 1117, 1134, 1234, 1251, 1268, 1285]) assert.equal(at(now), 0, String(now)); // late again at 1234
  assert.ok(turning.calming());
  at(1302);
  assert.ok(!turning.calming());
  assert.ok(at(1319) > 0);
  const slow = createTurning(() => busy);
  busy = true;
  slow.step(1000, true);
  busy = false;
  const steps = Array.from({ length: 12 }, (_, i) => slow.step(1100 + 100 * i, true));
  assert.equal(steps[6], 0);
  assert.ok(steps[9] > 0);
});

test('covered or held while it waits for frames in time, it is not drawn for that', () => {
  let busy = true;
  const turning = createTurning(() => busy);
  turning.step(1000, true);
  busy = false;
  turning.step(1017, true);
  assert.ok(turning.calming());
  turning.step(1034, false);
  assert.ok(!turning.calming());
  assert.ok(turned(turning, 1050, 1000).at(-1)! > 0);
});
