import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoChain } from '../src/render/photoChain.ts';

const chain = Array.from({ length: 10 }, (_, i) => ({ z: i + 9, x: 0, y: 0 }));
const requests = (...zooms: number[]) => photoChain(chain,
  new Map(zooms.map(z => [`tiles/imagery/${z}/0/0.jpg`, 'url']))).map(t => t.z);

test('bundled photos skip missing intermediate levels and retain streamed refinements', () => {
  assert.deepEqual(requests(18), [18]);
  assert.deepEqual(requests(15, 16, 18), [15, 16, 18]);
  assert.deepEqual(requests(15, 16), [15, 16, 17, 18]);
  assert.deepEqual(requests(...chain.map(t => t.z)), chain.map(t => t.z));
});

test('unrelated bundled files do not change the normal world request chain', () => {
  assert.equal(photoChain(chain), chain);
  assert.equal(photoChain(chain, new Map([['tiles/imagery/18/1/0.jpg', 'url']])), chain);
});
