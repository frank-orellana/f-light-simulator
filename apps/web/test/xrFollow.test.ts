import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followHeading, followPoint, turned, turnTo, type Heading } from '../src/render/xrFollow.ts';

const RADIO = { margin: 0.26, rest: 0.03, aim: 0 }, CARD = { margin: 0.45, rest: 0.45, aim: 0.225 };
const near = (a: number, b: number, by = 0.03) => { assert.ok(Math.abs(turnTo(a, b)) <= by, `${a} is not ${b}`); };
/** seconds of frames with the head facing there. */
function hold(h: Heading, facing: number, seconds: number, how = RADIO, frame = 1 / 72) {
  const seen: number[] = [];
  for (let t = 0; t < seconds; t += frame) seen.push(followHeading(h, facing, frame, how));
  return seen;
}

test('a board first shown is where the head faces, and small turns leave it still', () => {
  const h: Heading = { yaw: null };
  assert.equal(followHeading(h, 1, 0, RADIO), 1);
  for (const small of [1.2, 0.8, 1.25]) assert.ok(hold(h, small, 1).every((yaw) => yaw === 1));
});

test('the head turned 90 degrees: it glides in front, evenly, and stops there', () => {
  const h: Heading = { yaw: 0 }, seen = hold(h, Math.PI / 2, 3);
  assert.ok(seen.every((yaw, i) => yaw >= (seen[i - 1] ?? 0) && yaw - (seen[i - 1] ?? 0) < 0.06), 'no jump');
  near(h.yaw!, Math.PI / 2);
  assert.ok(seen.findIndex((yaw) => yaw > Math.PI / 4) / 72 < 0.5, 'half the way in half a second');
  const rested = h.yaw;
  hold(h, Math.PI / 2 + 0.2, 1);
  assert.equal(h.yaw, rested);
});

test('past straight behind, it goes the short way', () => {
  const h: Heading = { yaw: 3 }, seen = hold(h, -3, 3);
  assert.ok(seen.every((yaw) => yaw >= 3 && yaw < 3.3));
  near(h.yaw!, -3);
});

test('the lesson\'s card keeps to the edge of its margin', () => {
  const h: Heading = { yaw: 0 };
  hold(h, 1, 3, CARD);
  assert.ok(h.yaw! >= 1 - 0.45 && h.yaw! < 1 - 0.4);
});

test('the head leaning leaves it, walked away or stood up takes it along', () => {
  const at = { x: 0, y: 0, z: 0 };
  followPoint(at, { x: 0.1, y: -0.05, z: 0.08 }, 1, 0.15);
  assert.deepEqual(at, { x: 0, y: 0, z: 0 });
  for (let i = 0; i < 200; i++) followPoint(at, { x: 0, y: 0.5, z: 1 }, 1 / 72, 0.15);
  assert.ok(Math.hypot(at.y - 0.5, at.z - 1) <= 0.15);
});

test('a place kept by heading comes back in front whichever way the player faces', () => {
  // Kept while facing ahead, as the radio's places from before were: the same numbers.
  assert.deepEqual(turned(0, [0.1, -0.4, 0.5]), [0.1, -0.4, 0.5]);
  const right = turned(Math.PI / 2, [0.1, -0.4, 0.5]);
  [0.5, -0.4, -0.1].forEach((v, i) => { assert.ok(Math.abs(right[i] - v) < 1e-9); });
  turned(-Math.PI / 2, right).forEach((v, i) => { assert.ok(Math.abs(v - [0.1, -0.4, 0.5][i]) < 1e-9); });
});
