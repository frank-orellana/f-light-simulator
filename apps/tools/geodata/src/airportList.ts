// The world's airports for the game's search, from OurAirports (public domain) and, for the United States, the
// FAA's data in this copy's index (pnpm --filter geodata airports). They go into the API's files
// (pnpm places:load, apps/server), which searches them for players: the list itself is for this computer.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { AirportList } from '../../../../packages/core/src/placeSearch.ts';
import type { BasicAirportSpec } from '../../../../packages/core/src/place.ts';
import type { FaaRunwayEnd } from './db.ts';
import { everyAirport, getOurAirportFrequencies, getOurAirportRunways, loadOurAirportNavaids, loadOurAirportRunways, loadOurAirports, type AirportItem, type OurAirportRunwayEnd } from './ourairports.ts';
import { CACHE } from './paths.ts';
import { ftToM } from './place/manifest.ts';

/** Raised when what a list holds changes (specOf), so that one made before is made again. */
const FORMAT = 3;

type Navaid = NonNullable<BasicAirportSpec['navaids']>[number];
const fixed = (v: number, digits: number) => Number(v.toFixed(digits));

/** The radio aids within reach km of a place, the nearest first. */
export function navaidFinder(all: readonly Navaid[], reach = 55, most = 10): (lat: number, lon: number) => Navaid[] {
  const KM = 111.32, squares = new Map<string, Navaid[]>();
  const key = (y: number, x: number) => `${y}/${((x + 180) % 360 + 360) % 360}`;
  for (const n of all) {
    const at = key(Math.floor(n.lat), Math.floor(n.lon)), there = squares.get(at);
    if (there) there.push(n); else squares.set(at, [n]);
  }
  return (lat, lon) => {
    const east = KM * Math.max(0.1, Math.cos(lat * Math.PI / 180)), wide = Math.ceil(reach / east), near: { n: Navaid; far: number }[] = [];
    for (let y = -1; y <= 1; y++) {
      for (let x = -wide; x <= wide; x++) {
        for (const n of squares.get(key(Math.floor(lat) + y, Math.floor(lon) + x)) ?? []) {
          const far = Math.hypot((n.lat - lat) * KM, (((n.lon - lon + 540) % 360) - 180) * east);
          if (far <= reach) near.push({ n, far });
        }
      }
    }
    return near.sort((a, b) => a.far - b.far).slice(0, most).map(({ n }) => n);
  };
}

async function specOf(a: AirportItem, navaidsNear: (lat: number, lon: number) => Navaid[]): Promise<BasicAirportSpec> {
  const faa = a.faa;
  const runways = faa?.runways?.length ? faa.runways : await getOurAirportRunways(a.ident, a);
  const frequencies = await getOurAirportFrequencies(a.ident), navaids = navaidsNear(a.lat, a.lon), code = (a.code || a.ident).toUpperCase();
  return {
    code, slug: code.toLowerCase().replace(/[^a-z0-9-]+/g, '-'), name: a.name, city: a.city || faa?.city || undefined, country: a.country || undefined,
    lat: fixed(a.lat, 5), lon: fixed(a.lon, 5), elevation_m: ftToM(faa?.elevation_ft ?? a.elevation_ft) ?? 0,
    ...(faa?.mag_var != null ? { magVar_deg: faa.mag_var } : {}),
    ...(faa?.tower_type ? { towerType: faa.tower_type } : {}),
    ...(faa?.ctaf ? { ctaf: faa.ctaf } : {}),
    ...(faa?.windsock != null ? { windsock: faa.windsock === 1 } : {}),
    ...(faa?.segmented_circle != null ? { segmentedCircle: faa.segmented_circle === 1 } : {}),
    ...(faa?.beacon ? { beacon: faa.beacon } : {}),
    ...(frequencies.length ? { frequencies } : {}),
    ...(navaids.length ? { navaids } : {}),
    runways: runways.map((r) => ({
      id: r.id, length_m: ftToM(r.length_ft), width_m: ftToM(r.width_ft), surface: r.surface, ...(r.edge_lights ? { edgeLights: r.edge_lights } : {}),
      ends: r.ends.map((e: OurAirportRunwayEnd & Partial<FaaRunwayEnd>) => ({
        id: e.id, lat: e.lat == null ? null : fixed(e.lat, 5), lon: e.lon == null ? null : fixed(e.lon, 5), displacedThreshold_m: ftToM(e.displaced_threshold_ft),
        ...(e.marking ? { marking: e.marking } : {}),
        ...(e.vgsi ? { vgsi: e.vgsi } : {}),
        ...(e.glide_angle != null ? { glideAngle_deg: e.glide_angle } : {}),
        ...(e.approach_lights ? { approachLights: e.approach_lights } : {}),
        ...(e.reil === 1 ? { reil: true } : {}),
        ...(e.ils_type ? { ils: e.ils_type } : {}),
        ...(e.right_traffic === 1 ? { rightTraffic: true } : {}),
      })),
    })),
  };
}

async function make(db: DatabaseSync, version: string): Promise<AirportList> {
  const list: AirportList = { version, airports: [] };
  const navaidsNear = navaidFinder((await loadOurAirportNavaids()).map(({ ident, name, type, lat, lon, mhz, khz }) => ({
    ident, name, type, lat: fixed(lat, 4), lon: fixed(lon, 4), ...(mhz ? { mhz } : {}), ...(khz ? { khz } : {}) })));
  const slugs = new Set<string>();
  for (const a of await everyAirport(db)) {
    const airport = await specOf(a, navaidsNear);
    // Two airports may have one code: the lesser one takes its ident with it.
    if (slugs.has(airport.slug)) airport.slug = `${airport.slug}-${a.ident.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`;
    slugs.add(airport.slug);
    list.airports.push({ codes: [...new Set([airport.code, a.ident, a.iata, a.local].map((c) => (c ?? '').toUpperCase()).filter(Boolean))], airport });
    if (list.airports.length % 2000 === 0) await new Promise(setImmediate); // the server answers others meanwhile
  }
  return list;
}

/** The list's version: another one when what it is made from changed. */
export async function airportListVersion(db: DatabaseSync): Promise<string> {
  await getOurAirportFrequencies(''); // fetches what is not here yet, before its age is read
  await Promise.all([loadOurAirports(db), loadOurAirportNavaids(), loadOurAirportRunways()]);
  const age = (name: string) => { const file = join(CACHE, name); return existsSync(file) ? statSync(file).mtimeMs : 0; };
  const faa = db.prepare('SELECT count(*) AS n, max(cycle) AS cycle FROM airports').get();
  return createHash('sha256').update(JSON.stringify([FORMAT, faa, ...['airports', 'runways', 'airport-frequencies', 'navaids'].map((n) => age(`${n}.csv`))])).digest('hex').slice(0, 12);
}

let making: { from: string; text: Promise<string> } | undefined;
/** The list as text: the one kept in the cache, or a new one. */
export async function airportListText(db: DatabaseSync): Promise<string> {
  const from = await airportListVersion(db);
  if (making?.from !== from) {
    const file = join(CACHE, `airport-list-${from}.json`);
    const text = existsSync(file) ? Promise.resolve(readFileSync(file, 'utf8')) : make(db, from).then((list) => {
      const made = JSON.stringify(list);
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(file, made);
      console.log(`Airports to search: ${list.airports.length}, ${(made.length / 1e6).toFixed(1)} MB`);
      return made;
    });
    making = { from, text };
    text.catch(() => { making = undefined; });
  }
  return making.text;
}
