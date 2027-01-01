// The index: one SQLite file (data/index.sqlite) that is the single source of truth for
// data sources, FAA airports/runways (with R*Tree spatial index), landmarks, and downloaded assets.
import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_SOURCES } from './defaultSources.ts';
import { DATA, INDEX_DB } from './paths.ts';
import type { SourceRecord } from './sources.ts';

const SCHEMA = `
-- Where data comes from, what it allows, and how to preview/fetch it.
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,          -- e.g. 'faa-nasr', 'us-ma-massgis-ortho-2025'
  name TEXT NOT NULL,
  kind TEXT NOT NULL,           -- airports | imagery | buildings | landcover | dem | landmarks
  coverage TEXT NOT NULL,       -- geographic/temporal extent
  licence TEXT NOT NULL,        -- licence name or summary
  credit TEXT,                  -- required or suggested attribution text
  endpoint TEXT,                -- primary service or access URL
  resolution_m REAL,            -- ground sample distance in metres (number or range text)
  notes TEXT,
  provider TEXT,
  region TEXT,
  commercial_redistribution TEXT,
  attribution_required TEXT,
  download_method TEXT,
  access_url TEXT,
  alt_access TEXT,
  auth TEXT,
  cost TEXT,
  automated_download TEXT,
  automation_notes TEXT,
  format TEXT,
  pipeline_role TEXT,
  verification TEXT,
  verified_on TEXT,
  terms_url TEXT,
  sample_type TEXT,
  sample_url TEXT,
  sample_layers TEXT,
  sample_format TEXT,
  sample_lat REAL,
  sample_lon REAL,
  sample_zoom INTEGER,
  sample_max_native_zoom INTEGER,
  sample_note TEXT,
  sample_status TEXT,
  sample_bbox TEXT,
  project_impact TEXT
);
CREATE INDEX IF NOT EXISTS idx_sources_kind ON sources(kind);
CREATE INDEX IF NOT EXISTS idx_sources_region ON sources(region);
CREATE INDEX IF NOT EXISTS idx_sources_role ON sources(pipeline_role);

CREATE VIEW IF NOT EXISTS usable_imagery AS
SELECT * FROM sources
WHERE kind = 'imagery'
  AND pipeline_role IN ('primary', 'fallback')
  AND commercial_redistribution = 'yes'
  AND automated_download IN ('yes', 'yes_fair_use', 'yes_with_key');

CREATE VIEW IF NOT EXISTS needs_work AS
SELECT id, name, region, automated_download, commercial_redistribution, verification, notes
FROM sources
WHERE automated_download = 'unknown'
   OR commercial_redistribution = 'check'
   OR verification IN ('unverified', 'partial');

-- Every FAA landing facility (FAA NASR, refreshed every 28 days).
CREATE TABLE IF NOT EXISTS airports (
  site_no TEXT PRIMARY KEY,     -- FAA site number + type code, e.g. '09061.A'
  id TEXT NOT NULL,             -- FAA location id, e.g. 'GHG'
  icao TEXT,                    -- e.g. 'KGHG'
  name TEXT NOT NULL,
  type TEXT NOT NULL,           -- AIRPORT, HELIPORT, SEAPLANE BASE, GLIDERPORT, ULTRALIGHT, BALLOONPORT
  use TEXT,                     -- PU public, PR private
  city TEXT, state TEXT, country TEXT,
  lat REAL NOT NULL, lon REAL NOT NULL,
  elevation_ft REAL,
  pattern_altitude_ft REAL,
  status TEXT,                  -- O operational, CI closed indefinitely, CP closed permanently
  cycle TEXT NOT NULL,          -- NASR effective date
  mag_var REAL,                 -- signed degrees (east positive, west negative)
  tower_type TEXT,              -- ATCT, NON-ATCT, ...
  ctaf TEXT,
  windsock INTEGER,             -- 1 yes, 0 no
  segmented_circle INTEGER,     -- 1 yes, 0 no
  beacon TEXT                   -- WG, WGG, ...
);
CREATE INDEX IF NOT EXISTS airports_id ON airports(id);
CREATE INDEX IF NOT EXISTS airports_icao ON airports(icao);
CREATE VIRTUAL TABLE IF NOT EXISTS airports_area USING rtree(rowid, min_lon, max_lon, min_lat, max_lat);

CREATE TABLE IF NOT EXISTS runways (
  site_no TEXT NOT NULL,
  id TEXT NOT NULL,             -- '06/24'
  length_ft REAL, width_ft REAL,
  surface TEXT,                 -- ASPH, CONC, TURF ...
  edge_lights TEXT,             -- HIGH, MED, LOW ...
  PRIMARY KEY (site_no, id)
);
CREATE TABLE IF NOT EXISTS runway_ends (
  site_no TEXT NOT NULL,
  runway TEXT NOT NULL,
  id TEXT NOT NULL,             -- '06'
  true_heading REAL,
  lat REAL, lon REAL, elevation_ft REAL,
  displaced_threshold_ft REAL,
  right_traffic INTEGER,
  marking TEXT,                 -- PIR, NPI, BSC ...
  vgsi TEXT,                    -- P4L, P2L, V4L ...
  glide_angle REAL,             -- degrees, e.g. 3.0
  approach_lights TEXT,         -- MALSR, ALSF2, ODALS ...
  reil INTEGER,                 -- 1 yes, 0 no
  centerline_lights INTEGER,    -- 1 yes, 0 no
  tdz_lights INTEGER,           -- 1 yes, 0 no
  ils_type TEXT,                -- ILS, LOC, ...
  PRIMARY KEY (site_no, runway, id)
);

-- Landmarks: places worth flying to (Wikidata, GNIS ...).
CREATE TABLE IF NOT EXISTS landmarks (
  id TEXT PRIMARY KEY,          -- e.g. 'wikidata:Q118841'
  name TEXT NOT NULL,
  kind TEXT,                    -- mountain, canyon, bridge, building, city, river ...
  lat REAL NOT NULL, lon REAL NOT NULL,
  size_m REAL,                  -- rough extent, for choosing what to fetch around it
  source TEXT REFERENCES sources(id),
  elevation_m REAL,             -- above sea level (peaks)
  height_m REAL,                -- of the thing itself (towers, dams, bridges)
  length_m REAL                 -- (bridges, canyons, dams)
);
CREATE INDEX IF NOT EXISTS landmarks_source ON landmarks(source);

-- Which imagery sources cover each airport, and how sharp (pnpm imagery-coverage). Sources
-- with no bounds (global ones) cover every airport and are left out. Rows go with their
-- airport or source (a new FAA cycle, a source removed): run it again after either changes.
CREATE TABLE IF NOT EXISTS airport_imagery (
  site_no TEXT NOT NULL REFERENCES airports(site_no) ON DELETE CASCADE,
  source TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  resolution_m REAL,            -- ground sample distance, m a pixel (9999 when unknown)
  max_zoom INTEGER,             -- the source's deepest native zoom
  recommended INTEGER NOT NULL, -- 1: commercial redistribution and automated download allowed
  PRIMARY KEY (site_no, source)
);
CREATE INDEX IF NOT EXISTS airport_imagery_source ON airport_imagery(source);

-- What has been fetched or built for a place: tiles, game files. The cache on disk.
CREATE TABLE IF NOT EXISTS assets (
  place TEXT NOT NULL,          -- 'airport:KGHG', 'area:marshfield', 'landmark:wikidata:Q118841'
  source TEXT NOT NULL REFERENCES sources(id),
  what TEXT NOT NULL,           -- e.g. 'tiles z12-z18 (job_id)', 'buildings'
  path TEXT,                    -- under data/
  bytes INTEGER,
  status TEXT NOT NULL,         -- planned | fetching | done | failed
  updated TEXT NOT NULL,
  PRIMARY KEY (place, source, what)
);
`;

