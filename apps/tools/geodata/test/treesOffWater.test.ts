import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearWater, SHORE } from '../src/place/waterTiles.ts';

test('a tree stands dry, and a little way from the shore', () => {
  const lake = (x: number, z: number) => Math.hypot(x, z) < 50;
  assert.ok(nearWater(lake, 0, 0) && nearWater(lake, 49, 0));
  assert.ok(nearWater(lake, 50 + SHORE - 0.5, 0), 'on its edge');
  assert.ok(!nearWater(lake, 50 + SHORE + 0.5, 0));
});
