import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOLLOWED, hasFlights, recolour, tintOf, wetness, type Pair } from '../src/place/photoFlights.ts';
import { isClean, markClean } from '../src/place/cleanPhoto.ts';
import { tileOf } from '../src/place/simCore.ts';

test('a flight gets the colours of the one it goes on from, by the ground that both show', () => {
  const first = [[90, 80, 60], [140, 125, 100], [180, 160, 130], [120, 110, 85]];
  // The same ground, bluer and with less between light and dark.
  const pairs: Pair[] = first.map((c) => ({ first: c, second: c.map((v, k) => v * [0.9, 0.9, 0.75][k] + [3, 12, 52][k]) }));
  const land = tintOf(pairs), rgb = Buffer.from(pairs[1].second.map(Math.round));
  assert.ok(land.agree.every((v) => v > 0.999));
  recolour(rgb, { land, water: { gain: [1, 1, 1], offset: [0, 0, 0] } });
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(rgb[k] - first[1][k]) <= 1, `${[...rgb]}`);
});

test('photos that do not agree on light and dark, as of water, are only made as light', () => {
  const { gain, offset } = tintOf([[20, 60], [30, 50], [24, 52], [26, 58]].map(([a, b]) => ({ first: [a, a, a], second: [b, b, b] })));
  assert.deepEqual(gain, [1, 1, 1]);
  assert.ok(offset.every((v) => Math.abs(v + 30) < 1e-9));
});

test('water has colours of its own, and what has no photo stays black', () => {
  assert.equal(wetness(15, 50, 70), 1);
  assert.equal(wetness(126, 125, 127), 0);
  assert.equal(wetness(52, 58, 72), 0); // a slope in shadow
  const rgb = Buffer.from([15, 50, 70, 0, 0, 0]), { land, water } = FOLLOWED['us-naip-az-2023'];
  recolour(rgb, { land, water });
  assert.deepEqual([...rgb], [7, 56, 51, 0, 0, 0]);
});

test('photo tiles where two flights meet are made again, and no others', async () => {
  const dam = tileOf(36.0153, -114.77, 15), boston = tileOf(42.36, -71.06, 15), plain = Buffer.from('----');
  assert.deepEqual([await hasFlights(dam), await hasFlights(boston)], [true, false]);
  assert.equal(isClean(markClean(plain, dam), dam, { flights: true }), false);
  assert.equal(isClean(markClean(plain, dam, { flights: true }), dam, { flights: true }), true);
});
