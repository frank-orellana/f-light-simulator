import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { initIndex, upsertSources } from '../src/db.ts';
import { DEFAULT_SOURCES } from '../src/defaultSources.ts';
import { GNIS_SOURCE, gnisStateUrl, landmarksFromGnis } from '../src/landmarks/gnis.ts';
import { landmarkKey, mergeLandmarks, SAME_LANDMARK_M } from '../src/landmarks/merge.ts';
import { upsertLandmarks } from '../src/landmarks/store.ts';
import {
  landmarksFromSparql, parseWktPoint, WIKIDATA_KINDS, WIKIDATA_SOURCE, wikidataQuery, type SparqlResults,
} from '../src/landmarks/wikidata.ts';

// --- Wikidata -----------------------------------------------------------------------------

test('wikidataQuery: one kind\'s classes, a country, the SI measures and a limit', () => {
  const q = wikidataQuery('tower', { country: 'Q30' }, 100);
  assert.match(q, /VALUES \?class \{ wd:Q12518 wd:Q11303 \}/);
  assert.match(q, /wdt:P17 wd:Q30\./);
  for (const p of ['P2044', 'P2048', 'P2043', 'P2046']) assert.match(q, new RegExp(`p:${p}/psn:${p}/wikibase:quantityAmount`));
  assert.match(q, /LIMIT 100$/);
});

test('wikidataQuery: a box uses the box service, corners as lon lat', () => {
  const q = wikidataQuery('lighthouse', { bbox: [-71.5, 41.5, -69.8, 42.6] });
  assert.match(q, /SERVICE wikibase:box/);
  assert.match(q, /cornerSouthWest "Point\(-71\.5 41\.5\)"/);
  assert.match(q, /cornerNorthEast "Point\(-69\.8 42\.6\)"/);
  assert.doesNotMatch(q, /wdt:P17/);
});

test('wikidataQuery: refuses an unknown kind, a country that is not an item, a bad box or limit', () => {
  assert.throws(() => wikidataQuery('volcano', { country: 'Q30' }), /unknown kind/);
  assert.throws(() => wikidataQuery('dam', { country: 'Q30 } . ?x ?y ?z {' }), /item id/);
  assert.throws(() => wikidataQuery('dam', { bbox: [-70, 42, -71, 43] }), /bbox/);
  assert.throws(() => wikidataQuery('dam', { country: 'Q30' }, 0), /limit/);
  assert.deepEqual(Object.keys(WIKIDATA_KINDS).sort(), ['bridge', 'canyon', 'dam', 'lighthouse', 'mountain', 'park', 'tower']);
});

test('parseWktPoint: Point(lon lat) to [lat, lon]; not a point, or off the Earth, is null', () => {
  assert.deepEqual(parseWktPoint('Point(-70.6631 42.0912)'), [42.0912, -70.6631]);
  assert.deepEqual(parseWktPoint('Point(1.5e1 -2)'), [-2, 15]);
  assert.equal(parseWktPoint('Point(200 10)'), null);
  assert.equal(parseWktPoint('LINESTRING(1 2, 3 4)'), null);
});

const entity = (q: string) => ({ value: `http://www.wikidata.org/entity/${q}` });
const SPARQL: SparqlResults = {
  results: {
    bindings: [
      // An item with two heights comes back twice: one row, the larger kept.
      { item: entity('Q1'), itemLabel: { value: 'Tall Tower' }, coord: { value: 'Point(-71 42)' }, height: { value: '120.5' } },
      { item: entity('Q1'), itemLabel: { value: 'Tall Tower' }, coord: { value: 'Point(-71 42)' }, height: { value: '130' } },
      // A bridge: its length is its size.
      { item: entity('Q2'), itemLabel: { value: 'Long Bridge' }, coord: { value: 'Point(-70 41)' }, length: { value: '1400' }, height: { value: '40' } },
      // A park: the side of its area.
      { item: entity('Q3'), itemLabel: { value: 'Big Park' }, coord: { value: 'Point(-110 44)' }, area: { value: '4000000' } },
      // A peak: its elevation is no extent.
      { item: entity('Q4'), itemLabel: { value: 'Peak' }, coord: { value: 'Point(-105 39)' }, elevation: { value: '4300' } },
      // Left out: no English label (the label service gives the id), no point.
      { item: entity('Q5'), itemLabel: { value: 'Q5' }, coord: { value: 'Point(0 1)' } },
      { item: entity('Q6'), itemLabel: { value: 'Nowhere' } },
    ],
  },
};

