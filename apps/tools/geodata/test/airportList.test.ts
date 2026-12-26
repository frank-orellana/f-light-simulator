import assert from 'node:assert/strict';
import { test } from 'node:test';
import { navaidFinder } from '../src/airportList.ts';

const aid = (ident: string, lat: number, lon: number) => ({ ident, name: ident, type: 'VOR', lat, lon, mhz: 110 });

test('an airport gets the radio aids within 55 km, the nearest first, also across a degree and the date line', () => {
  const near = navaidFinder([aid('FAR', 47.99, 8.02), aid('KLO', 47.4572, 8.5455), aid('NEXT', 46.98, 8.5), aid('GONE', 49, 8.5), aid('EAST', 0, 179.9), aid('WEST', 0, -179.8), aid('POLE', 80, 2)]);
  assert.deepEqual(near(47.02, 8.55).map((n) => n.ident), ['NEXT', 'KLO']);
  assert.deepEqual(near(0, -179.95).map((n) => n.ident), ['EAST', 'WEST']);
  assert.deepEqual(near(80, -0.5).map((n) => n.ident), ['POLE']); // 2.5 degrees, 48 km there
});
