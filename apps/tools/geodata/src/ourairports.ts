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
  // The FAA's codes are its own: another country's airport may have the same one.
  return faa && Math.hypot(faa.lat! - a.lat, faa.lon! - a.lon) < 0.2 ? { ...a, faa } : a;
}

/** Every open airport, the most important first. */
export async function everyAirport(db: DatabaseSync): Promise<AirportItem[]> {
  const rank = (a: AirportItem) => TYPE_RANK[a.type] ?? 6;
  return (await loadOurAirports(db)).map((a) => enrich(a, db)).sort((a, b) => rank(a) - rank(b));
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

export interface OurAirportRunwayEnd {
  id: string;
  true_heading: number | null;
  lat: number | null;
  lon: number | null;
  elevation_ft: number | null;
  displaced_threshold_ft: number | null;
  right_traffic: number | null;
}

export interface OurAirportRunway {
  id: string;
  length_ft: number | null;
  width_ft: number | null;
  surface: string | null;
  edge_lights?: string | null;
  ends: OurAirportRunwayEnd[];
}

export interface OurAirportFrequency {
  type: string;
  description?: string;
  mhz: number;
}

export interface OurAirportNavaid {
  ident: string;
  name: string;
  type: string;
  mhz?: number;
  khz?: number;
  lat: number;
  lon: number;
}

let RUNWAYS_BY_IDENT: Map<string, OurAirportRunway[]> | null = null;

const numOrNull = (v: string | undefined): number | null => {
  if (v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Parses runway heading (deg) from a runway designator like '06', '24L', '33R' when true heading is missing. */
function headingFromIdent(ident: string): number | null {
  const m = /^(\d{1,2})/.exec(ident.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 36 ? (n % 36) * 10 : null;
}

/** Downloads (once) and caches OurAirports runways.csv in data/cache/runways.csv. */
export async function loadOurAirportRunways(): Promise<Map<string, OurAirportRunway[]>> {
  if (RUNWAYS_BY_IDENT) return RUNWAYS_BY_IDENT;
  await fsp.mkdir(CACHE, { recursive: true });
  const file = join(CACHE, 'runways.csv');
  if (!existsSync(file)) {
    const r = await fetch('https://davidmegginson.github.io/ourairports-data/runways.csv', {
      headers: { 'User-Agent': UA },
    });
    if (!r.ok) throw new Error('runways.csv download failed: HTTP ' + r.status);
    await fsp.writeFile(file, Buffer.from(await r.arrayBuffer()));
  }
  const map = new Map<string, OurAirportRunway[]>();
  for (const r of parseCsv(await fsp.readFile(file, 'utf8'))) {
    if (r.closed === '1') continue;
    const ident = (r.airport_ident || '').trim().toUpperCase();
    const leId = (r.le_ident || '').trim();
    const heId = (r.he_ident || '').trim();
    if (!ident || !leId) continue;
    const id = heId ? `${leId}/${heId}` : leId;
    const leHdg = numOrNull(r.le_heading_degT) ?? headingFromIdent(leId);
    const heHdg = numOrNull(r.he_heading_degT) ?? (leHdg != null ? (leHdg + 180) % 360 : headingFromIdent(heId));
    const ends: OurAirportRunwayEnd[] = [
      {
        id: leId,
        true_heading: leHdg,
        lat: numOrNull(r.le_latitude_deg),
        lon: numOrNull(r.le_longitude_deg),
        elevation_ft: numOrNull(r.le_elevation_ft),
        displaced_threshold_ft: numOrNull(r.le_displaced_threshold_ft),
        right_traffic: null,
      },
    ];
    if (heId) {
      ends.push({
        id: heId,
        true_heading: heHdg,
        lat: numOrNull(r.he_latitude_deg),
        lon: numOrNull(r.he_longitude_deg),
        elevation_ft: numOrNull(r.he_elevation_ft),
        displaced_threshold_ft: numOrNull(r.he_displaced_threshold_ft),
        right_traffic: null,
      });
    }
    const list = map.get(ident) ?? [];
    list.push({
      id,
      length_ft: numOrNull(r.length_ft),
      width_ft: numOrNull(r.width_ft),
      surface: (r.surface || '').trim() || null,
      edge_lights: r.lighted === '1' ? 'MED' : null,
      ends,
    });
    map.set(ident, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => (b.length_ft ?? 0) - (a.length_ft ?? 0));
  }
  RUNWAYS_BY_IDENT = map;
  return map;
}

/**
 * Returns OurAirports runways for an airport ident, synthesizing endpoint coordinates from the
 * airport's centre + heading + length when runways.csv omits lat/lon.
 */
export async function getOurAirportRunways(
  ident: string,
  centre?: { lat: number; lon: number; elevation_ft?: number | null },
): Promise<OurAirportRunway[]> {
  try {
    const map = await loadOurAirportRunways();
    const raw = map.get(ident.trim().toUpperCase()) ?? [];
    if (!centre) return raw;
    const mPerDegLat = 111320;
    const mPerDegLon = Math.max(1000, 111320 * Math.cos((centre.lat * Math.PI) / 180));
    return raw.map((rwy) => {
      const ends = rwy.ends.map((e) => ({ ...e }));
      if (ends.length >= 2 && (ends[0].lat == null || ends[0].lon == null || ends[1].lat == null || ends[1].lon == null)) {
        const lenM = (rwy.length_ft ?? 3000) * 0.3048;
        const hdg = ends[0].true_heading ?? headingFromIdent(ends[0].id);
        if (hdg != null) {
          const rad = (hdg * Math.PI) / 180;
          const dx = Math.sin(rad) * (lenM / 2);
          const dz = Math.cos(rad) * (lenM / 2);
          ends[0].lat = centre.lat - dz / mPerDegLat;
          ends[0].lon = centre.lon - dx / mPerDegLon;
          ends[1].lat = centre.lat + dz / mPerDegLat;
          ends[1].lon = centre.lon + dx / mPerDegLon;
          ends[0].elevation_ft ??= centre.elevation_ft ?? null;
          ends[1].elevation_ft ??= centre.elevation_ft ?? null;
        }
      }
      return { ...rwy, ends };
    });
  } catch {
    return [];
  }
}

let FREQS_BY_IDENT: Map<string, OurAirportFrequency[]> | null = null;
let NAVAIDS: OurAirportNavaid[] | null = null;

/** Downloads (once) and caches OurAirports airport-frequencies.csv (Public Domain). */
export async function loadOurAirportFrequencies(offline = false): Promise<Map<string, OurAirportFrequency[]>> {
  if (FREQS_BY_IDENT) return FREQS_BY_IDENT;
  await fsp.mkdir(CACHE, { recursive: true });
  const file = join(CACHE, 'airport-frequencies.csv');
  if (!existsSync(file)) {
    if (offline) throw new Error('offline, and not cached: airport-frequencies.csv');
    const r = await fetch('https://davidmegginson.github.io/ourairports-data/airport-frequencies.csv', {
      headers: { 'User-Agent': UA },
    });
    if (!r.ok) throw new Error('airport-frequencies.csv download failed: HTTP ' + r.status);
    await fsp.writeFile(file, Buffer.from(await r.arrayBuffer()));
  }
  const map = new Map<string, OurAirportFrequency[]>();
  for (const r of parseCsv(await fsp.readFile(file, 'utf8'))) {
    const ident = (r.airport_ident || '').trim().toUpperCase();
    const mhz = numOrNull(r.frequency_mhz);
    const type = (r.type || '').trim().toUpperCase();
    if (!ident || mhz == null || !type) continue;
    const list = map.get(ident) ?? [];
    const desc = (r.description || '').trim();
    list.push({ type, ...(desc ? { description: desc } : {}), mhz });
    map.set(ident, list);
  }
  FREQS_BY_IDENT = map;
  return map;
}

export async function getOurAirportFrequencies(ident: string, offline = false): Promise<OurAirportFrequency[]> {
  try {
    const map = await loadOurAirportFrequencies(offline);
    return map.get(ident.trim().toUpperCase()) ?? [];
  } catch (e) {
    console.warn(`no frequencies: ${e instanceof Error ? e.message : String(e)}`);
    return [];
  }
}

/** Downloads (once) and caches OurAirports navaids.csv (Public Domain). */
export async function loadOurAirportNavaids(offline = false): Promise<OurAirportNavaid[]> {
  if (NAVAIDS) return NAVAIDS;
  await fsp.mkdir(CACHE, { recursive: true });
  const file = join(CACHE, 'navaids.csv');
  if (!existsSync(file)) {
    if (offline) throw new Error('offline, and not cached: navaids.csv');
    const r = await fetch('https://davidmegginson.github.io/ourairports-data/navaids.csv', {
      headers: { 'User-Agent': UA },
    });
    if (!r.ok) throw new Error('navaids.csv download failed: HTTP ' + r.status);
    await fsp.writeFile(file, Buffer.from(await r.arrayBuffer()));
  }
  const list: OurAirportNavaid[] = [];
  for (const r of parseCsv(await fsp.readFile(file, 'utf8'))) {
    const ident = (r.ident || '').trim().toUpperCase();
    const name = (r.name || '').trim();
    const type = (r.type || '').trim().toUpperCase();
    const lat = numOrNull(r.latitude_deg);
    const lon = numOrNull(r.longitude_deg);
    const khz = numOrNull(r.frequency_khz);
    if (!ident || !type || lat == null || lon == null) continue;
    const isVhf = khz != null && khz >= 100000;
    list.push({
      ident,
      name: name || ident,
      type,
      ...(isVhf ? { mhz: Math.round((khz / 1000) * 1000) / 1000 } : khz != null ? { khz } : {}),
      lat,
      lon,
    });
  }
  NAVAIDS = list;
  return list;
}

/** Returns nearby radio navaids (VOR, VORTAC, NDB, DME) within radiusKm of (lat, lon). */
export async function getNearbyNavaids(lat: number, lon: number, radiusKm = 55, limit = 12, offline = false): Promise<OurAirportNavaid[]> {
  try {
    const all = await loadOurAirportNavaids(offline);
    const dLat = radiusKm / 111.32;
    const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
    const dLon = radiusKm / (111.32 * cosLat);
    const hits: { dist: number; n: OurAirportNavaid }[] = [];
    for (const n of all) {
      if (Math.abs(n.lat - lat) > dLat || Math.abs(n.lon - lon) > dLon) continue;
      const dist = Math.hypot((n.lat - lat) * 111.32, (n.lon - lon) * 111.32 * cosLat);
      if (dist <= radiusKm) hits.push({ dist, n });
    }
    return hits.sort((a, b) => a.dist - b.dist).slice(0, limit).map((h) => h.n);
  } catch (e) {
    console.warn(`no navaids: ${e instanceof Error ? e.message : String(e)}`);
    return [];
  }
}
