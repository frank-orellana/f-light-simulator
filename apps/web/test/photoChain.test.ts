import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoChain, windowTakes } from '../src/render/photoChain.ts';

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

test('a window takes finer photos than its own only where there are none of its zoom: packed ones have no coarser', () => {
  const fine = { z: 18, x: 74970, y: 100289 }, over = '17/37485/50144';
  assert.equal(windowTakes(17, fine, () => false), true);
  assert.equal(windowTakes(17, fine, (name) => name === '16/18742/25072'), true);
  assert.equal(windowTakes(17, fine, (name) => name === over), false);
  assert.equal(windowTakes(17, { z: 17, x: 37485, y: 50144 }, () => true), true);
  assert.equal(windowTakes(Infinity, fine, () => true), true);
});
