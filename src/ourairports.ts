// Worldwide airport search via OurAirports (cached in data/cache/airports.csv),
// enriched with authoritative FAA NASR runway data from data/index.sqlite when available
// (and falling back to SQLite FAA airports if offline).
import { existsSync, promises as fsp } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parseCsv } from './csv.ts';
import { lookupFaaAirport } from './db.ts';
import type { FaaAirportDetail } from './db.ts';
import { CACHE, UA } from './paths.ts';

export interface AirportItem {
  ident: string;
  code: string;
  iata: string;
  local: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  country: string;
  region: string;
  city: string;
  elevation_ft: number | null;
  faa?: FaaAirportDetail | null;
}

const TYPE_RANK: Record<string, number> = {
  large_airport: 0,
  medium_airport: 1,
  small_airport: 2,
  seaplane_base: 3,
  heliport: 4,
  balloonport: 5,
};

let AIRPORTS: AirportItem[] | null = null;

function mapFaaType(t: string): string {
  switch (t) {
    case 'AIRPORT':
      return 'small_airport';
    case 'SEAPLANE BASE':
      return 'seaplane_base';
    case 'HELIPORT':
      return 'heliport';
    case 'BALLOONPORT':
      return 'balloonport';
    default:
      return t.toLowerCase().replace(/\s+/g, '_');
  }
}

export async function loadOurAirports(db?: DatabaseSync | null): Promise<AirportItem[]> {
  if (AIRPORTS) return AIRPORTS;
  await fsp.mkdir(CACHE, { recursive: true });
  const file = join(CACHE, 'airports.csv');
  if (!existsSync(file)) {
    try {
      const r = await fetch('https://davidmegginson.github.io/ourairports-data/airports.csv', {
        headers: { 'User-Agent': UA },
      });
      if (!r.ok) throw new Error('airports.csv download failed: HTTP ' + r.status);
      await fsp.writeFile(file, Buffer.from(await r.arrayBuffer()));
    } catch (err) {
      // Offline fallback: serve FAA NASR airports already indexed in data/index.sqlite
      if (db) {
        const rows = db
          .prepare('SELECT id, icao, name, type, city, state, country, lat, lon, elevation_ft FROM airports WHERE status = ?')
          .all('O') as {
          id: string;
          icao: string | null;
          name: string;
          type: string;
          city: string | null;
          state: string | null;
          country: string | null;
          lat: number;
          lon: number;
          elevation_ft: number | null;
        }[];
        if (rows.length) {
          return rows.map((r) => ({
            ident: r.icao || r.id,
            code: r.icao || r.id,
            iata: '',
            local: r.id,
            name: r.name,
            type: mapFaaType(r.type),
            lat: r.lat,
            lon: r.lon,
            country: r.country || 'US',
            region: r.state ? `US-${r.state}` : 'US',
            city: r.city || '',
            elevation_ft: r.elevation_ft ?? null,
          }));
        }
      }
      throw err;
    }
  }
  AIRPORTS = parseCsv(await fsp.readFile(file, 'utf8'))
    .filter((r) => r.type !== 'closed' && r.latitude_deg)
    .map((r) => ({
      ident: r.ident,
      code: r.gps_code || r.ident,
      iata: r.iata_code,
      local: r.local_code,
      name: r.name,
      type: r.type,
      lat: +r.latitude_deg,
      lon: +r.longitude_deg,
      country: r.iso_country,
      region: r.iso_region,
      city: r.municipality,
      elevation_ft: r.elevation_ft !== '' && r.elevation_ft != null && Number.isFinite(+r.elevation_ft) ? +r.elevation_ft : null,
    }));
  return AIRPORTS;
}

function enrich(a: AirportItem, db: DatabaseSync | null): AirportItem {
  if (!db) return a;
  const faa = lookupFaaAirport(db, [a.code, a.ident, a.local, a.iata]);
  return faa ? { ...a, faa } : a;
}

export async function searchAirports(qIn: string, db: DatabaseSync | null): Promise<AirportItem[]> {
  const A = await loadOurAirports(db);
  const q = qIn.trim().toLowerCase();
  if (!q) return [];
  const scored: [number, number, AirportItem][] = [];
  for (const a of A) {
    const id = a.ident.toLowerCase();
    const code = (a.code || '').toLowerCase();
    const iata = (a.iata || '').toLowerCase();
    const loc = (a.local || '').toLowerCase();
    const name = a.name.toLowerCase();
    const city = (a.city || '').toLowerCase();
    let sc = -1;
    if (id === q || code === q) sc = 0;
    else if (iata === q || loc === q) sc = 1;
    else if (id.startsWith(q) || code.startsWith(q)) sc = 2;
    else if (name.startsWith(q)) sc = 3;
    else if (name.includes(q)) sc = 4;
    else if (city.includes(q)) sc = 5;
    if (sc >= 0) scored.push([sc, TYPE_RANK[a.type] ?? 6, a]);
  }
  return scored
    .sort((p, q2) => p[0] - q2[0] || p[1] - q2[1])
    .slice(0, 25)
    .map((x) => enrich(x[2], db));
}

export async function findAirportByCode(codeIn: string, db: DatabaseSync | null): Promise<AirportItem | null> {
  const c = codeIn.trim().toUpperCase();
  if (!c) return null;
  const A = await loadOurAirports(db);
  const hit =
    A.find((a) => a.code.toUpperCase() === c || a.ident.toUpperCase() === c) ??
    A.find((a) => a.local.toUpperCase() === c || a.iata.toUpperCase() === c);
  return hit ? enrich(hit, db) : null;
}

export async function airportsInBounds(
  s: number,
  w: number,
  n: number,
  e: number,
  all: boolean,
  db: DatabaseSync | null,
): Promise<AirportItem[]> {
  const A = await loadOurAirports(db);
  return A.filter(
    (a) =>
      a.lat >= s &&
      a.lat <= n &&
      a.lon >= w &&
      a.lon <= e &&
      (all || (a.type !== 'heliport' && a.type !== 'balloonport')),
  )
    .slice(0, 250)
    .map((a) => enrich(a, db));
}
