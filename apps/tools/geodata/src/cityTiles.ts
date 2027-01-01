// Prepares the city tiles (core cityModels.ts) round a place, several at once. The game's server makes each when
// it is first asked for, one after another; of a city out of a laser scan one takes a minute or two, and a flight asks for dozens.
//   pnpm city-tiles KSFO        what is within 8 km and not there yet
//   pnpm city-tiles KSFO 20     within 20 km
//   pnpm city-tiles 37.79,-122.4 3   round a point, such as a downtown
// Then it looks under their bridges (checkBridges.ts), which only warns.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cityTilesRound, inLanes, lane, warnOfBridges } from './cityLanes.ts';
import { openIndex } from './db.ts';
import { PLACES_DIR } from './paths.ts';
import { getOrBakeWorldTile, keptWorldTile } from './place/onDemandTiles.ts';
import { tileName } from './place/simCore.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

/** Processes at once: each needs a core and up to 1 GB of memory. */
const LANES = 3;
const db = openIndex();

if (process.send) {
  lane(async (tile) => {
    const from = Date.now(), bytes = await getOrBakeWorldTile(db, 'city', tile, PLACES_DIR);
    if (!bytes) throw new Error(`${tileName(tile)}: not made`);
    console.log(`  ${tileName(tile)}: ${Math.round((Date.now() - from) / 1000)} s`);
    return true;
  });
} else {
  const [where, km = '8'] = process.argv.slice(2);
  if (!where) throw new Error('usage: city-tiles <ICAO | place | lat,lon> [radius km]');
  const all = await cityTilesRound(where, +km, db);
  const there = await Promise.all(all.map((t) => keptWorldTile('city', join(PLACES_DIR, 'tiles', 'city', `${tileName(t)}.bin`))));
  const wanted = all.filter((_, i) => !there[i]);
  console.log(`${all.length} city tiles within ${km} km, ${wanted.length} to make`);
  const failed = await inLanes(fileURLToPath(import.meta.url), LANES, wanted, () => {});
  if (failed.length) { console.error(`${failed.length} tiles failed: run it again`); process.exitCode = 1; }
  warnOfBridges(PLACES_DIR, where, km);
}
