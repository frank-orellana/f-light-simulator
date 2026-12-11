// Fills the index with every FAA landing facility from the current NASR cycle (every 28
// days): airports, runways and runway ends. Downloads are cached in data/downloads.
//   pnpm airports
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { openIndex } from './db.ts';
import { DATA } from './paths.ts';
import { SOURCES } from './sources.ts';

const PAGE = 'https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The latest cycle already in effect, from the FAA's subscription page: 'YYYY-MM-DD'. */
async function currentCycle() {
  const html = await (await fetch(PAGE)).text();
  const today = new Date().toISOString().slice(0, 10);
  const cycles = [...new Set([...html.matchAll(/NASR_Subscription\/(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]))];
  const current = cycles.filter((c) => c <= today).sort().at(-1);
  if (!current) throw new Error('No NASR cycle found on the FAA page');
  return current;
}

/** Fields of a CSV line; quotes around fields, doubled quotes inside. */
function fields(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let value = '';
      i++;
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') { value += '"'; i += 2; }
        else if (line[i] === '"') { i++; break; }
        else value += line[i++];
      }
      out.push(value);
      i++; // the comma
    } else {
      const end = line.indexOf(',', i);
      out.push(line.slice(i, end === -1 ? line.length : end));
      i = end === -1 ? line.length + 1 : end + 1;
    }
  }
  return out;
}

/** Rows of a CSV file as objects keyed by its header. */
function rows(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  const header = fields(lines[0]);
  return lines.slice(1).map((l) => {
    const f = fields(l);
    return Object.fromEntries(header.map((h, i) => [h, f[i] ?? '']));
  });
}

const num = (s: string) => (s === '' ? null : Number(s));
/** A facility's key: its site number is shared, rarely, by an airport and a heliport. */
const site = (r: Record<string, string>) => `${r.SITE_NO}${r.SITE_TYPE_CODE}`;

const cycle = await currentCycle();
const [y, m, d] = cycle.split('-');
const name = `${d}_${MONTHS[Number(m) - 1]}_${y}_APT_CSV.zip`;
const downloads = join(DATA, 'downloads');
mkdirSync(downloads, { recursive: true });
const zip = join(downloads, name);
if (!existsSync(zip)) {
  console.log(`Downloading ${name}`);
  const response = await fetch(`https://nfdc.faa.gov/webContent/28DaySub/extra/${name}`);
  if (!response.ok) throw new Error(`${response.status} for ${name}`);
  writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
}
const files = unzipSync(readFileSync(zip), { filter: (f) => f.name.endsWith('.csv') });
const csv = (file: string) => rows(strFromU8(files[file]));

const db = openIndex();
db.exec('BEGIN');
const addSource = db.prepare(`INSERT OR REPLACE INTO sources
  (id, name, kind, coverage, licence, credit, endpoint, resolution_m, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
for (const s of SOURCES) {
  addSource.run(s.id, s.name, s.kind, s.coverage, s.licence, s.credit ?? null, s.endpoint ?? null, s.resolution_m ?? null, s.notes ?? null);
}
db.exec('DELETE FROM airports; DELETE FROM airports_area; DELETE FROM runways; DELETE FROM runway_ends;');
const TYPES: Record<string, string> = {
  A: 'AIRPORT', B: 'BALLOONPORT', C: 'SEAPLANE BASE', G: 'GLIDERPORT', H: 'HELIPORT', U: 'ULTRALIGHT',
};
const addAirport = db.prepare(`INSERT INTO airports (site_no, id, icao, name, type, use, city, state, country,
  lat, lon, elevation_ft, pattern_altitude_ft, status, cycle) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const addArea = db.prepare('INSERT INTO airports_area (rowid, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)');
let count = 0;
for (const r of csv('APT_BASE.csv')) {
  const lat = Number(r.LAT_DECIMAL), lon = Number(r.LONG_DECIMAL);
  const { lastInsertRowid } = addAirport.run(site(r), r.ARPT_ID, r.ICAO_ID || null, r.ARPT_NAME,
    TYPES[r.SITE_TYPE_CODE] ?? r.SITE_TYPE_CODE, r.FACILITY_USE_CODE, r.CITY, r.STATE_CODE, r.COUNTRY_CODE,
    lat, lon, num(r.ELEV), num(r.TPA), r.ARPT_STATUS, cycle);
  addArea.run(lastInsertRowid, lon, lon, lat, lat);
  count++;
}
const addRunway = db.prepare('INSERT OR REPLACE INTO runways (site_no, id, length_ft, width_ft, surface) VALUES (?, ?, ?, ?, ?)');
for (const r of csv('APT_RWY.csv')) addRunway.run(site(r), r.RWY_ID, num(r.RWY_LEN), num(r.RWY_WIDTH), r.SURFACE_TYPE_CODE);
const addEnd = db.prepare(`INSERT OR REPLACE INTO runway_ends (site_no, runway, id, true_heading, lat, lon, elevation_ft,
  displaced_threshold_ft, right_traffic) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
for (const r of csv('APT_RWY_END.csv')) {
  addEnd.run(site(r), r.RWY_ID, r.RWY_END_ID, num(r.TRUE_ALIGNMENT), num(r.LAT_DECIMAL), num(r.LONG_DECIMAL),
    num(r.RWY_END_ELEV), num(r.DISPLACED_THR_LEN), r.RIGHT_HAND_TRAFFIC_PAT_FLAG === 'Y' ? 1 : 0);
}
db.exec('COMMIT');
const runways = db.prepare('SELECT count(*) AS n FROM runways').get() as { n: number };
console.log(`NASR ${cycle}: ${count} facilities, ${runways.n} runways`);
