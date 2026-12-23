import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { PlaceIndex, PlaceManifest } from '../src/place/manifest.ts';

const dir = mkdtempSync(join(tmpdir(), 'geodata-edits-'));
const places = join(dir, 'places');
process.env.F_LIGHT_PLACE_SETTINGS = join(dir, 'settings');
const { editPlace } = await import('../src/place/edits.ts');
const { readSettings } = await import('../src/place/settings.ts');
after(() => rmSync(dir, { recursive: true, force: true }));

const base = { slug: 'kpym', kind: 'airport' as const, name: 'Plymouth', code: 'KPYM', lat: 41.9, lon: -70.7, created: '', updated: '' };
/** A built place, as much of its place.json as the edit and the index read. */
function built(shippable = true): void {
  mkdirSync(join(places, 'kpym'), { recursive: true });
  writeFileSync(join(places, 'kpym', 'place.json'), JSON.stringify({
    schema: 5, id: 'airport:KPYM', slug: 'kpym', name: 'Plymouth Municipal Airport', kind: 'airport', version: 4,
    origin: { lat: 41.9, lon: -70.7, elevation_m: 45 }, files: [], bundleIn: [],
    release: { shippable, reasons: shippable ? [] : ['us-ma-ccap-2016: no commercial use'] },
  }));
}
const manifest = () => JSON.parse(readFileSync(join(places, 'kpym', 'place.json'), 'utf8')) as PlaceManifest;
const index = () => JSON.parse(readFileSync(join(places, 'index.json'), 'utf8')) as PlaceIndex;

test('a rename reaches the settings, the built place.json and the index, with its version counted up', () => {
  built();
  const { settings, manifest: m } = editPlace(places, 'kpym', base, { name: '  Plymouth, MA  ' });
  assert.equal(settings.name, 'Plymouth, MA');
  assert.equal(readSettings('kpym')?.name, 'Plymouth, MA');
  assert.equal(m?.version, 5);
  assert.equal(manifest().name, 'Plymouth, MA');
  assert.equal(index().places[0].name, 'Plymouth, MA');
  // The same name again changes nothing.
  assert.equal(editPlace(places, 'kpym', readSettings('kpym')!, { name: 'Plymouth, MA' }).manifest?.version, 5);
});

test('a name is 1 to 100 characters, and a refused edit changes nothing', () => {
  for (const name of ['', '   ', 'x'.repeat(101)]) {
    assert.throws(() => editPlace(places, 'kpym', readSettings('kpym')!, { name }), /1 to 100/);
  }
  assert.equal(manifest().name, 'Plymouth, MA');
});

test('the builds that bundle it: in their own order, each once; none is online only', () => {
  const { settings, manifest: m } = editPlace(places, 'kpym', readSettings('kpym')!, { bundleIn: ['quest', 'web', 'web'] });
  assert.deepEqual(settings.bundleIn, ['web', 'quest']);
  assert.deepEqual(m?.bundleIn, ['web', 'quest']);
  assert.deepEqual(index().places[0].bundleIn, ['web', 'quest']);
  assert.equal(m?.version, 6);
  assert.throws(() => editPlace(places, 'kpym', readSettings('kpym')!, { bundleIn: ['xbox' as 'web'] }), /build targets/);
  const none = editPlace(places, 'kpym', readSettings('kpym')!, { bundleIn: [] });
  assert.equal(none.settings.bundleIn, undefined, 'absent from the settings');
  assert.deepEqual(manifest().bundleIn, []);
});

test('a place that may not ship is never bundled, but may be taken out', () => {
  built(false);
  assert.throws(() => editPlace(places, 'kpym', readSettings('kpym')!, { bundleIn: ['web'] }), /may ship/);
  assert.deepEqual(manifest().bundleIn, []);
  assert.equal(editPlace(places, 'kpym', readSettings('kpym')!, { bundleIn: [] }).manifest?.version, 4, 'nothing to change');
});

test('a place not built yet: its settings alone', () => {
  const { settings, manifest: m } = editPlace(places, 'field-one', { ...base, slug: 'field-one', kind: 'field', code: undefined }, { name: 'Field one' });
  assert.equal(m, null);
  assert.equal(settings.name, 'Field one');
});
