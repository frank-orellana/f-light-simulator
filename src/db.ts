// The index: one SQLite file (data/index.sqlite) that says what exists, where, under which
// licence, and what has been fetched or built. Node's built-in SQLite, with an R*Tree for
// finding things by area.
import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from './paths.ts';

const SCHEMA = `
-- Where data comes from, and what it allows.
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,          -- e.g. 'faa-nasr', 'massgis-ortho-2025'
  name TEXT NOT NULL,
  kind TEXT NOT NULL,           -- airports | imagery | buildings | landcover | elevation | landmarks
  coverage TEXT NOT NULL,       -- 'US', 'US-MA', ...
  licence TEXT NOT NULL,        -- 'public domain', 'CC0', 'ODbL' ...
  credit TEXT,                  -- the credit line the source asks for, if any
  endpoint TEXT,                -- service address (tile template, feature or image service)
  resolution_m REAL,            -- imagery and rasters: metres a pixel at best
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

-- Landmarks: places worth flying to (Wikidata, GNIS ...). Filled later.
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
  place TEXT NOT NULL,          -- 'airport:GHG', 'landmark:wikidata:Q118841'
  source TEXT NOT NULL REFERENCES sources(id),
  what TEXT NOT NULL,           -- e.g. 'ground 2km 1m', 'buildings'
  path TEXT,                    -- under data/
  bytes INTEGER,
  status TEXT NOT NULL,         -- planned | fetching | done | failed
  updated TEXT NOT NULL,
  PRIMARY KEY (place, source, what)
);
`;

export function openIndex() {
  mkdirSync(DATA, { recursive: true });
  const db = new DatabaseSync(`${DATA}/index.sqlite`);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}
