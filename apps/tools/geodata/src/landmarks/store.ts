// Landmarks into the index's `landmarks` table (db.ts), from any source (Wikidata, GNIS):
// one row per id, a later import of the same id replacing what it had.
import type { DatabaseSync } from 'node:sqlite';

export interface LandmarkRow {
  /** 'wikidata:Q118841', 'gnis:2083347'. */
  id: string;
  name: string;
  /** mountain, canyon, bridge, tower, dam, park, lighthouse, city, island … */
  kind: string | null;
  lat: number;
  lon: number;
  /** Rough extent, m: what to fetch around it. */
  size_m: number | null;
  elevation_m: number | null;
  height_m: number | null;
  length_m: number | null;
}

/** Inserts or replaces these landmarks under source; returns how many were written. */
export function upsertLandmarks(db: DatabaseSync, source: string, rows: readonly LandmarkRow[]): number {
  const stmt = db.prepare(`INSERT INTO landmarks (id, name, kind, lat, lon, size_m, source, elevation_m, height_m, length_m)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, lat = excluded.lat, lon = excluded.lon,
      size_m = excluded.size_m, source = excluded.source, elevation_m = excluded.elevation_m,
      height_m = excluded.height_m, length_m = excluded.length_m`);
  db.exec('BEGIN');
  try {
    for (const r of rows) {
      stmt.run(r.id, r.name, r.kind, r.lat, r.lon, r.size_m, source, r.elevation_m, r.height_m, r.length_m);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return rows.length;
}

/** A finite number, or null (for optional measures). */
export const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Whether lat, lon is a point on Earth (and not GNIS's 0, 0 for "unknown"). */
export const validPoint = (lat: number | null, lon: number | null): boolean =>
  lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
