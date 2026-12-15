import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_RATE, LOOK_UP, lookAhead, stepLook } from '../src/look.ts';
import { auxChannelsTaken } from '../src/auxGroups.ts';
import { readControls, type Binding } from '../src/input.ts';

test('looking around: held it turns and stays, round to the back, up only so far', () => {
  let look = stepLook(lookAhead(), 1, 0, 1);
  assert.ok(Math.abs(look.yaw - LOOK_RATE) < 1e-9, 'a quarter turn right in a second');
  look = stepLook(look, 0.1, 0, 1);
  assert.ok(Math.abs(look.yaw - LOOK_RATE) < 1e-9, 'centred (or nearly), it stays');
  look = stepLook(look, 1, 0, 1.5);
  assert.ok(look.yaw < 0 && Math.abs(Math.abs(look.yaw) - 3 * Math.PI / 4) < 1e-9, 'past the back, it comes round the other side');
  look = stepLook(look, 0, 1, 10);
  assert.equal(look.pitch, LOOK_UP);
});

test('a hat drives looking sideways on its x and up on its y, both on its one channel', () => {
  const hat = (way: 'x' | 'y'): Binding => ({ channel: 4, rest: 9 / 7, min: -1, max: 1, sign: 1, hat: way });
  const m = { lookSide: hat('x'), lookUp: hat('y') };
  assert.deepEqual(auxChannelsTaken('lookUp', { lookSide: hat('x') }), [], 'the other way leaves the channel free');
  const right = readControls([0, 0, 0, 0, -1 + 2 * (2 / 7)], m).aux!; // right
  assert.equal(right.lookSide, 1);
  assert.equal(right.lookUp, 0);
  assert.equal(readControls([0, 0, 0, 0, -1], m).aux!.lookUp, 1, 'up');
  assert.equal(readControls([0, 0, 0, 0, 9 / 7], m).aux!.lookSide, 0, 'let go');
});
