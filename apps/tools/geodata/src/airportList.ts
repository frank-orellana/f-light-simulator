// The world's airports for the game's search (core airportList.ts), from OurAirports (public domain) and, for the
// United States, the FAA's data in this copy's index (pnpm --filter geodata airports). The game asks the places server it
// uses for the list, once, with the first search: Geodata serves its own, and a release puts it in the store.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { packAirport, packNavaid, type AirportList } from '../../../../packages/core/src/airportList.ts';
import type { BasicAirportSpec } from '../../../../packages/core/src/place.ts';
import type { FaaRunwayEnd } from './db.ts';
import { everyAirport, getOurAirportFrequencies, getOurAirportRunways, loadOurAirportNavaids, loadOurAirportRunways, loadOurAirports, type AirportItem, type OurAirportRunwayEnd } from './ourairports.ts';
import { CACHE } from './paths.ts';
import { ftToM } from './place/manifest.ts';

/** Raised when what a list holds changes (packAirport), so that one made before is made again. */
const FORMAT = 1;

async function specOf(a: AirportItem): Promise<BasicAirportSpec> {
  const faa = a.faa;
  const runways = faa?.runways?.length ? faa.runways : await getOurAirportRunways(a.ident, a);
  const frequencies = await getOurAirportFrequencies(a.ident);
  return {
    code: (a.code || a.ident).toUpperCase(), slug: '', name: a.name, city: a.city || faa?.city || undefined, country: a.country || undefined,
    lat: a.lat, lon: a.lon, elevation_m: ftToM(faa?.elevation_ft ?? a.elevation_ft) ?? 0,
    ...(faa?.mag_var != null ? { magVar_deg: faa.mag_var } : {}),
    ...(faa?.tower_type ? { towerType: faa.tower_type } : {}),
    ...(faa?.ctaf ? { ctaf: faa.ctaf } : {}),
    ...(faa?.windsock != null ? { windsock: faa.windsock === 1 } : {}),
    ...(faa?.segmented_circle != null ? { segmentedCircle: faa.segmented_circle === 1 } : {}),
    ...(faa?.beacon ? { beacon: faa.beacon } : {}),
    ...(frequencies.length ? { frequencies } : {}),
    runways: runways.map((r) => ({
      id: r.id, length_m: ftToM(r.length_ft), width_m: ftToM(r.width_ft), surface: r.surface, ...(r.edge_lights ? { edgeLights: r.edge_lights } : {}),
      ends: r.ends.map((e: OurAirportRunwayEnd & Partial<FaaRunwayEnd>) => ({
        id: e.id, lat: e.lat, lon: e.lon, displacedThreshold_m: ftToM(e.displaced_threshold_ft),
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

async function make(db: DatabaseSync): Promise<AirportList> {
  const list: AirportList = { airports: [], navaids: (await loadOurAirportNavaids()).map(packNavaid) };
  for (const a of await everyAirport(db)) {
    list.airports.push(packAirport(await specOf(a), [a.ident, a.iata, a.local]));
    if (list.airports.length % 2000 === 0) await new Promise(setImmediate); // the server answers others meanwhile
  }
  return list;
}

/** Whether this copy's index has the FAA's airports: without them the American ones know less. */
export const hasFaa = (db: DatabaseSync) => (db.prepare('SELECT count(*) AS n FROM airports').get() as { n: number }).n > 10_000;

let making: { from: string; text: Promise<string> } | undefined;
/** The list as text: the one kept in the cache, or a new one when what it is made from changed. */
export async function airportListText(db: DatabaseSync): Promise<string> {
  await getOurAirportFrequencies(''); // fetches what is not here yet, before its age is read
  await Promise.all([loadOurAirports(db), loadOurAirportNavaids(), loadOurAirportRunways()]);
  const age = (name: string) => { const file = join(CACHE, name); return existsSync(file) ? statSync(file).mtimeMs : 0; };
  const faa = db.prepare('SELECT count(*) AS n, max(cycle) AS cycle FROM airports').get();
  const from = createHash('sha256').update(JSON.stringify([FORMAT, faa, ...['airports', 'runways', 'airport-frequencies', 'navaids'].map((n) => age(`${n}.csv`))])).digest('hex').slice(0, 12);
  if (making?.from !== from) {
    const file = join(CACHE, `airport-list-${from}.json`);
    const text = existsSync(file) ? Promise.resolve(readFileSync(file, 'utf8')) : make(db).then((list) => {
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
