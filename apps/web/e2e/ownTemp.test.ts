import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { clearLeft } from './ownTemp.ts';

test('only what browsers left more than a day ago is removed', () => {
  const folder = mkdtempSync(join(tmpdir(), 'own-temp-')), now = Date.now();
  try {
    for (const [name, hours] of [['playwright_chromiumdev_profile-old', 30], ['playwright_chromiumdev_profile-new', 2], ['f-light-first-old', 50], ['f-light-bench', 50]] as const) {
      mkdirSync(join(folder, name));
      const at = new Date(now - hours * 3_600_000);
      utimesSync(join(folder, name), at, at);
    }
    assert.deepEqual(clearLeft(folder, now).sort(), ['f-light-first-old', 'playwright_chromiumdev_profile-old']);
    assert.deepEqual(readdirSync(folder).sort(), ['f-light-bench', 'playwright_chromiumdev_profile-new']);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
