// How far down and up the haze wall round the flying area goes (render/wallExtent.ts), by the ground along it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWallExtent, hazeSeenFrom } from '../src/render/wallExtent.ts';

const area = { x0: -1500, x1: 1500, z0: -1000, z1: 2000 };

test('the wall stands on flat ground as high as it always was', () => {
  assert.deepEqual(createWallExtent()(area, () => 0), { floor: -10, top: 800 });
});

test('it reaches under the lowest ground along the edge, on any side, at once', () => {
  const sides: ((x: number, z: number) => boolean)[] = [(_, z) => z === -1000, (x) => x === 1500, (_, z) => z === 2000, (x) => x === -1500];
  for (const low of sides) {
    const { floor, top } = createWallExtent()(area, (x, z) => (low(x, z) ? -300 : 50));
    assert.equal(floor, -345);
    assert.equal(top, 800);
  }
});

test('it is no higher over ground that is all under the origin, and never higher than 800 m', () => {
  assert.deepEqual(createWallExtent()(area, () => -240), { floor: -250, top: 560 });
  const high = createWallExtent()(area, () => 700);
  assert.equal(high.floor, 690);
  assert.ok(high.top > high.floor); // hidden by the ground at its foot, fading over it
});

test('it follows ground that loads later, a few places a frame', () => {
  const extent = createWallExtent();
  let looked = 0;
  extent(area, () => 0);
  const ground = () => { looked++; return -100; };
  extent(area, ground);
  assert.ok(looked < 10);
  for (let i = 0; i < 63; i++) extent(area, ground);
  assert.equal(extent(area, ground).floor, -110);
});

test('the far haze is seen whole from inside, less near the edge, and not at all from outside, on any side', () => {
  for (const [x, z] of [[0, 0], [-1400, -900], [1400, 1900]]) assert.equal(hazeSeenFrom(area, x, z), 1);
  for (const [x, z] of [[-1450, 0], [1450, 0], [0, -950], [1450, 1950]]) assert.equal(hazeSeenFrom(area, x, z), 0.5);
  for (const [x, z] of [[-1500, 0], [1501, 0], [0, -5000], [0, 2050], [1700, 2200]]) assert.equal(hazeSeenFrom(area, x, z), 0);
});
