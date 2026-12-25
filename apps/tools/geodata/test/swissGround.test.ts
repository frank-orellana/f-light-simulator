import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromLv95, toLv95 } from '../src/place/swissCoordinates.ts';
import { shorter, swissGround } from '../src/place/swissGround.ts';

test('degrees to the Swiss map and back stay within a metre, all over the country', () => {
  for (let e = 2485000; e < 2834000; e += 34900) for (let n = 1075000; n < 1296000; n += 22100) {
    const { lat, lon } = fromLv95(e, n), [east, north] = toLv95(lat, lon);
    assert.ok(Math.hypot(east - e, north - n) < 1, `${e}, ${n}`);
  }
});

test('a sheet of ground is halved to dm, with nothing where a height is missing', () => {
  const sheet = new Float32Array(500 * 500).fill(405.82);
  sheet.set([400, 402], 0);
  sheet.set([404, 406], 500);
  sheet[500 * 500 - 1] = -9999;
  const short = shorter(sheet);
  assert.equal(short.length, 250 * 250);
  assert.deepEqual([short[0], short[1], short[250 * 250 - 1]], [4030, 4058, 0]);
});

test('nothing is asked for outside Switzerland', async () => {
  assert.equal(await swissGround(42.36, -71.01), undefined);
});
