import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isClean, markClean } from '../src/place/cleanPhoto.ts';
import { shadowLifter, shadowOutline } from '../src/place/photoShadows.ts';
import { tileOf } from '../src/place/simCore.ts';

const N = 256, FOOT = { lat: 38.889473, lon: -77.035243 };
/** A pixel of the photo that many metres from the Monument's middle. */
function pixel(z: number, east: number, north: number) {
  const lat = FOOT.lat + north / 111320, lon = FOOT.lon + east / (111320 * Math.cos(FOOT.lat * Math.PI / 180)), { x, y } = tileOf(lat, lon, z), all = 2 ** z * N;
  const sin = Math.sin(lat * Math.PI / 180), u = (lon + 180) / 360 * all, v = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * all;
  return { x, y, at: (Math.floor(v - y * N) * N + Math.floor(u - x * N)) * 3 };
}
const shaded = async () => Buffer.alloc(N * N * 3).fill(Buffer.from([29, 44, 64]));

test('an obelisk throws a pointed shadow, as long as its height says', () => {
  const o = shadowOutline({ throws: [-0.5, 1], sides: [[0, 8], [90, 5], [100, 0]] });
  assert.ok(o.some(([x, z]) => x === -50 && z === 100));
  assert.equal(Math.max(...o.map((p) => p[1])), 100);
});

test('ground in the Monument\'s shadow is lit as the lawn, the same at each zoom, and the rest stays', async () => {
  const lift = shadowLifter(shaded);
  for (const z of [17, 18, 19]) {
    const lawn = pixel(z, -40, 75), beside = pixel(z, 40, 75), a = await shaded(), b = await shaded();
    await lift(a, z, lawn.x, lawn.y);
    await lift(b, z, beside.x, beside.y);
    assert.ok(a[lawn.at] > 60 && a[lawn.at] < 125 && a[lawn.at + 1] > a[lawn.at + 2], `z${z}: ${[...a.subarray(lawn.at, lawn.at + 3)]}`);
    assert.deepEqual([...b.subarray(beside.at, beside.at + 3)], [29, 44, 64]);
  }
});

test('only the tiles a shadow is on are made again', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb]), on = { z: 18, ...pixel(18, -40, 75) }, off = { z: 18, x: 74000, y: 100000 };
  assert.ok(isClean(markClean(jpeg), off) && !isClean(markClean(jpeg), on) && isClean(markClean(jpeg, on), on));
});
