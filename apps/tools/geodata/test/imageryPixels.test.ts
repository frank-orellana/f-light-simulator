import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';

test('past the sharpest zoom of a source: a quarter of its tile, as large as any', async () => {
  const cache = mkdtempSync(join(tmpdir(), 'imagery-'));
  process.env.F_LIGHT_BUILD_CACHE = cache;
  try {
    const { imageryPixels } = await import('../src/place/worldImagery.ts');
    // Red in the west half, blue in the east.
    const rgb = Buffer.alloc(256 * 256 * 3);
    for (let i = 0; i < 256 * 256; i++) rgb[3 * i + (i % 256 < 128 ? 0 : 2)] = 255;
    mkdirSync(join(cache, 'tiles', 's', '3', '2'), { recursive: true });
    writeFileSync(join(cache, 'tiles', 's', '3', '2', '1'), await sharp(rgb, { raw: { width: 256, height: 256, channels: 3 } }).png().toBuffer());
    const source = { id: 's', url: 'http://localhost/{z}/{x}/{y}', maxZoom: 3 };
    for (const [x, channel] of [[2, 0], [3, 2]]) {
      const part = await imageryPixels(source, 4, x, 5);
      assert.equal(part?.length, 256 * 256 * 3);
      for (const at of [0, 255, 256 * 256 - 1]) assert.ok(part[3 * at + channel] > 240, `${x} ${at}`);
    }
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});
