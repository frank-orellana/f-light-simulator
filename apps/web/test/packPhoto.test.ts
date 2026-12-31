import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packedLevels } from '../src/render/packPhoto.ts';

test('a packed photo ends before the sizes that crash Intel\'s driver on Linux', () => {
  assert.equal(packedLevels(4096, 4096), 10); // 8 px; the size of 4 px crashed a HD 5500
  assert.equal(packedLevels(1024, 512), 7); // 16x8
  assert.equal(packedLevels(1536, 1536), 7); // 24 px: 3 blocks, so the next one begins off a multiple of 4
  assert.equal(packedLevels(1000, 1000), 0); // it would end at once: stays unpacked
  assert.equal(packedLevels(4608, 768), 6); // the impostors of six kinds: 144x24, 3 px a view
  assert.equal(packedLevels(1792, 3072), 6); // their billboards
});
