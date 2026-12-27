import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sunAt, sunOver } from '../src/sun.ts';

const elevation = (v: number[]) => Math.asin(v[1]) * 180 / Math.PI;

test('the noon sun: high in summer, lower in autumn, south of a northern map', () => {
  const summer = sunAt(42.1, 'summer'), autumn = sunAt(42.1, 'autumn');
  assert.ok(Math.abs(elevation(summer) - 71.3) < 0.2, `${elevation(summer)}`);
  assert.ok(Math.abs(elevation(autumn) - 39.3) < 0.2, `${elevation(autumn)}`);
  assert.ok(summer[2] < 0 && Math.abs(summer[0]) < 1e-9, 'due south');
  const sydney = sunAt(-33.9, 'summer'); // its summer: December
  assert.ok(sydney[2] > 0 && Math.abs(elevation(sydney) - 79.5) < 0.2, 'high and north of a southern map');
  assert.ok(Math.abs(Math.hypot(...summer) - 1) < 1e-9);
});

test('a map with an hour of its own: in the morning the sun is lower, and in the east', () => {
  const noon = sunAt(38.9, 'summer'), ten = sunAt(38.9, 'summer', 10), two = sunAt(38.9, 'summer', 14);
  assert.ok(ten[0] > 0.4 && ten[1] < noon[1] && Math.abs(Math.hypot(...ten) - 1) < 1e-9);
  assert.ok(Math.abs(ten[0] + two[0]) < 1e-9 && Math.abs(ten[1] - two[1]) < 1e-9, 'the afternoon mirrors it');
  assert.deepEqual(sunOver({ origin: { lat: 38.9, lon: -77, elevation: 0 }, sunHour: 10 }, 'summer'), ten);
  assert.deepEqual(sunOver(undefined, 'summer'), sunAt(45, 'summer'));
});