test('landmarksFromSparql: one row per item, measures rounded, size from length, height or area', () => {
  const rows = landmarksFromSparql('tower', SPARQL);
  assert.deepEqual(rows.map((r) => r.id), ['wikidata:Q1', 'wikidata:Q2', 'wikidata:Q3', 'wikidata:Q4']);
  const [tower, bridge, park, peak] = rows;
  assert.equal(tower.height_m, 130);
  assert.equal(tower.size_m, 130);
  assert.equal(tower.kind, 'tower');
  assert.deepEqual([tower.lat, tower.lon], [42, -71]);
  assert.equal(bridge.length_m, 1400);
  assert.equal(bridge.size_m, 1400);
  assert.equal(park.size_m, 2000);
  assert.equal(peak.elevation_m, 4300);
  assert.equal(peak.size_m, null);
  assert.deepEqual(landmarksFromSparql('dam', { results: { bindings: [] } }), []);
});

// --- GNIS ---------------------------------------------------------------------------------

// The header and rows as in USGS's DomesticNames_MA.txt (byte order mark included).
const HEADER = '\uFEFFfeature_id|feature_name|feature_class|state_name|state_numeric|county_name|county_numeric|map_name|date_created|date_edited|bgn_type|bgn_authority|bgn_date|prim_lat_dms|prim_long_dms|prim_lat_dec|prim_long_dec|source_lat_dms|source_long_dms|source_lat_dec|source_long_dec';
const GNIS = [
  HEADER,
  '598524|Day Mountain|Summit|Massachusetts|25|Berkshire|003|Pittsfield East|02/24/1974|02/12/2022||||422744N|0730939W|42.4621791|-73.1608478|||0.0|0.0',
  '598559|West Bridgewater|Populated Place|Massachusetts|25|Plymouth|023|Brockton|02/24/1974|06/07/2022||||420108N|0710028W|42.0189894|-71.0078215|||0.0|0.0',
  '205670|Bradley Brook|Stream|Connecticut|09|Capitol|110|Tariffville|09/12/1979|10/19/2015||||415841N|0724801W|41.9781517|-72.8003741|420137N|0724851W|42.0269609|-72.8140426',
  '1|No Place|Summit|Massachusetts|25|X|0|Y|||||||||0.0|0.0||||',
  '',
].join('\r\n');

test('landmarksFromGnis: the classes worth flying to, as our kinds, with GNIS ids', () => {
  const rows = landmarksFromGnis(GNIS);
  assert.deepEqual(rows, [
    { id: 'gnis:598524', name: 'Day Mountain', kind: 'mountain', lat: 42.4621791, lon: -73.1608478, size_m: null, elevation_m: null, height_m: null, length_m: null },
    { id: 'gnis:598559', name: 'West Bridgewater', kind: 'city', lat: 42.0189894, lon: -71.0078215, size_m: null, elevation_m: null, height_m: null, length_m: null },
  ]);
});

test('landmarksFromGnis: the older national file\'s upper-case columns and elevation read too', () => {
  const old = 'FEATURE_ID|FEATURE_NAME|FEATURE_CLASS|PRIM_LAT_DEC|PRIM_LONG_DEC|ELEV_IN_M\n42|Mount Old|Summit|44.27|-71.30|1917\n';
  assert.deepEqual(landmarksFromGnis(old).map((r) => [r.id, r.elevation_m]), [['gnis:42', 1917]]);
  assert.deepEqual(landmarksFromGnis(GNIS, { Stream: 'river' }).map((r) => r.name), ['Bradley Brook']);
  assert.throws(() => landmarksFromGnis('a|b|c\n1|2|3'), /Domestic Names/);
});

test('gnisStateUrl: a two-letter state only', () => {
  assert.equal(gnisStateUrl('MA'), 'https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/DomesticNames/DomesticNames_MA_Text.zip');
  assert.throws(() => gnisStateUrl('../x'), /two-letter/);
});

// --- Into the index -----------------------------------------------------------------------

