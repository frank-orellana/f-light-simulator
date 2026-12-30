import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { PlaceManifest } from '../src/place/manifest.ts';

const dir = mkdtempSync(join(tmpdir(), 'geodata-settings-'));
process.env.F_LIGHT_PLACE_SETTINGS = dir;
const { checkSettings, findSettings, readSettings, saveSettings, settingsFromManifest } = await import('../src/place/settings.ts');

test('saveSettings: null resets a field to Default; bad values are refused', () => {
  saveSettings('kpym', { tier: 'low', imagerySourceId: 'us-naip' }, { slug: 'kpym', kind: 'airport', name: 'Plymouth', code: 'KPYM', lat: 41.9, lon: -70.7 });
  assert.equal(readSettings('kpym')?.tier, 'low');
  assert.throws(() => saveSettings('kpym', { includeIntermediateZooms: 'false' }));
  saveSettings('kpym', { includeIntermediateZooms: true });
  assert.equal(readSettings('kpym')?.includeIntermediateZooms, true);
  saveSettings('kpym', { includeIntermediateZooms: null });
  assert.equal(readSettings('kpym')?.includeIntermediateZooms, undefined);
  saveSettings('kpym', { tier: null, imagerySourceId: null });
  const s = readSettings('kpym')!;
  assert.equal(s.tier, undefined);
  assert.equal(s.imagerySourceId, undefined); // Default: no photos baked
  assert.throws(() => saveSettings('kpym', { budget_mb: -1 }));
  assert.ok(checkSettings({ spots: { drone: { start: [0, 0], heading_deg: 0, pilot: [0] as unknown as [number, number] } } }).length);
  assert.deepEqual(checkSettings({ spots: { drone: { start: [0, 0], heading_deg: 0 }, helicopter: { same: 'rcAirplane' } } }), []);
  assert.ok(checkSettings({ spots: { drone: { same: 'drone' } } }).length, 'not the same as itself');
  assert.match(checkSettings({ spots: { rcAirplane: { same: 'rcHelicopter' } } }).join(), /circle/, 'rcHelicopter is on Default: the same as rcAirplane');
});

test('airportScan: a scan project of its name only', () => {
  assert.deepEqual(checkSettings({ airportScan: 'MA_CentralEastern_1_2021' }), []);
  assert.ok(checkSettings({ airportScan: '../elsewhere' }).length);
});

test('findSettings: by slug or airport code, with or without the K', () => {
  assert.equal(findSettings('kpym')?.slug, 'kpym');
  assert.equal(findSettings('KPYM')?.slug, 'kpym');
  assert.equal(findSettings('PYM')?.slug, 'kpym');
  assert.equal(findSettings('kbos'), null);
});

test('settingsFromManifest: a place built before settings keeps what its build chose', () => {
  const m = {
    slug: 'kbos', kind: 'airport', name: 'Logan', tier: 'hero', built: '2026-12-01T00:00:00Z', worldReach_m: 20000,
    origin: { lat: 42.36, lon: -71.0, elevation_m: 6 }, airport: { icao: 'KBOS' },
    imagery: { rings: [{ name: 'far', half_m: 3500, sourceId: 'us-ma-massgis-ortho-2025' }, { name: 'pilot', half_m: 500, sourceId: 'us-ma-massgis-ortho-2025' }] },
    detailZones: [{ name: 'KBOS', x: 0, z: 0, radius_m: 3750, maxZoom: 15 }],
    flyingArea: { x: 10, z: 20, half_m: 900 },
  } as unknown as PlaceManifest;
  const s = settingsFromManifest(m);
  assert.equal(s.code, 'KBOS');
  assert.equal(s.imagerySourceId, 'us-ma-massgis-ortho-2025');
  assert.deepEqual(s.rings, { pilot: 500, far: 3500 });
  assert.deepEqual(s.detailZone, { radius_m: 3750, maxZoom: 15 });
  assert.equal(s.worldReach_km, 20);
  assert.deepEqual(s.flyingArea, { x: 10, z: 20, half_m: 900 });
  assert.equal(s.features, false); // the build had no scenery files
  rmSync(dir, { recursive: true, force: true });
});

test('bundleIn: a list of build targets, each once; it comes back from a built place', () => {
  assert.deepEqual(checkSettings({ bundleIn: ['web', 'android', 'quest'] }), []);
  assert.deepEqual(checkSettings({ bundleIn: [] }), []);
  assert.deepEqual(checkSettings({ waterSource: 'openstreetmap' }), []);
  assert.match(checkSettings({ waterSource: 'nhd' as never }).join(), /waterSource/);
  assert.deepEqual(checkSettings({ treeReach_m: 800 }), []);
  assert.match(checkSettings({ treeReach_m: 100 }).join(), /treeReach_m/);
  for (const bad of [['web', 'web'], ['switch'], 'web']) {
    assert.match(checkSettings({ bundleIn: bad as never }).join(), /bundleIn: a list of build targets/);
  }
  const built = { slug: 'kowd', name: 'Norwood', kind: 'airport', origin: { lat: 42.19, lon: -71.17, elevation_m: 15 }, built: '2026-12-21T00:00:00Z', worldReach_m: 0 };
  assert.deepEqual(settingsFromManifest({ ...built, bundleIn: ['android'] } as unknown as PlaceManifest).bundleIn, ['android']);
  assert.equal(settingsFromManifest({ ...built, bundleIn: [] } as unknown as PlaceManifest).bundleIn, undefined);
});
