import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noonSun } from '../src/sun.ts';

const elevation = (v: number[]) => Math.asin(v[1]) * 180 / Math.PI;

test('the noon sun: high in summer, lower in autumn, south of a northern map', () => {
  const summer = noonSun(42.1, 'summer'), autumn = noonSun(42.1, 'autumn');
  assert.ok(Math.abs(elevation(summer) - 71.3) < 0.2, `${elevation(summer)}`);
  assert.ok(Math.abs(elevation(autumn) - 39.3) < 0.2, `${elevation(autumn)}`);
  assert.ok(summer[2] < 0 && Math.abs(summer[0]) < 1e-9, 'due south');
  const sydney = noonSun(-33.9, 'summer'); // its summer: December
  assert.ok(sydney[2] > 0 && Math.abs(elevation(sydney) - 79.5) < 0.2, 'high and north of a southern map');
  assert.ok(Math.abs(Math.hypot(...summer) - 1) < 1e-9);
});
