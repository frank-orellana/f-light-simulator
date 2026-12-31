import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelledIn } from '../src/place/levelled.ts';
import { BRIDGE_GROUND } from '../src/place/libraryBridges.ts';
import { tileOf } from '../src/place/simCore.ts';
import { treesOffBridges } from '../src/place/worldTrees.ts';

test('a world tile is levelled at a bridge\'s end, and evens out to its own ground; one with samples too far apart is not', () => {
  const [{ lat, lon, height, radius, blend }] = BRIDGE_GROUND, tile = tileOf(lat, lon, 14), level = levelledIn(tile, 12);
  assert.ok(level);
  assert.equal(level(lat, lon, 90), height);
  assert.equal(level(lat + (radius + blend + 60) / 111_320, lon, 90), 90);
  assert.equal(levelledIn(tile, 100), undefined);
  assert.equal(levelledIn({ ...tile, x: tile.x + 3 }, 12), undefined);
});

test('no tree stands under a bridge of the library, and those beside it stay', () => {
  const tile = tileOf(37.8315, -122.4797, 14), tree = (u: number, v: number) => ({ u, v, height: 12, kind: 0 });
  const trees = Array.from({ length: 40_000 }, (_, i) => tree((i % 200 + 0.5) / 200, (Math.floor(i / 200) + 0.5) / 200)), left = treesOffBridges(tile, trees);
  assert.ok(left.length < trees.length && left.length > trees.length * 0.97, `${left.length}`);
  assert.deepEqual(treesOffBridges({ ...tile, x: tile.x + 3 }, trees), trees);
});