const EXTRA_SOURCE_COLUMNS: [string, string][] = [
  ['provider', 'TEXT'],
  ['region', 'TEXT'],
  ['commercial_redistribution', 'TEXT'],
  ['attribution_required', 'TEXT'],
  ['download_method', 'TEXT'],
  ['access_url', 'TEXT'],
  ['alt_access', 'TEXT'],
  ['auth', 'TEXT'],
  ['cost', 'TEXT'],
  ['automated_download', 'TEXT'],
  ['automation_notes', 'TEXT'],
  ['format', 'TEXT'],
  ['pipeline_role', 'TEXT'],
  ['verification', 'TEXT'],
  ['verified_on', 'TEXT'],
  ['terms_url', 'TEXT'],
  ['sample_type', 'TEXT'],
  ['sample_url', 'TEXT'],
  ['sample_layers', 'TEXT'],
  ['sample_format', 'TEXT'],
  ['sample_lat', 'REAL'],
  ['sample_lon', 'REAL'],
  ['sample_zoom', 'INTEGER'],
  ['sample_max_native_zoom', 'INTEGER'],
  ['sample_note', 'TEXT'],
  ['sample_status', 'TEXT'],
  ['sample_bbox', 'TEXT'],
  ['project_impact', 'TEXT'],
];

