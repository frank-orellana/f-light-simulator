import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devicesOf, framesIn, graphicsError, inTurns, pickDevice, table, timesOf, type Seen } from './startsStats.ts';

const LISTED = `List of devices attached
R5CR92XQR4B            device product:p3quew model:SM_G998U1 device:p3q transport_id:1
T102664GB21394591939   device product:kPad model:kPad device:kPad transport_id:2
192.168.1.237:5555     device product:kPad model:kPad device:kPad transport_id:3
192.168.1.243:5555     offline transport_id:4

`;

test('a device by its short name: by cable before Wi-Fi, only when ready', () => {
  const devices = devicesOf(LISTED);
  assert.equal(pickDevice('s21', devices), 'R5CR92XQR4B');
  assert.equal(pickDevice('kPad', devices), 'T102664GB21394591939');
  assert.equal(pickDevice('192.168.1.237:5555', devices), '192.168.1.237:5555');
  assert.equal(pickDevice('quest', devices), undefined);
  assert.equal(pickDevice('192.168.1.243:5555', devices), undefined);
});

/** Frames at 100 a second, with one 60 ms late. */
const times = [0, 10, 20, 30, 40, 110, 120, 130, 140, 150];

test('the frames of a stretch: fps, long ones, and those missed at the screen\'s own rate', () => {
  assert.deepEqual(framesIn(times, 0, 150), { fps: 60, over50: 1, late: 6, longest: 70 });
  assert.deepEqual(framesIn([], 0, 100), { fps: 0, over50: 0, late: 0, longest: 0 });
});

const seen: Seen = {
  frames: [1000, 1500, 2500, 3000, 4000, 4010, 4020, 4030],
  xr: [], marks: { fly: 1000, flying: 1500, flight: 4000 }, whole: 0, lost: [], errors: [],
};

test('Fly to the flight, and the frames from there', () => {
  const t = timesOf(seen, 20);
  assert.equal(t.scene, undefined);
  assert.equal(t.flight, 3);
  assert.equal(t.fps, 100);
});

test('in VR from the menu the headset\'s first picture of the world counts', () => {
  const t = timesOf({ ...seen, frames: [], xr: [[2000, 5], [3000, 30], [3010, 30], [5000, 30]] }, 0.01, 'menu');
  assert.equal(t.scene, 2);
  assert.equal(t.fps, 100);
});

test('builds in turns, each as often first', () => {
  assert.deepEqual(inTurns(['a', 'b'], 4), ['a', 'b', 'b', 'a', 'a', 'b', 'b', 'a']);
});

test('graphics messages are told from the rest', () => {
  assert.ok(graphicsError('[.WebGL-0x1] GL_INVALID_OPERATION: glDrawElements'));
  assert.ok(graphicsError('WebGL: CONTEXT_LOST_WEBGL: loseContext'));
  assert.ok(!graphicsError('Download the Vue Devtools extension'));
});

test('the table: a row a build, medians and spread, failed starts left out', () => {
  const ok = (build: string, flight: number) => ({ build, errors: [], times: { flight, fps: 60, over50: 2, late: 5, longest: 80 } });
  const rows = table([ok('here', 3), ok('here', 5), { build: 'here', errors: ['x'], failed: 'gone' }], ['here'], {});
  assert.equal(rows.length, 2);
  assert.match(rows[1], /^here +2\/3 +5\.0 \(3\.0-5\.0\) +60 +2 +5 +80 +1$/);
});

test('the table in VR: lost pictures, and in how many starts', () => {
  const ok = (lost: number) => ({ build: 'a', errors: [], lost, stale: 10, times: { scene: 2, flight: 3, fps: 72, over50: 0, late: 1, longest: 40 } });
  const [head, row] = table([ok(0), ok(3)], ['a'], { vr: 'menu', lost: true });
  assert.match(head, /Fly→scene s.*stale +lost pictures/);
  assert.match(row, /10 +3 in 1 starts +0$/);
  assert.match(table([ok(0)], ['a'], { vr: 'flight', lost: true })[1], /10 +0 +0$/);
});
