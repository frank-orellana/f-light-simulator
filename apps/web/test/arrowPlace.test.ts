import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeArrow, type Box } from '../src/ui/osd/arrowPlace.ts';

const HALF = 10;
/** A phone on its side with what lies over it: the buttons, the build tag, two panels and the sticks. */
const LANDSCAPE: Box[] = [
  { left: 0, top: 0, right: 334, bottom: 40 }, { left: 464, top: 0, right: 532, bottom: 18 },
  { left: 0, top: 103, right: 157, bottom: 214 }, { left: 848, top: 0, right: 998, bottom: 229 },
  { left: 9, top: 262, right: 195, bottom: 448 }, { left: 803, top: 262, right: 989, bottom: 448 },
];
/** Upright: the area ends above the sticks, the buttons along its top. */
const PORTRAIT: Box[] = [{ left: 0, top: 0, right: 334, bottom: 40 }, { left: 191, top: 0, right: 259, bottom: 18 }, { left: 300, top: 0, right: 452, bottom: 230 }];

const covered = (x: number, y: number, c: Box) => x > c.left - HALF + 0.01 && x < c.right + HALF - 0.01 && y > c.top - HALF + 0.01 && y < c.bottom + HALF - 0.01;

test('the arrow is clear of everything, and on the screen, whichever way it points', () => {
  for (const [width, height, covers] of [[998, 452, LANDSCAPE], [452, 700, PORTRAIT]] as const) {
    for (let deg = -180; deg <= 180; deg++) {
      const bearing = deg * Math.PI / 180, { x, y, angle } = placeArrow(bearing, width, height, covers, HALF);
      assert.ok(x >= HALF && x <= width - HALF && y >= HALF && y <= height - HALF, `${deg}°: ${x},${y}`);
      assert.ok(!covers.some((c) => covered(x, y, c)), `${deg}° is covered: ${x},${y}`);
      // Still towards the bearing from the middle: it slid along that line.
      const at = Math.atan2(y - height / 2, x - width / 2) * 180 / Math.PI;
      const off = ((at - angle + 540) % 360) - 180;
      assert.ok(Math.abs(off) < 1e-6, `${deg}°: at ${at}, turned ${angle}`);
    }
  }
});

test('with nothing over it the arrow sits at the edge; under something it slides below', () => {
  assert.deepEqual(placeArrow(0, 1000, 400, [], HALF), { x: 500, y: 20, angle: -90 });
  const { x, y } = placeArrow(0, 1000, 400, [{ left: 450, top: 0, right: 550, bottom: 30 }], HALF);
  assert.equal(x, 500);
  assert.ok(Math.abs(y - 40) < 1e-9, `${y}`);
});

test('covers one behind the other are all passed', () => {
  const { y } = placeArrow(0, 1000, 400, [{ left: 450, top: 35, right: 550, bottom: 60 }, { left: 450, top: 0, right: 550, bottom: 30 }], HALF);
  assert.ok(Math.abs(y - 70) < 1e-9, `${y}`);
});
