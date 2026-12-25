import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillWater } from '../src/place/waterTiles.ts';

test('a lake in the north west is filled there, without its island, and cut at the tile\'s edges', () => {
  const wet = new Uint8Array(16 * 16);
  const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][];
  fillWater(wet, 16, [box(-64, -64, 2048, 2048), box(512, 512, 1024, 1024)], 4096);
  const at = (i: number, j: number) => wet[j * 16 + i]; // rows from the south
  assert.deepEqual([at(0, 15), at(7, 8), at(8, 8), at(7, 7), at(0, 0)], [1, 1, 0, 0, 0]);
  assert.deepEqual([at(2, 13), at(3, 12), at(4, 12)], [0, 0, 1], 'the island');
  assert.equal(wet.reduce((a, b) => a + b), 64 - 4);
});
