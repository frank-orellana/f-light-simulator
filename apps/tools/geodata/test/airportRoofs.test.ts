import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isHangar, roofPaint } from '../src/place/airportRoofs.ts';
import type { RoofFit } from '../src/place/roofFit.ts';

const roof = (width: number, length: number, rise: number, shape?: RoofFit['shape']): RoofFit =>
  ({ box: { x: 0, z: 0, width, length, heading: 0 }, eave: 5, rise, ...(shape && { shape }), points: 1000, off: 0.02, on: 1 });

test('isHangar: large, and most of it under one low roof', () => {
  assert.ok(isHangar([roof(26, 32, 1)]));
  assert.ok(isHangar([roof(20, 30, 8, 'round')]));
  assert.ok(!isHangar([roof(10, 14, 0.8)]), 'a shed');
  assert.ok(!isHangar([roof(18, 24, 5)]), 'a steep roof');
  assert.ok(!isHangar([roof(14, 13, 1), roof(14, 12, 1)]), 'two halves');
});

test('roofPaint: the paint of the lit half, whatever lies in shadow on it', () => {
  const pixels = (count: number, colour: number[]) => Array.from({ length: count }, () => colour);
  assert.equal(roofPaint([...pixels(60, [228, 226, 221]), ...pixels(40, [120, 125, 130])]), 'white');
  assert.equal(roofPaint(pixels(50, [160, 163, 164])), 'charcoal');
  assert.equal(roofPaint(pixels(50, [200, 178, 157])), 'rust');
  assert.equal(roofPaint([]), undefined);
});
