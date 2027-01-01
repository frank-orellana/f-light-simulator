// Runs the place builder itself (buildPlace.ts) on a small place by one of our bridges, with a made-up internet.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { scannedBuildings } from '../src/place/scanned.ts';

test('places build --out leaves the place there, and the ground tiles it asked for with the others', () => {
  const folder = mkdtempSync(join(tmpdir(), 'build-place-')), out = join(folder, 'out'), settings = join(folder, 'settings');
  try {
    const bridge = scannedBuildings().find((b) => b.bridge)!;
    mkdirSync(settings);
    writeFileSync(join(settings, 'by-a-bridge.json'), JSON.stringify({
      slug: 'by-a-bridge', kind: 'area', name: 'By a bridge', lat: bridge.lat, lon: bridge.lon, imagerySourceId: 'us-dc-ortho-2025',
      sharpAreas: [{ shape: 'circle', zoom: 14, bundled: true, points: [[0, 0], [100, 0]] }],
    }));
    const { status, stderr } = spawnSync(process.execPath, [
      '--import', new URL('madeUpInternet.ts', import.meta.url).href, join(import.meta.dirname, '../src/buildPlace.ts'), 'by-a-bridge', '--only=ground', `--out=${out}`,
    ], { encoding: 'utf8', env: { ...process.env, F_LIGHT_DATA: join(folder, 'data'), F_LIGHT_PLACES: join(folder, 'places'), F_LIGHT_BUILD_CACHE: join(folder, 'cache'), F_LIGHT_PLACE_SETTINGS: settings } });
    assert.equal(status, 0, stderr);
    assert.deepEqual(readdirSync(out).sort(), ['by-a-bridge', 'index.json']);
    assert.ok(existsSync(join(folder, 'places', 'tiles', 'terrain')), 'the bridge was compared with its ground');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
