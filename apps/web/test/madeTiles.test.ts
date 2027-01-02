// The benchmark's made-up world (e2e/madeTiles.ts): files the game can read, and ground without steps between its tiles.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeTerrain } from '@f-light/core/terrain';
import { decodeWorldBuildings } from '@f-light/core/worldBuildings';
import { decodeStreetTile, streetTileOrigin } from '@f-light/core/worldStreets';
import { decodeWorldTrees } from '@f-light/core/worldTrees';
import { madeTile } from '../e2e/madeTiles.ts';

const body = async (file: string) => (await madeTile(file))!.body.slice().buffer;
const heights = async (file: string) => decodeTerrain(await body(file)).chunks[0];

test('a tile of each layer is what the game reads, and the same each time', async () => {
  const tile = { z: 14, x: 4968, y: 6080 }, at = '14/4968/6080';
  assert.ok(decodeWorldTrees(await body(`trees/${at}.bin`)).length > 1000);
  assert.ok(decodeWorldBuildings(await body(`buildings/${at}.bin`)).length > 500);
  assert.ok(decodeStreetTile(await body(`streets/${at}.bin`), tile, streetTileOrigin(tile)).length > 10);
  const photo = await madeTile(`imagery/${at}.jpg`);
  assert.deepEqual([photo!.type, [...photo!.body.slice(0, 2)]], ['image/jpeg', [0xff, 0xd8]]);
  assert.deepEqual(await body(`trees/${at}.bin`), await body(`trees/${at}.bin`));
});
test('the ground of neighbours meets, and a finer tile lies on its parent', async () => {
  const west = await heights('terrain/13/2484/3040.bin'), east = await heights('terrain/13/2485/3040.bin'), n = west.size;
  for (let row = 0; row < n; row++) assert.ok(Math.abs(west.heights[row * n + n - 1] - east.heights[row * n]) < 0.1);
  const child = await heights('terrain/14/4968/6081.bin'); // the south-west quarter
  assert.ok(Math.abs(child.heights[0] - west.heights[0]) < 0.1);
});
test('what it has not is undefined', async () => {
  assert.deepEqual(await Promise.all(['water/12/1242/1520.bin', 'trees/14/1/1.jpg', '../x'].map(madeTile)), [undefined, undefined, undefined]);
});
