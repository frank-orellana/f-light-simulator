import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePackList, packSet } from '../src/packList.ts';

test('Each pack is found in its set, and one the store lacks in none', () => {
  const sets = new Map([['features/14/4950/6059.pack', '1'], ['features/14/4950/6060.pack', '3'], ['photo/14/4950/6059.pack', '10'], ['features/13/4950/6061.pack', '1']]);
  const list = JSON.parse(JSON.stringify(makePackList(sets)));
  for (const [path, set] of sets) assert.equal(packSet(list, path), set, path);
  for (const path of ['features/14/4950/6061.pack', 'features/14/4951/6059.pack', 'city/14/4950/6059.pack']) assert.equal(packSet(list, path), undefined, path);
});