function migrateColumns(db: DatabaseSync, table: string, cols: [string, string][]) {
  const existing = new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name),
  );
  for (const [col, def] of cols) {
    if (!existing.has(col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  }
}

/** Landmark columns added after the first index. */
const LANDMARK_COLUMNS: [string, string][] = [['elevation_m', 'REAL'], ['height_m', 'REAL'], ['length_m', 'REAL']];

function migrateSourcesTable(db: DatabaseSync) {
  migrateColumns(db, 'sources', EXTRA_SOURCE_COLUMNS);
  // An index of before 2026-12-31 has the id of a saved photo search in some addresses, dead after a day: what the search is, instead (place/savedSearch.ts).
  const now = db.prepare("UPDATE sources SET sample_url = ? WHERE id = ? AND sample_url LIKE '%/mosaic/pc1.%'");
  for (const s of DEFAULT_SOURCES) if (s.sample_url?.includes('/mosaic/{')) now.run(s.sample_url, s.id);
}

function migrateAirportsTables(db: DatabaseSync) {
  migrateColumns(db, 'airports', [
    ['mag_var', 'REAL'],
    ['tower_type', 'TEXT'],
    ['ctaf', 'TEXT'],
    ['windsock', 'INTEGER'],
    ['segmented_circle', 'INTEGER'],
    ['beacon', 'TEXT'],
  ]);
  migrateColumns(db, 'runways', [['edge_lights', 'TEXT']]);
  migrateColumns(db, 'runway_ends', [
    ['marking', 'TEXT'],
    ['vgsi', 'TEXT'],
    ['glide_angle', 'REAL'],
    ['approach_lights', 'TEXT'],
    ['reil', 'INTEGER'],
    ['centerline_lights', 'INTEGER'],
    ['tdz_lights', 'INTEGER'],
    ['ils_type', 'TEXT'],
  ]);
}

export function openIndex(): DatabaseSync {
  mkdirSync(DATA, { recursive: true });
  // Opening writes (migrateSourcesTable), and so do other processes, as two bakes begun together: each waits for the other, where
  // SQLite by itself gives up at once ("database is locked").
  const db = new DatabaseSync(INDEX_DB, { timeout: 10_000 });
  db.exec('PRAGMA journal_mode = WAL;');
  return initIndex(db);
}

/** Creates the index's tables in db (and adds columns an older index lacks): openIndex, and tests on ':memory:'. */
export function initIndex(db: DatabaseSync): DatabaseSync {
  db.exec(SCHEMA);
  migrateSourcesTable(db);
  migrateAirportsTables(db);
  migrateColumns(db, 'landmarks', LANDMARK_COLUMNS);
  return db;
}

export function upsertSources(db: DatabaseSync, rows: SourceRecord[], pruneUnreferenced = false): void {
  const stmt = db.prepare(`INSERT OR REPLACE INTO sources (
    id, name, kind, coverage, licence, credit, endpoint, resolution_m, notes,
    provider, region, commercial_redistribution, attribution_required,
    download_method, access_url, alt_access, auth, cost, automated_download,
    automation_notes, format, pipeline_role, verification, verified_on, terms_url,
    sample_type, sample_url, sample_layers, sample_format,
    sample_lat, sample_lon, sample_zoom, sample_max_native_zoom,
    sample_note, sample_status, sample_bbox, project_impact
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  db.exec('BEGIN');
  try {
    for (const r of rows) {
      stmt.run(
        r.id,
        r.name,
        r.kind,
        r.coverage,
        r.licence,
        r.credit ?? null,
        r.endpoint ?? r.sample_url ?? r.access_url ?? null,
        r.resolution_m ?? null,
        r.notes ?? null,
        r.provider ?? null,
        r.region ?? null,
        r.commercial_redistribution ?? null,
        r.attribution_required ?? null,
        r.download_method ?? null,
        r.access_url ?? null,
        r.alt_access ?? null,
        r.auth ?? null,
        r.cost ?? null,
        r.automated_download ?? null,
        r.automation_notes ?? null,
        r.format ?? null,
        r.pipeline_role ?? null,
        r.verification ?? null,
        r.verified_on ?? null,
        r.terms_url ?? null,
        r.sample_type ?? null,
        r.sample_url ?? null,
        r.sample_layers ?? null,
        r.sample_format ?? null,
        r.sample_lat ?? null,
        r.sample_lon ?? null,
        r.sample_zoom ?? null,
        r.sample_max_native_zoom ?? null,
        r.sample_note ?? null,
        r.sample_status ?? null,
        r.sample_bbox ?? null,
        r.project_impact ?? null,
      );
    }
    if (pruneUnreferenced) {
      const keep = new Set(rows.map((r) => r.id));
      const existingIds = (db.prepare('SELECT id FROM sources').all() as { id: string }[]).map((r) => r.id);
      const del = db.prepare(
        'DELETE FROM sources WHERE id = ? AND NOT EXISTS (SELECT 1 FROM assets WHERE source = ?) AND NOT EXISTS (SELECT 1 FROM landmarks WHERE source = ?)',
      );
      for (const id of existingIds) {
        if (!keep.has(id)) del.run(id, id, id);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Adds the defaults `sources` does not have, all of them the first time. Rows already there are left
 * alone, so edits are preserved. A source added to the code later must reach an older index too:
 * without its row, the licence gate keeps every place built with it out of the game.
 */
export function ensureSourcesSeeded(db: DatabaseSync, defaults: SourceRecord[]): number {
  const have = new Set((db.prepare('SELECT id FROM sources').all() as { id: string }[]).map((r) => r.id));
  const missing = defaults.filter((s) => !have.has(s.id));
  if (missing.length) upsertSources(db, missing, false);
  return have.size + missing.length;
}

export function listAllSources(db: DatabaseSync): SourceRecord[] {
  return db.prepare('SELECT * FROM sources ORDER BY id').all() as unknown as SourceRecord[];
}

export interface AssetRecord {
  place: string;
  source: string;
  what: string;
  path: string | null;
  bytes: number;
  status: 'planned' | 'fetching' | 'done' | 'failed';
  updated: string;
}

export function upsertAsset(db: DatabaseSync, asset: AssetRecord): void {
  db.prepare(`INSERT OR REPLACE INTO assets (place, source, what, path, bytes, status, updated)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    asset.place,
    asset.source,
    asset.what,
    asset.path,
    asset.bytes,
    asset.status,
    asset.updated,
  );
}

export interface FaaRunwayEnd {
  id: string;
  true_heading: number | null;
  lat: number | null;
  lon: number | null;
  elevation_ft: number | null;
  displaced_threshold_ft: number | null;
  right_traffic: number | null;
  marking?: string | null;
  vgsi?: string | null;
  glide_angle?: number | null;
  approach_lights?: string | null;
  reil?: number | null;
  centerline_lights?: number | null;
  tdz_lights?: number | null;
  ils_type?: string | null;
}

export interface FaaRunwayDetail {
  id: string;
  length_ft: number | null;
  width_ft: number | null;
  surface: string | null;
  edge_lights?: string | null;
  ends: FaaRunwayEnd[];
}

export interface FaaAirportDetail {
  site_no: string;
  id: string;
  icao: string | null;
  name: string;
  type: string;
  use: string | null;
  status: string | null;
  city: string | null;
  state: string | null;
  /** The reference point. */
  lat?: number;
  lon?: number;
  elevation_ft: number | null;
  pattern_altitude_ft: number | null;
  cycle: string;
  mag_var?: number | null;
  tower_type?: string | null;
  ctaf?: string | null;
  windsock?: number | null;
  segmented_circle?: number | null;
  beacon?: string | null;
  runways: FaaRunwayDetail[];
}

export function lookupFaaAirport(db: DatabaseSync, codes: string[]): FaaAirportDetail | null {
  const clean = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  if (!clean.length) return null;
  const q = db.prepare(`SELECT site_no, id, icao, name, type, use, status, city, state, elevation_ft,
    lat, lon, pattern_altitude_ft, cycle, mag_var, tower_type, ctaf, windsock, segmented_circle, beacon
    FROM airports WHERE icao = ? OR id = ? ORDER BY (icao = ?) DESC LIMIT 1`);
  for (const code of clean) {
    const row = q.get(code, code, code) as unknown as Omit<FaaAirportDetail, 'runways'> | undefined;
    if (row) {
      const rwys = db
        .prepare('SELECT id, length_ft, width_ft, surface, edge_lights FROM runways WHERE site_no = ? ORDER BY length_ft DESC')
        .all(row.site_no) as unknown as Omit<FaaRunwayDetail, 'ends'>[];
      const endsByRwy = new Map<string, FaaRunwayEnd[]>();
      const allEnds = db
        .prepare(
          `SELECT runway, id, true_heading, lat, lon, elevation_ft, displaced_threshold_ft, right_traffic,
            marking, vgsi, glide_angle, approach_lights, reil, centerline_lights, tdz_lights, ils_type
          FROM runway_ends WHERE site_no = ? ORDER BY id`,
        )
        .all(row.site_no) as unknown as (FaaRunwayEnd & { runway: string })[];
      for (const e of allEnds) {
        const { runway, ...end } = e;
        let list = endsByRwy.get(runway);
        if (!list) {
          list = [];
          endsByRwy.set(runway, list);
        }
        list.push(end);
      }
      const runways: FaaRunwayDetail[] = rwys.map((r) => ({ ...r, ends: endsByRwy.get(r.id) ?? [] }));
      return { ...row, runways };
    }
  }
  return null;
}

export function getSource(db: DatabaseSync, id: string): SourceRecord | undefined {
  return db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as unknown as SourceRecord | undefined;
}

/** Writes only the given columns. Keys must come from checkSourceEdit, which allows known columns only. */
export function updateSource(db: DatabaseSync, id: string, fields: Partial<SourceRecord>): void {
  const keys = Object.keys(fields).filter((k) => k !== 'id');
  if (!keys.length) return;
  const set = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => (fields as Record<string, string | number | null>)[k] ?? null);
  db.prepare(`UPDATE sources SET ${set} WHERE id = ?`).run(...values, id);
}
