// Fills the index with every FAA landing facility from the current NASR cycle (every 28
// days): airports, runways and runway ends. Downloads are cached in data/cache.
//   pnpm airports
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { parseCsv } from './csv.ts';
import { ensureSourcesSeeded, openIndex } from './db.ts';
import { DEFAULT_SOURCES } from './defaultSources.ts';
import { CACHE, UA } from './paths.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const PAGE = 'https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The latest cycle already in effect, from the FAA's subscription page: 'YYYY-MM-DD'. */
async function currentCycle(): Promise<string> {
  const html = await (await fetch(PAGE, { headers: { 'User-Agent': UA } })).text();
  const today = new Date().toISOString().slice(0, 10);
  const cycles = [...new Set([...html.matchAll(/NASR_Subscription\/(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]))];
  const current = cycles.filter((c) => c <= today).sort().at(-1);
  if (!current) throw new Error('No NASR cycle found on the FAA page');
  return current;
}

const num = (s: string) => (s === '' || s == null ? null : Number.isFinite(Number(s)) ? Number(s) : null);
const text = (s: string | undefined) => {
  const v = (s ?? '').trim();
  return v ? v : null;
};
const flagYN = (s: string | undefined): number | null => {
  const v = (s ?? '').trim().toUpperCase();
  if (!v) return null;
  if (v.startsWith('Y')) return 1;
  if (v === 'N' || v === 'NONE') return 0;
  return null;
};
const magVarSigned = (deg: string | undefined, hemis: string | undefined): number | null => {
  const n = num(deg ?? '');
  if (n === null) return null;
  const h = (hemis ?? '').trim().toUpperCase();
  if (h === 'W') return -Math.abs(n);
  if (h === 'E') return Math.abs(n);
  return n;
};
/** A facility's key: its site number is shared, rarely, by an airport and a heliport. */
const site = (r: Record<string, string>) => `${r.SITE_NO}${r.SITE_TYPE_CODE}`;

mkdirSync(CACHE, { recursive: true });
let cycle = '';
let zip = '';
const cachedZips = readdirSync(CACHE)
  .filter((f) => f.endsWith('_APT_CSV.zip'))
  .sort((a, b) => statSync(join(CACHE, b)).mtimeMs - statSync(join(CACHE, a)).mtimeMs);

if (process.argv.includes('--cached') && cachedZips.length) {
  zip = join(CACHE, cachedZips[0]);
  cycle = cachedZips[0].replace('_APT_CSV.zip', '');
} else {
  try {
    cycle = await currentCycle();
    const [y, m, d] = cycle.split('-');
    const name = `${d}_${MONTHS[Number(m) - 1]}_${y}_APT_CSV.zip`;
    cycle = name.replace('_APT_CSV.zip', ''); // the same name as from the cache, so builds don't differ by it
    zip = join(CACHE, name);
    if (!existsSync(zip)) {
      console.log(`Downloading ${name}`);
      const response = await fetch(`https://nfdc.faa.gov/webContent/28DaySub/extra/${name}`, {
        headers: { 'User-Agent': UA },
      });
      if (!response.ok) throw new Error(`${response.status} for ${name}`);
      writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
    }
  } catch (err) {
    if (cachedZips.length) {
      zip = join(CACHE, cachedZips[0]);
      cycle = cachedZips[0].replace('_APT_CSV.zip', '');
      console.log(`Using cached NASR archive ${cachedZips[0]}`);
    } else {
      throw err;
    }
  }
}

const files = unzipSync(readFileSync(zip), { filter: (f) => f.name.endsWith('.csv') });
const csv = (file: string) => parseCsv(strFromU8(files[file]));

const db = openIndex();
ensureSourcesSeeded(db, DEFAULT_SOURCES);

db.exec('BEGIN');
db.exec('DELETE FROM airports; DELETE FROM airports_area; DELETE FROM runways; DELETE FROM runway_ends;');
const TYPES: Record<string, string> = {
  A: 'AIRPORT',
  B: 'BALLOONPORT',
  C: 'SEAPLANE BASE',
  G: 'GLIDERPORT',
  H: 'HELIPORT',
  U: 'ULTRALIGHT',
};
const addAirport = db.prepare(`INSERT INTO airports (site_no, id, icao, name, type, use, city, state, country,
  lat, lon, elevation_ft, pattern_altitude_ft, status, cycle, mag_var, tower_type, ctaf, windsock,
  segmented_circle, beacon) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const addArea = db.prepare('INSERT INTO airports_area (rowid, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)');
let count = 0;
for (const r of csv('APT_BASE.csv')) {
  const lat = Number(r.LAT_DECIMAL);
  const lon = Number(r.LONG_DECIMAL);
  const { lastInsertRowid } = addAirport.run(
    site(r),
    r.ARPT_ID,
    r.ICAO_ID || null,
    r.ARPT_NAME,
    TYPES[r.SITE_TYPE_CODE] ?? r.SITE_TYPE_CODE,
    r.FACILITY_USE_CODE,
    r.CITY,
    r.STATE_CODE,
    r.COUNTRY_CODE,
    lat,
    lon,
    num(r.ELEV),
    num(r.TPA),
    r.ARPT_STATUS,
    cycle,
    magVarSigned(r.MAG_VARN, r.MAG_HEMIS),
    text(r.TWR_TYPE_CODE),
    text(r.CTA),
    flagYN(r.WIND_INDCR_FLAG),
    flagYN(r.SEG_CIRCLE_MKR_FLAG),
    text(r.BCN_LENS_COLOR),
  );
  addArea.run(lastInsertRowid, lon, lon, lat, lat);
  count++;
}
const addRunway = db.prepare(`INSERT OR REPLACE INTO runways (site_no, id, length_ft, width_ft, surface, edge_lights)
  VALUES (?, ?, ?, ?, ?, ?)`);
for (const r of csv('APT_RWY.csv')) {
  addRunway.run(site(r), r.RWY_ID, num(r.RWY_LEN), num(r.RWY_WIDTH), text(r.SURFACE_TYPE_CODE), text(r.RWY_LGT_CODE));
}
const addEnd = db.prepare(`INSERT OR REPLACE INTO runway_ends (site_no, runway, id, true_heading, lat, lon, elevation_ft,
  displaced_threshold_ft, right_traffic, marking, vgsi, glide_angle, approach_lights, reil,
  centerline_lights, tdz_lights, ils_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
for (const r of csv('APT_RWY_END.csv')) {
  addEnd.run(
    site(r),
    r.RWY_ID,
    r.RWY_END_ID,
    num(r.TRUE_ALIGNMENT),
    num(r.LAT_DECIMAL),
    num(r.LONG_DECIMAL),
    num(r.RWY_END_ELEV),
    num(r.DISPLACED_THR_LEN),
    r.RIGHT_HAND_TRAFFIC_PAT_FLAG === 'Y' ? 1 : 0,
    text(r.RWY_MARKING_TYPE_CODE),
    text(r.VGSI_CODE),
    num(r.VISUAL_GLIDE_PATH_ANGLE),
    text(r.APCH_LGT_SYSTEM_CODE),
    flagYN(r.RWY_END_LGTS_FLAG),
    flagYN(r.CNTRLN_LGTS_AVBL_FLAG),
    flagYN(r.TDZ_LGT_AVBL_FLAG),
    text(r.ILS_TYPE),
  );
}
db.exec('COMMIT');

const runways = db.prepare('SELECT count(*) AS n FROM runways').get() as { n: number };
console.log(`NASR ${cycle}: ${count} facilities, ${runways.n} runways`);
