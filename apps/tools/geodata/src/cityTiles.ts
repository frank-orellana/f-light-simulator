// Prepares the city tiles (core cityModels.ts) round a place, several at once. The game's server makes each when
// it is first asked for, one after another; of a city out of a laser scan one takes a minute or two, and a flight asks for dozens.
//   pnpm city-tiles KSFO        what is within 8 km and not there yet
//   pnpm city-tiles KSFO 20     within 20 km
//   pnpm city-tiles 37.79,-122.4 3   round a point, such as a downtown
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openIndex } from './db.ts';
import { findAirportByCode } from './ourairports.ts';
import { PLACES_DIR } from './paths.ts';
import { getOrBakeWorldTile, keptWorldTile } from './place/onDemandTiles.ts';
import { placeLocation } from './place/settings.ts';
import { cityOf, tileName, WORLD_BUILDING_ZOOM, worldBuildingTilesAround, type TileKey } from './place/simCore.ts';

/** Processes at once: each needs a core and up to 1 GB of memory. */
const LANES = 3;
const [where, km = '8'] = process.argv.slice(2), db = openIndex();
if (!where) throw new Error('usage: city-tiles <ICAO | place | lat,lon> [radius km]');

if (process.send) {
  // One of the lanes: a tile at a time, as it is told.
  const make = async (tile: TileKey) => {
    const from = Date.now(), bytes = await getOrBakeWorldTile(db, 'city', tile, PLACES_DIR);
    if (bytes) console.log(`  ${tileName(tile)}: ${Math.round((Date.now() - from) / 1000)} s`);
    process.send!(!!bytes);
  };
  process.on('message', (tile: TileKey) => { make(tile).catch((err: unknown) => { console.error(err); process.send!(false); }); });
} else {
  const point = /^(-?[\d.]+),(-?[\d.]+)$/.exec(where);
  const origin = point ? { lat: +point[1], lon: +point[2] } : placeLocation(where)?.origin ?? await findAirportByCode(where.toUpperCase(), db);
  if (!origin) throw new Error(`${where}: not a place here, nor an airport`);
  const all = worldBuildingTilesAround({ lat: origin.lat, lon: origin.lon, elevation: 0 }, 0, 0, +km * 1000, WORLD_BUILDING_ZOOM).filter((t) => cityOf(t));
  const there = await Promise.all(all.map((t) => keptWorldTile('city', join(PLACES_DIR, 'tiles', 'city', `${tileName(t)}.bin`))));
  const wanted = all.filter((_, i) => !there[i]);
  console.log(`${all.length} city tiles within ${km} km, ${wanted.length} to make`);
  let failed = 0;
  await Promise.all(Array.from({ length: Math.min(LANES, wanted.length) }, () => new Promise<void>((done) => {
    const lane = spawn(process.execPath, [fileURLToPath(import.meta.url), where, km], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let busy = false;
    const next = () => { const tile = wanted.shift(); busy = !!tile; if (tile) lane.send(tile); else lane.disconnect(); };
    lane.on('message', (made) => { if (!made) failed++; next(); });
    lane.on('exit', () => { if (busy) failed++; done(); });
    next();
  })));
  if (failed) { console.error(`${failed} tiles failed: run it again`); process.exitCode = 1; }
}
