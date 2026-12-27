import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Quat, Vec3 } from '../src/math.ts';
import {
  GHOST_RATE, LapRecorder, decodeGhost, encodeGhost, ghostPose, type Ghost,
} from '../src/race/recording.ts';

const level: Quat = [0, 0, 0, 1];
const yaw = (a: number): Quat => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

/** A lap flown along +z at 10 m/s for `seconds`, sampled at 60 frames a second. */
function fly(rec: LapRecorder, seconds: number, from = 0) {
  for (let f = 0; f * (1 / 60) <= seconds; f++) {
    const t = from + f / 60;
    rec.sample(t, [0, 2, 10 * t], yaw(t));
  }
}

test('a lap is kept at GHOST_RATE, ends where the aircraft is, and plays back in between', () => {
  const rec = new LapRecorder();
  fly(rec, 2.99);
  const ghost = rec.finishLap(3, 3.5, [0, 2, 30], yaw(3))!;
  const count = ghost.samples.length / 8;
  assert.ok(Math.abs(count - (3 * GHOST_RATE + 1)) <= 1, `${count} samples`);
  assert.equal(ghost.samples.at(-8), 3, 'the last sample is at the lap\'s end');
  assert.equal(ghost.lapTime, 3.5);
  const p: Vec3 = [0, 0, 0], q: Quat = [0, 0, 0, 1];
  assert.equal(ghostPose(ghost, 1.234, p, q), true);
  assert.ok(Math.abs(p[2] - 12.34) < 0.05, `z ${p[2]}`);
  assert.ok(Math.abs(q[1] - Math.sin(1.234 / 2)) < 1e-3);
  assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-9, 'unit quaternion');
  assert.equal(ghostPose(ghost, 3.01, p, q), false, 'done after its end');
  assert.equal(ghostPose(ghost, -0.1, p, q), false);
});

test('the clock going back (a restart) starts the recording over; a lap too short is no ghost', () => {
  const rec = new LapRecorder();
  fly(rec, 5);
  fly(rec, 1); // restarted: clock back at 0
  const ghost = rec.finishLap(1.1, 1.1, [0, 2, 11], level)!;
  assert.ok(ghost.samples.at(-8) === 1.1 && ghost.samples[0] === 0);
  assert.ok(ghost.samples.length / 8 <= GHOST_RATE * 1.1 + 2);
  assert.equal(new LapRecorder().finishLap(1, 1, [0, 0, 0], level), undefined);
});

test('orientation interpolates the short way round', () => {
  const ghost: Ghost = { version: 1, lapTime: 1, samples: [0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, -1] };
  const q: Quat = [0, 0, 0, 0];
  ghostPose(ghost, 0.5, [0, 0, 0], q);
  assert.ok(Math.abs(Math.abs(q[3]) - 1) < 1e-9, 'q and -q are the same turn: no flip through zero');
});

test('ghosts are stored rounded and checked when read back', () => {
  const rec = new LapRecorder();
  fly(rec, 2);
  const ghost = rec.finishLap(2.0004, 2.123456, [0.123456, 2, 20.004], yaw(2))!;
  const back = decodeGhost(encodeGhost(ghost))!;
  assert.equal(back.lapTime, 2.123);
  assert.equal(back.samples.length, ghost.samples.length);
  for (let i = 0; i < ghost.samples.length; i++) assert.ok(Math.abs(back.samples[i] - ghost.samples[i]) < 0.006);
  assert.equal(decodeGhost(null), undefined);
  assert.equal(decodeGhost('{oops'), undefined);
  assert.equal(decodeGhost(JSON.stringify({ ...ghost, version: 99 })), undefined);
  assert.equal(decodeGhost(JSON.stringify({ ...ghost, samples: ghost.samples.slice(0, 13) })), undefined);
  const backwards = [...ghost.samples];
  backwards[8] = -5;
  assert.equal(decodeGhost(JSON.stringify({ ...ghost, samples: backwards })), undefined);
});
