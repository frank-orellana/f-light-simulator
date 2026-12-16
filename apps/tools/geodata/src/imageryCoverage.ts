// Which imagery sources cover each airport, and how sharp they are: the airport_imagery table in
// data/index.sqlite (db.ts). A source covers an airport when the airport's point is inside the
// source's boxes (its sample_bbox, else its region's, as the tile fetcher uses them). Sources with
// no boxes (global ones) cover every airport and are not listed, so the table stays small.
// Run it with pnpm imagery-coverage (coverage.ts).
import type { DatabaseSync } from 'node:sqlite';
import { isRecommended, parseResolutionM, toTileSources, type SourceRecord } from './sources.ts';

export interface AirportImagery {
  source: string;
  /** m a pixel; 9999 when the source does not say. */
  resolution_m: number;
  max_zoom: number;
  recommended: boolean;
}

/** Rebuilds airport_imagery from the sources and airports tables; returns the rows written. */
export function indexImageryCoverage(db: DatabaseSync): number {
  const rows = db.prepare("SELECT * FROM sources WHERE kind = 'imagery'").all() as unknown as SourceRecord[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const inBox = db.prepare(`SELECT a.site_no FROM airports a JOIN airports_area r ON a.rowid = r.rowid
    WHERE r.min_lon >= ? AND r.max_lon <= ? AND r.min_lat >= ? AND r.max_lat <= ?`);
  const insert = db.prepare(`INSERT OR REPLACE INTO airport_imagery (site_no, source, resolution_m, max_zoom, recommended)
    VALUES (?, ?, ?, ?, ?)`);
  let written = 0;
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM airport_imagery');
    for (const s of toTileSources(rows)) {
      if (s.sourceKind !== 'imagery' || !s.bboxes) continue;
      const record = byId.get(s.id)!;
      const resolution = parseResolutionM(record.resolution_m), recommended = isRecommended(record) ? 1 : 0;
      const sites = new Set<string>();
      for (const [w, so, e, n] of s.bboxes) {
        for (const { site_no } of inBox.all(w, e, so, n) as { site_no: string }[]) sites.add(site_no);
      }
      for (const site of sites) {
        insert.run(site, s.id, resolution, s.maxZoom, recommended);
        written++;
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return written;
}

/** An airport's indexed sources (by site number), recommended ones first, then sharpest, then deepest. */
export function imageryForAirport(db: DatabaseSync, siteNo: string): AirportImagery[] {
  const rows = db.prepare(`SELECT source, resolution_m, max_zoom, recommended FROM airport_imagery WHERE site_no = ?
    ORDER BY recommended DESC, resolution_m ASC, max_zoom DESC, source ASC`).all(siteNo) as unknown as
    { source: string; resolution_m: number; max_zoom: number; recommended: number }[];
  return rows.map((r) => ({ ...r, recommended: r.recommended === 1 }));
}
