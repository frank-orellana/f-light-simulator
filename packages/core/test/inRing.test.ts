import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inRing } from '../src/math.ts';

test('inRing: inside a square, a concave ring and either winding; outside its notch and beyond', () => {
  const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(inRing(square, 5, 5), true);
  assert.equal(inRing([...square].reverse(), 5, 5), true, 'clockwise too');
  assert.equal(inRing(square, 15, 5), false);
  assert.equal(inRing(square, 5, -1), false);
  // A U open to the north: its notch is outside.
  const u: [number, number][] = [[0, 0], [9, 0], [9, 9], [6, 9], [6, 3], [3, 3], [3, 9], [0, 9]];
  assert.equal(inRing(u, 1.5, 6), true);
  assert.equal(inRing(u, 4.5, 6), false, 'in the notch');
  assert.equal(inRing(u, 4.5, 1.5), true, 'below the notch');
  assert.equal(inRing([], 0, 0), false, 'no ring');
});
