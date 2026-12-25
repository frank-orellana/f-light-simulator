import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packTileList, tileSet } from '../src/tileList.ts';

test('Each tile is found in its set, and one the store lacks in none', () => {
  const sets = new Map([['trees/14/4950/6059.bin', '1'], ['trees/14/4950/6060.bin', '3'], ['imagery/14/4950/6059.jpg', '10'], ['trees/13/4950/6061.bin', '1']]);
  const list = JSON.parse(JSON.stringify(packTileList(sets)));
  for (const [path, set] of sets) assert.equal(tileSet(list, path), set, path);
  assert.equal(tileSet(list, 'trees/14/4950/6060.bin?v=2'), '3');
  for (const path of ['trees/14/4950/6061.bin', 'trees/14/4951/6059.bin', 'city/14/4950/6059.bin']) assert.equal(tileSet(list, path), undefined, path);
});
