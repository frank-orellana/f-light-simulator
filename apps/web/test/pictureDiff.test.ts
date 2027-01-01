import assert from 'node:assert/strict';
import { test } from 'node:test';
import { difference, isSame, SMALL } from '../e2e/pictureDiff.ts';

const { width, height } = SMALL;
/** A grey picture with boxes of another colour: [left, top, width, height, red, green, blue]. */
function picture(...boxes: number[][]) {
  const out = new Uint8Array(width * height * 3).fill(100);
  for (const [left, top, w, h, ...colour] of boxes) for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) out.set(colour, (y * width + x) * 3);
  return out;
}
const differs = (...boxes: number[][]) => difference(picture(), picture(...boxes), width, height);

test('the same pictures, and noise, are the same', () => {
  assert.deepEqual([differs().share, differs().patch], [0, 0]);
  assert.ok(isSame(differs([0, 0, width, height, 108, 95, 100]))); // all a little lighter: under what counts
  assert.ok(isSame(differs([10, 10, 1, 1, 255, 0, 0], [200, 90, 2, 2, 0, 0, 0])));
});

test('a house gone is a difference, though it is under a thousandth of the picture', () => {
  const house = differs([160, 90, 7, 5, 60, 40, 30]);
  assert.ok(house.share < 0.001);
  assert.ok(!isSame(house));
  assert.deepEqual(house.box, { left: 0.5, top: 0.5, right: 167 / 320, bottom: 95 / 180 });
  assert.deepEqual(house.colour, [-40, -60, -70]);
});

test('the largest of several changes is the one told', () => {
  const two = differs([5, 5, 4, 4, 0, 0, 0], [300, 170, 20, 10, 200, 200, 200]);
  assert.equal(two.patch, 200 / (width * height));
  assert.equal(two.box.right, 1);
  assert.equal(two.share, 216 / (width * height));
});
