// What a place says about its sources: the rows in place.json, whether they allow shipping it, the
// credits that go with its files (ATTRIBUTION.txt), and the list of those files.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { openIndex } from '../db.ts';
import { TERRAIN_SOURCE } from './elevation.ts';
import { FEATURE_FILES, STREETS_SOURCE_ID } from './features.ts';
import type { PlaceFile, PlaceSource } from './manifest.ts';
import { placeOsmLicence } from './osmLicence.ts';
import { terrainTilesAttribution, terrainTilesCredit } from './terrainCredit.ts';

interface SourceRow {
  automated_download: string | null;
  id: string; name: string; licence: string; credit: string | null; commercial_redistribution: string | null;
  attribution_required: string | null; terms_url: string | null; verification: string | null;
  endpoint: string | null; sample_url: string | null;
}
type Db = ReturnType<typeof openIndex>;
export const sourceRow = (db: Db, id: string) => db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as unknown as SourceRow | undefined;

/** A source as place.json lists it, and why it keeps the place from shipping, if it does. */
export function placeSource(db: Db, id: string, isUs: boolean, vintage: string | null): { source: PlaceSource; reasons: string[] } {
  const row = sourceRow(db, id);
  if (!row) {
    return {
      source: { id, licence: 'unknown', credit: null, commercialRedistribution: null, attributionRequired: null, termsUrl: null, vintage: null },
      reasons: [`${id}: not in the sources table`],
    };
  }
  return {
    source: {
      id,
      licence: row.licence,
      credit: id === TERRAIN_SOURCE ? terrainTilesCredit(isUs) : row.credit,
      commercialRedistribution: row.commercial_redistribution,
      attributionRequired: row.attribution_required,
      termsUrl: row.terms_url,
      vintage,
    },
    reasons: [
      ...(row.commercial_redistribution !== 'yes' ? [`${id}: commercial_redistribution is ${row.commercial_redistribution ?? 'unset'}`] : []),
      ...(!row.verification?.startsWith('verified') ? [`${id}: verification is ${row.verification ?? 'unset'}`] : []),
    ],
  };
}

/** ATTRIBUTION.txt: the credits that must ship with the files. */
export const attribution = (db: Db, sources: readonly PlaceSource[]) => sources.map((s) => {
  const row = sourceRow(db, s.id);
  return `${s.credit ?? row?.name ?? s.id}\n  Source: ${s.id}${s.vintage ? ` (${s.vintage})` : ''}\n  Licence: ${s.licence}`
    + `\n  Commercial redistribution: ${s.commercialRedistribution ?? 'unknown'}${s.termsUrl ? `\n  Terms: ${s.termsUrl}` : ''}`
    + (s.id === TERRAIN_SOURCE ? terrainTilesAttribution() : '')
    + (s.id === STREETS_SOURCE_ID ? placeOsmLicence([FEATURE_FILES.streets, FEATURE_FILES.trees]) : '');
}).join('\n\n') + '\n';

/** Every file of a place but place.json. */
export function listFiles(dir: string): PlaceFile[] {
  const out: PlaceFile[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name !== 'place.json') {
        const data = readFileSync(p);
        out.push({ path: relative(dir, p).replace(/\\/g, '/'), bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}
