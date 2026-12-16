import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { initIndex, upsertSources } from '../src/db.ts';
import { imageryForAirport, indexImageryCoverage } from '../src/imageryCoverage.ts';
import type { SourceRecord } from '../src/sources.ts';

const source = (id: string, extra: Partial<SourceRecord>): SourceRecord => ({
  id, name: id, kind: 'imagery', coverage: '', licence: 'PD', sample_type: 'xyz', sample_url: `https://example.test/${id}/{z}/{x}/{y}`,
  commercial_redistribution: 'yes', automated_download: 'yes', pipeline_role: 'primary', ...extra,
});

/** An index with three airports, a few imagery sources and a terrain source. */
function index() {
  const db = initIndex(new DatabaseSync(':memory:'));
  upsertSources(db, [
    source('ma-ortho', { region: 'US-MA', resolution_m: '0.15', sample_max_native_zoom: 20 }),
    source('us-naip', { region: 'US', resolution_m: '0.6 m', sample_max_native_zoom: 17 }),
    // Its own box, around Boston only; not recommended (non-commercial).
    source('boston-only', { region: 'US-MA', sample_bbox: '-71.2,42.2,-70.9,42.5', resolution_m: 0.1, commercial_redistribution: 'no' }),
    source('world-sat', { region: 'WORLD', resolution_m: '1' }),
    source('nl-ortho', { region: 'NL', resolution_m: '0.08' }),
    source('us-dem', { kind: 'dem', region: 'US', sample_type: 'terrarium', resolution_m: '10' }),
    // No tile URL: the fetcher cannot use it, so it is not indexed.
    source('ma-no-url', { region: 'US-MA', sample_url: '' }),
  ]);
  const airport = db.prepare(`INSERT INTO airports (site_no, id, icao, name, type, lat, lon, cycle) VALUES (?, ?, ?, ?, 'AIRPORT', ?, ?, '2026-11-27')`);
  const area = db.prepare('INSERT INTO airports_area (rowid, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)');
  const add = (rowid: number, site: string, id: string, lat: number, lon: number) => {
    airport.run(site, id, `K${id}`, id, lat, lon);
    db.prepare('UPDATE airports SET rowid = ? WHERE site_no = ?').run(rowid, site);
    area.run(rowid, lon, lon, lat, lat);
  };
  add(1, '1.A', 'GHG', 42.0983, -70.6722); // Marshfield
  add(2, '2.A', 'BOS', 42.3656, -71.0096); // Boston Logan
  add(3, '3.A', 'DEN', 39.8617, -104.6731); // Denver: US, not Massachusetts
  return db;
}

test('indexImageryCoverage: each airport gets the regional imagery sources whose boxes hold it', () => {
  const db = index();
  assert.equal(indexImageryCoverage(db), 2 + 3 + 1);
  assert.deepEqual(imageryForAirport(db, '1.A').map((s) => s.source), ['ma-ortho', 'us-naip']);
  assert.deepEqual(imageryForAirport(db, '2.A').map((s) => s.source), ['ma-ortho', 'us-naip', 'boston-only']);
  assert.deepEqual(imageryForAirport(db, '3.A').map((s) => s.source), ['us-naip']);
  db.close();
});

test('indexImageryCoverage: global sources, other countries, terrain and unusable rows are left out', () => {
  const db = index();
  indexImageryCoverage(db);
  const listed = new Set((db.prepare('SELECT DISTINCT source FROM airport_imagery').all() as { source: string }[]).map((r) => r.source));
  for (const id of ['world-sat', 'nl-ortho', 'us-dem', 'ma-no-url']) assert.equal(listed.has(id), false, id);
  db.close();
});

test('imageryForAirport: resolution as metres a pixel, the deepest zoom, and whether it is recommended', () => {
  const db = index();
  indexImageryCoverage(db);
  assert.deepEqual(imageryForAirport(db, '2.A'), [
    { source: 'ma-ortho', resolution_m: 0.15, max_zoom: 20, recommended: true },
    { source: 'us-naip', resolution_m: 0.6, max_zoom: 17, recommended: true },
    { source: 'boston-only', resolution_m: 0.1, max_zoom: 19, recommended: false },
  ]);
  assert.deepEqual(imageryForAirport(db, 'nope'), []);
  db.close();
});

test('indexImageryCoverage: running again rebuilds, so a removed source drops out', () => {
  const db = index();
  indexImageryCoverage(db);
  db.prepare('DELETE FROM sources WHERE id = ?').run('ma-ortho');
  assert.equal(indexImageryCoverage(db), 4);
  assert.deepEqual(imageryForAirport(db, '1.A').map((s) => s.source), ['us-naip']);
  db.close();
});

test('airport_imagery never blocks removing a source or reloading the airports (pnpm airports)', () => {
  const db = index();
  indexImageryCoverage(db);
  db.prepare('DELETE FROM sources WHERE id = ?').run('us-naip');
  assert.deepEqual(imageryForAirport(db, '3.A'), []);
  db.exec('DELETE FROM airports; DELETE FROM airports_area;');
  assert.equal((db.prepare('SELECT count(*) AS n FROM airport_imagery').get() as { n: number }).n, 0);
  db.close();
});
