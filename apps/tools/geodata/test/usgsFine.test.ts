import { test } from 'node:test';
import assert from 'node:assert/strict';
import { steepShare } from '../src/place/usgsFine.ts';
import { toUtm } from '../src/place/utm.ts';

test('metres east and north in a UTM zone', () => {
  const [east, north] = toUtm(0, -111, 12);
  assert.ok(Math.abs(east - 500000) < 1e-6 && Math.abs(north) < 1e-6);
  // The CN Tower, zone 17 (NIMA TM 8358.2's example: 630084 E, 4833438 N).
  const [e, n] = toUtm(43.642567, -79.38714, 17);
  assert.ok(Math.abs(e - 630084) < 1 && Math.abs(n - 4833438) < 1, `${e} ${n}`);
});

test('the finest counts at a cliff and a spot beside it, evens out, and nowhere on gentle ground', () => {
  const heights = (h: (x: number) => number) => Array.from({ length: 13 * 13 }, (_, i) => h(i % 13 - 2));
  assert.equal(steepShare(heights((x) => x * 8), 9, 30, 30), undefined);
  const share = steepShare(heights((x) => (x > 4 ? 100 : 0)), 9, 30, 30)!;
  assert.deepEqual([...share.subarray(0, 9)], [0, 0, 0, 1, 1, 1, 1, 0, 0]);
  const between = steepShare(heights((x) => x * 14), 9, 30, 30)!;
  assert.ok(between[40] > 0 && between[40] < 1);
});
