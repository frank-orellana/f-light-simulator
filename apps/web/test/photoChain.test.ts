import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoChain, windowTakes, type PhotoState } from '../src/render/photoChain.ts';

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

test('a window takes finer photos than its own only where none of its zoom is there or on its way: packed ones have no coarser', () => {
  const fine = { z: 18, x: 74970, y: 100289 }, takes = (state: PhotoState) => windowTakes(17, fine, (name) => (name === '17/37485/50144' ? state : 'ok'));
  assert.equal(takes(undefined), true, 'not asked for, as under packed photos');
  assert.equal(takes('loading'), false, 'it comes: no finer one is decoded for nothing');
  assert.equal(takes('ok'), false);
  assert.equal(takes('missing'), true, 'there is none, or its server did not answer');
  assert.equal(windowTakes(17, { z: 17, x: 37485, y: 50144 }, () => 'ok'), true);
  assert.equal(windowTakes(Infinity, fine, () => 'ok'), true);
});
