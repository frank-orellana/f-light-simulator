import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isClean, markClean } from '../src/place/cleanPhoto.ts';
import { airfieldPainter, hasAirfields, type AirfieldMap } from '../src/place/photoAirfields.ts';
import { metresOf } from '../src/place/photoMask.ts';

const N = 256, home = { z: 14, x: 4975, y: 6076 }, metres = metresOf(home);
const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const;
/** An airfield in the tile's middle, its runway from west to east, and a pond. The map does not say how wide the runway is. */
const field: AirfieldMap = { metres, fields: [[box(0.3, 0.4, 0.7, 0.6)]], paving: [], lines: [{ points: [[0.32, 0.5], [0.68, 0.5]], half: 9 / metres }], other: [[box(0.4, 0.44, 0.42, 0.46)]], roads: [] };
const maps = async (t: { x: number; y: number }) => (t.x === home.x && t.y === home.y ? field : undefined);
const STRAW = [178, 167, 155], SUMMER = [95, 115, 70], DESERT = [196, 150, 118], ASPHALT = [148, 150, 149], WIDE = 23;
/** The colour at a place in the photo: the runway is WIDE m to each side, the rest one colour. */
const shown = (ground: readonly number[], v: number) => (Math.abs(v - 0.5) * metres < WIDE ? ASPHALT : ground);

/** Reads the painted photo at a zoom. */
function painted(ground: readonly number[], z: number) {
  const photo = async (zoom: number, x: number, y: number) => {
    const rgb = Buffer.alloc(N * N * 3), n = 2 ** (zoom - 14);
    for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = shown(ground, (y + (Math.floor(i / N) + 0.5) / N) / n - home.y)[k];
    return rgb;
  };
  const paint = airfieldPainter(photo, maps), tiles = new Map<string, Promise<Buffer>>(), n = 2 ** (z - 14);
  return async (u: number, v: number) => {
    const x = Math.floor((home.x + u) * n), y = Math.floor((home.y + v) * n), key = `${x}/${y}`;
    if (!tiles.has(key)) tiles.set(key, photo(z, x, y).then(async (rgb) => { await paint(rgb, z, x, y); return rgb; }));
    const rgb = await tiles.get(key)!, at = (Math.floor(((home.y + v) * n - y) * N) * N + Math.floor(((home.x + u) * n - x) * N)) * 3;
    return [...rgb.subarray(at, at + 3)];
  };
}
/** How much greener than red the grass south of the runway is, at some hundred places: there, or over a square of so many metres. */
async function greens(z: number, across = 0) {
  const at = painted(STRAW, z), out: number[] = [];
  for (let i = 0; i < 20; i++) for (let j = 0; j < 5; j++) {
    let sum = 0;
    const steps = across ? [-2, -1, 0, 1, 2] : [0];
    for (const a of steps) for (const b of steps) { const [r, g] = await at(0.35 + i * 0.015 + a * across / 5 / metres, 0.535 + j * 0.008 + b * across / 5 / metres); sum += g - r; }
    out.push(sum / steps.length ** 2);
  }
  return out;
}

test('pale grass between runways is green in patches, in the same places at every zoom', async () => {
  const fine = await greens(16), sorted = fine.toSorted((a, b) => a - b), [dry, half, green] = [10, 50, 90].map((k) => sorted[k]);
  assert.ok(dry < -3 && half > dry + 3 && green > half + 3 && green > 6, `${dry} ${half} ${green}`);
  // A pixel is 7 m there: as green as the fine photo is over 15 m, whose smallest spots it leaves out.
  const near = await greens(16, 15), coarse = await greens(14, 15), mean = (of: number[]) => of.reduce((a, b) => a + b) / of.length, [f, c] = [mean(near), mean(coarse)];
  const both = mean(near.map((d, i) => (d - f) * (coarse[i] - c))), alike = both / Math.sqrt(mean(near.map((d) => (d - f) ** 2)) * mean(coarse.map((d) => (d - c) ** 2)));
  assert.ok(Math.abs(f - c) < 1.5 && alike > 0.7, `${f} ${c}, alike ${alike}`);
});

test('paving keeps its photo, as wide as the photo shows it, and the grass beside it is worn', async () => {
  const at = painted(STRAW, 16), beside: number[] = [];
  for (let u = 0.35; u < 0.65; u += 0.003) {
    for (const m of [0, 12, WIDE - 2]) assert.deepEqual(await at(u, 0.5 + m / metres), ASPHALT, `${m} m from the middle`);
    const [r, g] = await at(u, 0.5 + (WIDE + 2.5) / metres);
    beside.push(g - r);
  }
  const mean = (of: number[]) => of.reduce((a, b) => a + b) / of.length, worn = mean(beside), grass = mean(await greens(16));
  assert.ok(worn < -2.5 && grass > worn + 2.5, `${worn} beside the runway, ${grass} further off`);
});

test('what is no pale grass keeps its photo', async () => {
  assert.deepEqual(await painted(STRAW, 16)(0.41, 0.45), STRAW, 'a pond');
  assert.deepEqual(await painted(STRAW, 16)(0.5, 0.3), STRAW, 'outside');
  for (const ground of [SUMMER, DESERT]) for (let u = 0.35; u < 0.65; u += 0.02) assert.deepEqual(await painted(ground, 15)(u, 0.55), ground);
});

test('only tiles with an airfield say so, and one of before is made again', async () => {
  assert.equal(await hasAirfields(home, maps), true);
  assert.equal(await hasAirfields({ z: 16, x: home.x * 4, y: home.y * 4 }, maps), false);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0, 2]), has = { lawns: true, airfields: true };
  assert.deepEqual([isClean(markClean(jpeg, home, has), home, has), isClean(markClean(jpeg, home, { lawns: true }), home, has)], [true, false]);
});
