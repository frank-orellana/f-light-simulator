import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { type Cover, inBytes, outline, readCover } from './treeOutlines.ts';

const SIZE = 64;
const shows = (seen: (x: number, y: number) => boolean): Cover => ({ width: SIZE, height: SIZE, at: (x, y) => seen(x, y) ? 255 : 0 });
/** How far a point is inside, least over the eight sides. */
const inside = ([l, b, r, t, x0, x1, x2, x3, y0, y1, y2, y3]: number[], x: number, y: number) => Math.min(
  x - l, r - x, y - b, t - y,
  x0 > l && y0 > b ? (x - l) / (x0 - l) + (y - b) / (y0 - b) - 1 : Infinity,
  x1 < r && y1 > b ? (r - x) / (r - x1) + (y - b) / (y1 - b) - 1 : Infinity,
  x2 < r && y2 < t ? (r - x) / (r - x2) + (t - y) / (t - y2) - 1 : Infinity,
  x3 > l && y3 < t ? (x - l) / (x3 - l) + (t - y) / (t - y3) - 1 : Infinity,
);
const area = ([l, b, r, t, x0, x1, x2, x3, y0, y1, y2, y3]: number[]) =>
  (r - l) * (t - b) - 0.5 * ((x0 - l) * (y0 - b) + (r - x1) * (y1 - b) + (r - x2) * (t - y2) + (x3 - l) * (t - y3));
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
    const [l, b, r, t, x0, x1, x2, x3, y0, y1, y2, y3] = exact;
    assert.ok(x0 > l || x1 < r || x2 < r || x3 > l || y0 > b || y1 > b || y2 < t || y3 < t, 'no corner cut');
  });
}

test('asymmetric corner cuts beat symmetric 45-degree cuts on a tall tree silhouette', () => {
  const tallTree = (x: number, y: number) => (y >= 4 && y < 34 && Math.abs(x - 32) <= 2) || (y >= 34 && y < 60 && Math.hypot((x - 32) / 22, (y - 47) / 13) <= 1);
  const cover = shows(tallTree);
  const exact = outline(cover, 0, 0, SIZE, 0), bytes = inBytes(exact).map((v) => v / 255);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (!tallTree(x, y)) continue;
    for (const [cx, cy] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) {
      for (const eight of [exact, bytes]) assert.ok(inside(eight, cx / SIZE, cy / SIZE) > -1e-9, `${cx}, ${cy}`);
    }
  }
  // Symmetric 45-degree reference area.
  let l = Infinity, r = -Infinity, lo = Infinity, hi = -Infinity, lowSum = Infinity, highSum = Infinity, lowDiff = Infinity, highDiff = Infinity;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (!tallTree(x, y)) continue;
    l = Math.min(l, x / SIZE); r = Math.max(r, (x + 1) / SIZE);
    lo = Math.min(lo, y / SIZE); hi = Math.max(hi, (y + 1) / SIZE);
    lowSum = Math.min(lowSum, (x + y) / SIZE); highSum = Math.max(highSum, (x + y + 2) / SIZE);
    lowDiff = Math.min(lowDiff, (x - y - 1) / SIZE); highDiff = Math.max(highDiff, (x - y + 1) / SIZE);
  }
  const most = Math.min(r - l, hi - lo) / 2, clamp = (v: number) => Math.min(most, Math.max(0, v));
  const cuts = [clamp(lowSum - l - lo), clamp(r - lo - highDiff), clamp(r + hi - highSum), clamp(lowDiff - l + hi)];
  const symArea = (r - l) * (hi - lo) - 0.5 * cuts.reduce((s, c) => s + c * c, 0);
  assert.ok(area(exact) < symArea * 0.9, `expected >10% smaller than symmetric 45-deg: ${area(exact).toFixed(4)} vs ${symArea.toFixed(4)}`);
});

test('treeHold union of three byte outlines keeps every pixel of all three views inside', () => {
  const fns = Object.values(shapes);
  const octs = fns.map((fn) => inBytes(outline(shows(fn), 0, 0, SIZE, 0)).map((v) => v / 255));
  const union = [
    Math.min(...octs.map((o) => o[0])), Math.min(...octs.map((o) => o[1])),
    Math.max(...octs.map((o) => o[2])), Math.max(...octs.map((o) => o[3])),
    Math.min(...octs.map((o) => o[4])), Math.max(...octs.map((o) => o[5])),
    Math.max(...octs.map((o) => o[6])), Math.min(...octs.map((o) => o[7])),
    Math.min(...octs.map((o) => o[8])), Math.min(...octs.map((o) => o[9])),
    Math.max(...octs.map((o) => o[10])), Math.max(...octs.map((o) => o[11])),
  ];
  for (const seen of fns) {
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      if (!seen(x, y)) continue;
      for (const [cx, cy] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) {
        assert.ok(inside(union, cx / SIZE, cy / SIZE) > -1e-9, `${cx}, ${cy}`);
      }
    }
  }
});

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
