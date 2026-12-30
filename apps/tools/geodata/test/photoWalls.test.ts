import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isClean, markClean } from '../src/place/cleanPhoto.ts';
import { hasWalls, reliefOf, wallPainter, wallsOf } from '../src/place/photoWalls.ts';
import { tileBounds } from '../src/place/simCore.ts';

const N = 256, home = { z: 14, x: 3088, y: 6434 }, b = tileBounds(home);
const cell = (b.east - b.west) * 111320 * Math.cos((b.south + b.north) / 2 * Math.PI / 180) / N;
/** A cliff from north to south through the tile's middle, 6 pixels wide and as steep as 63 degrees; the photo is black on it. */
const across = (px: number) => px - home.x * N - N / 2;
const walls = wallsOf(async (px) => Math.min(6, Math.max(0, across(px) + 3)) * cell * 2);
const ROCK = [180, 120, 80], photo = (z: number, x: number) => {
  const rgb = Buffer.alloc(N * N * 3), scale = 2 ** (14 - z);
  for (let i = 0; i < N * N; i++) {
    const dark = Math.abs(across((x * N + i % N + 0.5) * scale)) < 3;
    for (let k = 0; k < 3; k++) rgb[i * 3 + k] = dark ? 10 : ROCK[k];
  }
  return rgb;
};
const even = async () => new Float32Array(N * N).fill(1);
const paint = wallPainter(async (z, x) => photo(z, x), walls, even);
/** The red, green and blue of a place, 0..1 of the z14 tile. */
async function seen(z: number, u: number, v: number) {
  const n = 2 ** (z - 14), x = Math.floor((home.x + u) * n), y = Math.floor((home.y + v) * n), rgb = photo(z, x);
  await paint(rgb, z, x, y);
  const at = (Math.floor(((home.y + v) * n - y) * N) * N + Math.floor(((home.x + u) * n - x) * N)) * 3;
  return [...rgb.subarray(at, at + 3)];
}

test('a black cliff takes the colour of the rock round it, the same at every zoom, and level ground stays', async () => {
  const [r, g, blue] = await seen(14, 0.501, 0.4);
  assert.ok(r > 80 && r < ROCK[0] && r > g && g > blue, `${r} ${g} ${blue}`);
  for (const z of [13, 15, 16]) {
    const other = await seen(z, 0.501, 0.4);
    assert.ok(Math.abs(other[0] - r) < 12, `z${z}: ${other} beside ${r}`);
  }
  assert.deepEqual(await seen(14, 0.3, 0.4), ROCK);
});

test('only tiles with walls say so, and one of before is made again', async () => {
  assert.equal(await hasWalls(home, walls), true);
  assert.equal(await hasWalls({ z: 12, x: home.x >> 2, y: home.y >> 2 }, walls), true);
  assert.equal(await hasWalls({ z: 16, x: home.x * 4 + 9, y: home.y * 4 }, walls), false);
  assert.equal(await wallsOf(async (px) => px * cell * 0.5)(home), undefined, 'a slope of 27 degrees is none');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0, 2]);
  assert.deepEqual([isClean(markClean(jpeg, home, { walls: true }), home, { walls: true }), isClean(markClean(jpeg, home), home, { walls: true }), isClean(markClean(jpeg, home, { walls: true }), home)], [true, false, false]);
});

/** The photo with another colour than black on the cliff. */
const tinted = (tint: number[]) => async (z: number, x: number) => {
  const rgb = photo(z, x);
  for (let i = 0; i < N * N; i++) if (rgb[i * 3] === 10) rgb.set(tint, i * 3);
  return rgb;
};

test('the rock keeps its own detail, in light and in colour', async () => {
  const red = async (z: number, x: number) => { const rgb = await tinted([60, 40, 27])(z, x); for (let i = 0; i < N * N; i += 7) rgb[i * 3] = Math.min(255, rgb[i * 3] + 40); return rgb; };
  const rgb = await red(14, home.x), row = 101 * N + N / 2; // a red pixel
  await wallPainter(red, walls, even)(rgb, 14, home.x, home.y);
  const reds = Array.from({ length: 5 }, (_, i) => rgb[(row - 2 + i) * 3] / rgb[(row - 2 + i) * 3 + 1]);
  assert.ok(Math.max(...reds) > 1.2 * Math.min(...reds), `${reds}`);
});

test('a shadow, blue by the sky, takes the colour of the rock round it', async () => {
  const blue = tinted([25, 28, 45]), rgb = await blue(14, home.x), at = (100 * N + N / 2) * 3;
  await wallPainter(blue, walls, even)(rgb, 14, home.x, home.y);
  assert.ok(Math.abs(rgb[at + 2] / rgb[at] - ROCK[2] / ROCK[0]) < 0.06, `${[...rgb.subarray(at, at + 3)]}`);
});

test('a ledge is lighter than the wall and a cleft darker, and an even slope is neither', async () => {
  const tile = { z: 17, x: home.x * 8, y: home.y * 8 }, left = tile.x * N;
  const light = await reliefOf(tile, async (_, px) => (px - left) * 0.8 + (Math.abs(px - left - 60) < 2 ? 1.5 : 0) - (Math.abs(px - left - 160) < 2 ? 1.5 : 0));
  const at = (x: number) => light[100 * N + x];
  assert.ok(at(60) > 1.1 && at(160) < 0.9 && Math.abs(at(110) - 1) < 0.001, `${at(60)} ${at(160)} ${at(110)}`);
});

test('a cliff has more light and dark the further its ledges stand out, not two shades', async () => {
  const tile = { z: 17, x: home.x * 8, y: home.y * 8 }, left = tile.x * N;
  const by = async (far: number) => (await reliefOf(tile, async (_, px) => (px - left) * 0.8 + (Math.abs(px - left - 60) < 2 ? far : 0)))[100 * N + 60] - 1;
  const [small, twice, big] = [await by(0.75), await by(1.5), await by(6)];
  assert.ok(twice > 1.7 * small && big > 1.7 * twice, `${small} ${twice} ${big}`);
});

test('a ledge thinner than a pixel is no dot: a pixel has the mean of what is in it', async () => {
  const tile = { z: 15, x: home.x * 2, y: home.y * 2 }, left = tile.x * N;
  // 4 m high at the middle quarter of one pixel in each row, where a single height would meet it.
  const light = await reliefOf(tile, async (_, px) => (Math.abs(px - left - 60.5) < 0.125 ? 4 : 0));
  assert.ok(Math.abs(light[100 * N + 60] - 1) < 0.01, `${light[100 * N + 60]}`);
});

test('the relief is for cliffs: a slope of 50 degrees, which the photo sees, gets little of it', async () => {
  const lit = async (rise: number) => {
    const slope = wallsOf(async (px) => px * cell * rise), plain = Buffer.from(Array.from({ length: N * N * 3 }, (_, i) => ROCK[i % 3]));
    const tile = { z: 15, x: home.x * 2, y: home.y * 2 }, bright = Buffer.from(plain);
    await wallPainter(async () => plain, slope, async () => new Float32Array(N * N).fill(1.2))(bright, tile.z, tile.x, tile.y);
    return bright[(100 * N + 100) * 3] / ROCK[0] - 1;
  };
  const [slope, cliff] = [await lit(Math.tan(50 * Math.PI / 180)), await lit(Math.tan(72 * Math.PI / 180))];
  assert.ok(cliff > 0.18 && slope > 0 && slope < 0.06, `${slope} ${cliff}`);
});