test('upsertLandmarks: rows land in the index under their source; importing again replaces them', () => {
  const db = initIndex(new DatabaseSync(':memory:'));
  // Both sources are default rows (pnpm seed), which landmarks refer to.
  const sources = DEFAULT_SOURCES.filter((s) => s.id === WIKIDATA_SOURCE || s.id === GNIS_SOURCE);
  assert.equal(sources.length, 2);
  upsertSources(db, sources);
  assert.equal(upsertLandmarks(db, WIKIDATA_SOURCE, landmarksFromSparql('tower', SPARQL)), 4);
  assert.equal(upsertLandmarks(db, GNIS_SOURCE, landmarksFromGnis(GNIS)), 2);
  const tower = db.prepare('SELECT * FROM landmarks WHERE id = ?').get('wikidata:Q1') as Record<string, unknown>;
  assert.equal(tower.source, WIKIDATA_SOURCE);
  assert.equal(tower.height_m, 130);
  // Again, renamed: still one row.
  const renamed = landmarksFromSparql('tower', SPARQL).map((r) => (r.id === 'wikidata:Q1' ? { ...r, name: 'Taller Tower' } : r));
  upsertLandmarks(db, WIKIDATA_SOURCE, renamed);
  assert.equal((db.prepare('SELECT count(*) AS n FROM landmarks').get() as { n: number }).n, 6);
  assert.equal((db.prepare('SELECT name FROM landmarks WHERE id = ?').get('wikidata:Q1') as { name: string }).name, 'Taller Tower');
  assert.equal((db.prepare('SELECT count(*) AS n FROM landmarks WHERE source = ?').get(GNIS_SOURCE) as { n: number }).n, 2);
  db.close();
});

test('initIndex: an older landmarks table gets the new columns', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE landmarks (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT, lat REAL NOT NULL, lon REAL NOT NULL, size_m REAL, source TEXT)');
  initIndex(db);
  const cols = (db.prepare('PRAGMA table_info(landmarks)').all() as { name: string }[]).map((c) => c.name);
  for (const c of ['elevation_m', 'height_m', 'length_m']) assert.ok(cols.includes(c), c);
  db.close();
});

// --- Merging in build-place ---------------------------------------------------------------

const lm = (id: string, name: string, kind: string | null, x: number, z: number, size_m: number | null = null) =>
  ({ id, name, kind, x, z, size_m, sourceId: id.split(':')[0] });

test('landmarkKey: case, accents, punctuation, notes in brackets and Mt or Mtn do not matter', () => {
  assert.equal(landmarkKey('Mt. Washington'), landmarkKey('Mount Washington (New Hampshire)'));
  assert.equal(landmarkKey('Pico de Orizaba'), landmarkKey('PICO DE ORIZABA'));
  assert.equal(landmarkKey('Volcán de Santa Ana'), 'volcan de santa ana');
  assert.equal(landmarkKey('Bald Mtn'), 'bald mountain');
  assert.notEqual(landmarkKey('Mount Tom'), landmarkKey('Mount Toby'));
});

test('mergeLandmarks: a peak in both Wikidata and GNIS is one row, Wikidata\'s, with the larger size', () => {
  const out = mergeLandmarks([
    lm('gnis:1', 'Mt Monadnock', 'mountain', 100, 200),
    lm('wikidata:Q1', 'Mount Monadnock', 'mountain', 340, 150, 2000),
  ]);
  assert.deepEqual(out, [lm('wikidata:Q1', 'Mount Monadnock', 'mountain', 340, 150, 2000)]);
  // Whichever comes first, Wikidata's row stays, in the first one's place.
  const flipped = mergeLandmarks([lm('wikidata:Q1', 'Mount Monadnock', 'mountain', 340, 150, null), lm('gnis:1', 'Mt Monadnock', 'mountain', 100, 200, 800), lm('gnis:2', 'Gap Mountain', 'mountain', 0, 0)]);
  assert.deepEqual(flipped.map((l) => [l.id, l.size_m]), [['wikidata:Q1', 800], ['gnis:2', null]]);
});

test('mergeLandmarks: another kind, another name or too far apart stays two rows', () => {
  const keep = (rows: ReturnType<typeof lm>[]) => assert.equal(mergeLandmarks(rows).length, rows.length);
  keep([lm('wikidata:Q1', 'Mount Tom', 'mountain', 0, 0), lm('gnis:1', 'Mount Tom', 'city', 0, 0)]);
  keep([lm('wikidata:Q1', 'Mount Tom', 'mountain', 0, 0), lm('gnis:1', 'Mount Toby', 'mountain', 0, 0)]);
  keep([lm('wikidata:Q1', 'Bald Mountain', 'mountain', 0, 0), lm('gnis:1', 'Bald Mountain', 'mountain', SAME_LANDMARK_M + 1, 0)]);
  assert.equal(mergeLandmarks([lm('gnis:2', 'Bald Mountain', 'mountain', 0, 0), lm('gnis:1', 'Bald Mtn', 'mountain', 0, SAME_LANDMARK_M)]).length, 1);
});
