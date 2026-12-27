import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { type Cover, inBytes, outline, readCover } from './treeOutlines.ts';

const SIZE = 64;
const shows = (seen: (x: number, y: number) => boolean): Cover => ({ width: SIZE, height: SIZE, at: (x, y) => seen(x, y) ? 255 : 0 });
/** How far a point is inside, least over the eight sides. */
const inside = ([l, b, r, t, c0, c1, c2, c3]: number[], x: number, y: number) => Math.min(
  x - l, r - x, y - b, t - y, x + y - l - b - c0, r - x + y - b - c1, r - x + t - y - c2, x - l + t - y - c3);
const shapes = {
  disc: (x: number, y: number) => Math.hypot(x - 30, y - 35) < 20,
  leaning: (x: number, y: number) => Math.abs(x - y) < 5 && x > 8 && x < 50,
  'to the edge': (x: number, y: number) => x + y < 40,
};

for (const [name, seen] of Object.entries(shapes)) {
  test(`all that shows is inside its outline, in bytes too: ${name}`, () => {
    const exact = outline(shows(seen), 0, 0, SIZE, 0), bytes = inBytes(exact).map((v) => v / 255);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      if (!seen(x, y)) continue;
      for (const [cx, cy] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) {
        for (const eight of [exact, bytes]) assert.ok(inside(eight, cx / SIZE, cy / SIZE) > -1e-9, `${cx}, ${cy}`);
      }
    }
    assert.ok(exact.slice(4).some((cut) => cut > 0), 'no corner cut');
  });
}

test('nothing shows: nothing is drawn', () => {
  const [l, b, r, t] = outline(shows(() => false), 0, 0, SIZE, 2);
  assert.equal((r - l) * (t - b), 0);
});

test('a picture\'s cover is its alpha, rows from the bottom up', async () => {
  const width = 3, height = 2, rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([200, 100, 50, i * 40], i * 4); // alpha 0, 40 ... 200, top row first
  const png = await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer();
  const cover = await readCover(png);
  assert.deepEqual([cover.width, cover.height], [width, height]);
  assert.deepEqual([0, 1, 2].map((x) => cover.at(x, 1)), [0, 40, 80]);
  assert.deepEqual([0, 1, 2].map((x) => cover.at(x, 0)), [120, 160, 200]);
});
