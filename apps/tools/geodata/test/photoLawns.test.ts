import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isClean, markClean } from '../src/place/cleanPhoto.ts';
import { hasLawns, lawnPainter, type LawnMap } from '../src/place/photoLawns.ts';
import { tileBounds } from '../src/place/simCore.ts';

const N = 256, home = { z: 14, x: 4957, y: 6060 }, b = tileBounds(home);
const metres = (b.east - b.west) * 111320 * Math.cos((b.south + b.north) / 2 * Math.PI / 180);
const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const;
/** A park in the tile's middle with a path from west to east, and a court on it. */
const park: LawnMap = { metres, lawns: [[box(0.3, 0.3, 0.7, 0.7)]], other: [[box(0.4, 0.4, 0.44, 0.44)]], paths: [{ points: [[0.3, 0.6], [0.7, 0.6]], half: 3 / metres }] };
const maps = async (t: { x: number; y: number }) => (t.x === home.x && t.y === home.y ? park : undefined);
const WINTER = [131, 127, 116], SUMMER = [80, 105, 70], SAND = [200, 185, 165], WHITE = [235, 232, 228];
/** The colour of a place on the tile after its lawns were painted; the photo is one colour, but for a spot: a white statue. */
async function seen(ground: readonly number[], z: number, u: number, v: number, spot: readonly number[] = WHITE) {
  const photo = (zoom: number, x: number, y: number) => {
    const rgb = Buffer.alloc(N * N * 3), n = 2 ** (zoom - 14);
    for (let i = 0; i < N * N; i++) {
      const at = [(x + (i % N + 0.5) / N) / n - home.x, (y + (Math.floor(i / N) + 0.5) / N) / n - home.y];
      const colour = Math.hypot(at[0] - 0.65, at[1] - 0.35) < 0.01 ? spot : ground;
      for (let k = 0; k < 3; k++) rgb[i * 3 + k] = colour[k];
    }
    return rgb;
  };
  const n = 2 ** (z - 14), x = Math.floor((home.x + u) * n), y = Math.floor((home.y + v) * n), rgb = photo(z, x, y);
  await lawnPainter(async (...tile) => photo(...tile), maps)(rgb, z, x, y);
  const at = (Math.floor(((home.y + v) * n - y) * N) * N + Math.floor(((home.x + u) * n - x) * N)) * 3;
  return [...rgb.subarray(at, at + 3)];
}

test('a lawn pale in its photo is green, the same at every zoom', async () => {
  const [r, g, blue] = await seen(WINTER, 15, 0.5, 0.5);
  assert.ok(g > r + 8 && r > blue + 10, `${r} ${g} ${blue}`);
  for (const z of [13, 14, 17]) assert.deepEqual(await seen(WINTER, z, 0.5, 0.5), [r, g, blue], `z${z}`);
});

test('what is not lawn keeps its photo', async () => {
  for (const [what, u, v] of [['outside', 0.2, 0.5], ['the path', 0.5, 0.6], ['the court', 0.42, 0.42]] as const) assert.deepEqual(await seen(WINTER, 16, u, v), WINTER, what);
  assert.deepEqual(await seen(WINTER, 16, 0.65, 0.35), WHITE, 'a white statue');
  assert.deepEqual(await seen(SUMMER, 16, 0.5, 0.5), SUMMER, 'a lawn that is green');
  assert.deepEqual(await seen(SAND, 16, 0.5, 0.5), SAND, 'a park of sand');
});

test('a dry, tan playing field turns green evenly, and the red earth on it stays', async () => {
  // As in Washington's West Potomac Park: the compression makes a block of it redder or greener than the next.
  const FIELD = [160, 140, 118], EARTH = [172, 125, 95], [r, g] = await seen(FIELD, 16, 0.5, 0.5);
  assert.ok(g > r + 4, `${r} ${g}`);
  for (const [red, green] of [[157, 142], [164, 138]]) {
    const block = await seen(FIELD, 16, 0.65, 0.35, [red, green, 118]);
    assert.ok(Math.abs(block[0] - block[1] - (r - g)) < Math.abs(red - green - 20) + 2, `${red} ${green}: ${block}`);
  }
  assert.deepEqual(await seen(FIELD, 16, 0.65, 0.35, EARTH), EARTH);
});

test('only tiles with lawns say so, and one of before is made again', async () => {
  assert.equal(await hasLawns(home, maps), true);
  assert.equal(await hasLawns({ z: 12, x: home.x >> 2, y: home.y >> 2 }, maps), true);
  assert.equal(await hasLawns({ z: 16, x: home.x * 4, y: home.y * 4 }, maps), false);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0, 2]);
  assert.deepEqual([isClean(markClean(jpeg, home, { lawns: true }), home, { lawns: true }), isClean(markClean(jpeg, home), home, { lawns: true })], [true, false]);
});
