import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ControlWatch, type ControlProblem, type WatchedFlight } from '../src/controlWatch.ts';

const DT = 1 / 60;
const still: WatchedFlight = { roll: 0, pitch: 0, yaw: 0, throttle: 0, position: [0, 0, 0], crashed: false };
/** Flies for this long; at(t) says how. */
function fly(watch: ControlWatch, seconds: number, at: (t: number) => Partial<WatchedFlight>) {
  const found: ControlProblem[] = [];
  for (let t = 0; t < seconds; t += DT) {
    const p = watch.update(DT, { ...still, ...at(t) });
    if (p) found.push(p);
  }
  return found;
}

test('a control that rests off its middle is told once', () => {
  const found = fly(new ControlWatch(), 60, () => ({ pitch: -0.3 }));
  assert.deepEqual(found.map((p) => p.code), ['control_held']);
  assert.match(found[0].message, /pitch.*-0\.30/);
});

test('ordinary flying tells nothing: sticks that move, a small trim, a long wait on the ground', () => {
  assert.deepEqual(fly(new ControlWatch(), 120, (t) => ({
    roll: Math.sin(t) * 0.5, pitch: 0.3 + Math.sin(t * 2) * 0.05, yaw: 0.1, throttle: 0.8, position: [0, 5, t * 10],
  })), []);
  assert.deepEqual(fly(new ControlWatch(), 120, () => ({ throttle: 0.1 })), []);
});

test('full throttle and still at the start is told; once flown, a landing is not', () => {
  assert.deepEqual(fly(new ControlWatch(), 60, () => ({ throttle: 1 })).map((p) => p.code), ['no_takeoff']);
  assert.deepEqual(fly(new ControlWatch(), 90, (t) => ({ throttle: 1, position: [0, 0, t < 5 ? 0 : t < 10 ? 50 : 0] })), []);
});

test('three quick crashes in a row are told; a longer flight between them starts the count again', () => {
  const crashing = (period: number) => (t: number) => ({ throttle: 1, position: [0, 0, t] as [number, number, number], crashed: t % period > period - 2 });
  assert.deepEqual(fly(new ControlWatch(), 60, crashing(8)).map((p) => p.code), ['crash_loop']);
  assert.deepEqual(fly(new ControlWatch(), 120, crashing(25)), []);
});
