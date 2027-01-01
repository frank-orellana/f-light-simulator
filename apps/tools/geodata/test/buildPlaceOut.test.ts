// Runs the place builder itself (buildPlace.ts) on a small place by one of our bridges, with a made-up internet.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { scannedBuildings } from '../src/place/scanned.ts';

/** In a folder of its own; build: the builder on the place, `answer` as madeUpInternet.ts has it. */
function inFolder(run: (folder: string, out: string, build: (answer: string) => { status: number | null; stderr: string }) => void) {
  const folder = mkdtempSync(join(tmpdir(), 'build-place-')), out = join(folder, 'out'), settings = join(folder, 'settings');
  try {
    const bridge = scannedBuildings().find((b) => b.bridge)!;
    mkdirSync(settings);
    writeFileSync(join(settings, 'by-a-bridge.json'), JSON.stringify({
      slug: 'by-a-bridge', kind: 'area', name: 'By a bridge', lat: bridge.lat, lon: bridge.lon, imagerySourceId: 'us-dc-ortho-2025',
      sharpAreas: [{ shape: 'circle', zoom: 14, bundled: true, points: [[0, 0], [100, 0]] }],
    }));
    run(folder, out, (answer) => spawnSync(process.execPath, [
      '--import', new URL('madeUpInternet.ts', import.meta.url).href, join(import.meta.dirname, '../src/buildPlace.ts'), 'by-a-bridge', '--only=ground', `--out=${out}`,
    ], { encoding: 'utf8', env: { ...process.env, F_LIGHT_DATA: join(folder, 'data'), F_LIGHT_PLACES: join(folder, 'places'), F_LIGHT_BUILD_CACHE: join(folder, 'cache'), F_LIGHT_PLACE_SETTINGS: settings, MADE_UP_ANSWER: answer } }));
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

const OWN = 'imagery.dcgis.dc.gov';

test('places build --out leaves the place there, and the ground tiles it asked for with the others; a photo its own source does not have is the next one\'s', () => {
  inFolder((folder, out, build) => {
    const { status, stderr } = build(`404 ${OWN}`);
    assert.equal(status, 0, stderr);
    assert.deepEqual(readdirSync(out).sort(), ['by-a-bridge', 'index.json']);
    assert.ok(existsSync(join(out, 'by-a-bridge', 'tiles', 'imagery')));
    assert.ok(existsSync(join(folder, 'places', 'tiles', 'terrain')), 'the bridge was compared with its ground');
  });
});

test('a sharp photo whose own source does not answer stops the build, which leaves the place as it was', () => {
  inFolder((_, out, build) => {
    const tiles = join(out, 'by-a-bridge', 'tiles');
    mkdirSync(tiles, { recursive: true });
    writeFileSync(join(tiles, 'before.jpg'), '');
    const { status, stderr } = build(`503 ${OWN}`);
    assert.notEqual(status, 0);
    assert.match(stderr, /by-a-bridge not built: us-dc-ortho-2025 did not answer for photo 14\/\d+\/\d+, .*build again when it answers/);
    assert.deepEqual(readdirSync(tiles), ['before.jpg'], 'no photo of another source');
    assert.deepEqual(readdirSync(out), ['by-a-bridge'], 'nothing half made beside it');
  });
});
