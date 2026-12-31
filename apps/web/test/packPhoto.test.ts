import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packedLevels } from '../src/render/packPhoto.ts';

test('a packed photo ends before the sizes that crash Intel\'s driver on Linux', () => {
  assert.equal(packedLevels(4096, 4096), 10); // 8 px; the size of 4 px crashed a HD 5500
  assert.equal(packedLevels(1024, 512), 7); // 16x8
  assert.equal(packedLevels(1536, 1536), 7); // 24 px: 3 blocks, so the next one begins off a multiple of 4
  assert.equal(packedLevels(1000, 1000), 0); // it would end at once: stays unpacked
  assert.equal(packedLevels(768, 768), 6); // 1 kind: 24x24
  assert.equal(packedLevels(1536, 768), 6); // 2 kinds: 48x24
  assert.equal(packedLevels(1536, 1536), 7); // 3-4 kinds: 24x24
  assert.equal(packedLevels(2304, 1536), 6); // 5-6 kinds in 3x2: 72x48, 3 px a view
  assert.equal(packedLevels(3072, 1536), 7); // 7-8 kinds in 4x2: 48x24
  assert.equal(packedLevels(3840, 1536), 6); // 9-10 kinds in 5x2: 120x48
  assert.equal(packedLevels(3072, 3072), 8); // 11-16 kinds in 4x4: 24x24
  assert.equal(packedLevels(1792, 3072), 6); // billboards of six kinds
  assert.equal(packedLevels(1792, 4096), 6); // billboards of eight kinds
  assert.equal(packedLevels(2304, 2304), 0); // avoided by impostorGrid: 3x3 ends at 72x72 (> 64)
});
