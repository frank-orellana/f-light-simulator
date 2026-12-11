// The index: one SQLite file (data/index.sqlite) that says what exists, where, under which
// licence, and what has been fetched or built. Node's built-in SQLite, with an R*Tree for
// finding things by area.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from './paths.ts';
import type { CatalogSource } from './sources.ts';

const SCHEMA = `
-- Where data comes from, and what it allows.
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,          -- e.g. 'faa-nasr', 'us-ma-massgis-ortho-2025'
  name TEXT NOT NULL,
  kind TEXT NOT NULL,           -- airports | imagery | buildings | landcover | dem | landmarks
  coverage TEXT NOT NULL,       -- 'US', 'US-MA', or free-text coverage
  licence TEXT NOT NULL,        -- 'public domain', 'CC0', 'CC BY 4.0', 'ODbL 1.0' ...
  credit TEXT,                  -- the credit line the source asks for, if any
  endpoint TEXT,                -- service address (tile template, feature or image service)
  resolution_m REAL,            -- imagery and rasters: metres a pixel (or range text)
  notes TEXT
);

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
  cycle TEXT NOT NULL           -- NASR effective date
);
CREATE INDEX IF NOT EXISTS airports_id ON airports(id);
CREATE INDEX IF NOT EXISTS airports_icao ON airports(icao);
CREATE VIRTUAL TABLE IF NOT EXISTS airports_area USING rtree(rowid, min_lon, max_lon, min_lat, max_lat);

CREATE TABLE IF NOT EXISTS runways (
  site_no TEXT NOT NULL,
  id TEXT NOT NULL,             -- '06/24'
  length_ft REAL, width_ft REAL,
  surface TEXT,                 -- ASPH, CONC, TURF ...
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
  PRIMARY KEY (site_no, runway, id)
);

-- Landmarks: places worth flying to (Wikidata, GNIS ...).
CREATE TABLE IF NOT EXISTS landmarks (
  id TEXT PRIMARY KEY,          -- e.g. 'wikidata:Q118841'
  name TEXT NOT NULL,
  kind TEXT,                    -- mountain, canyon, bridge, building, city, river ...
  lat REAL NOT NULL, lon REAL NOT NULL,
  size_m REAL,                  -- rough extent, for choosing what to fetch around it
  source TEXT REFERENCES sources(id)
);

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
  ['sample_max_native_zoom', 'INTEGER'],
  ['sample_bbox', 'TEXT'],
];

function migrateSourcesTable(db: DatabaseSync) {
  const existing = new Set(
    (db.prepare('PRAGMA table_info(sources)').all() as { name: string }[]).map((c) => c.name),
  );
  for (const [col, def] of EXTRA_SOURCE_COLUMNS) {
    if (!existing.has(col)) {
      db.exec(`ALTER TABLE sources ADD COLUMN ${col} ${def};`);
    }
  }
}

export function openIndex(): DatabaseSync {
  mkdirSync(DATA, { recursive: true });
  const db = new DatabaseSync(join(DATA, 'index.sqlite'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  migrateSourcesTable(db);
  return db;
}

export function syncCatalogSources(db: DatabaseSync, rows: CatalogSource[]): void {
  const stmt = db.prepare(`INSERT OR REPLACE INTO sources (
    id, name, kind, coverage, licence, credit, endpoint, resolution_m, notes,
    provider, region, commercial_redistribution, attribution_required,
    download_method, access_url, alt_access, auth, cost, automated_download,
    automation_notes, format, pipeline_role, verification, verified_on, terms_url,
    sample_type, sample_url, sample_layers, sample_format, sample_max_native_zoom, sample_bbox
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  db.exec('BEGIN');
  try {
    for (const r of rows) {
      const resNum = r.resolution_m && /^\d+(\.\d+)?$/.test(r.resolution_m.trim())
        ? Number(r.resolution_m)
        : (r.resolution_m || null);
      const maxZoom = r.sample_max_native_zoom ? Number(r.sample_max_native_zoom) : null;
      stmt.run(
        r.source_id,
        r.name,
        r.category || 'imagery',
        r.coverage || r.region || '',
        r.licence || '',
        r.attribution_text || null,
        r.sample_url || r.access_url || null,
        resNum,
        r.notes || null,
        r.provider || null,
        r.region || null,
        r.commercial_redistribution || null,
        r.attribution_required || null,
        r.download_method || null,
        r.access_url || null,
        r.alt_access || null,
        r.auth || null,
        r.cost || null,
        r.automated_download || null,
        r.automation_notes || null,
        r.format || null,
        r.pipeline_role || null,
        r.verification || null,
        r.verified_on || null,
        r.terms_url || null,
        r.sample_type || null,
        r.sample_url || null,
        r.sample_layers || null,
        r.sample_format || null,
        Number.isFinite(maxZoom) ? maxZoom : null,
        r.sample_bbox || r.bbox || null,
      );
    }
    const keep = new Set(rows.map((r) => r.source_id));
    const existingIds = (db.prepare('SELECT id FROM sources').all() as { id: string }[]).map((r) => r.id);
    const del = db.prepare(
      'DELETE FROM sources WHERE id = ? AND NOT EXISTS (SELECT 1 FROM assets WHERE source = ?) AND NOT EXISTS (SELECT 1 FROM landmarks WHERE source = ?)',
    );
    for (const id of existingIds) {
      if (!keep.has(id)) del.run(id, id, id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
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

export interface FaaAirportDetail {
  site_no: string;
  id: string;
  icao: string | null;
  name: string;
  elevation_ft: number | null;
  pattern_altitude_ft: number | null;
  cycle: string;
  runways: { id: string; length_ft: number | null; width_ft: number | null; surface: string | null }[];
}

export function lookupFaaAirport(db: DatabaseSync, codes: string[]): FaaAirportDetail | null {
  const clean = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  if (!clean.length) return null;
  const q = db.prepare(`SELECT site_no, id, icao, name, elevation_ft, pattern_altitude_ft, cycle
    FROM airports WHERE icao = ? OR id = ? ORDER BY (icao = ?) DESC LIMIT 1`);
  for (const code of clean) {
    const row = q.get(code, code, code) as unknown as Omit<FaaAirportDetail, 'runways'> | undefined;
    if (row) {
      const runways = db
        .prepare('SELECT id, length_ft, width_ft, surface FROM runways WHERE site_no = ? ORDER BY length_ft DESC')
        .all(row.site_no) as unknown as FaaAirportDetail['runways'];
      return { ...row, runways };
    }
  }
  return null;
}
