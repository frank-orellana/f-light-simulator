// Looks under every bridge of the city tiles that are built (place/deckCheck.ts): air that the game crashes in, decks that one falls through, and legs that end in the air.
//   pnpm check-bridges              all that are there
//   pnpm check-bridges KBOS         within 8 km of an airport, a place or a point (lat,lon)
//   pnpm check-bridges KBOS 20      within 20 km
//   pnpm check-bridges ends boston  how well its bridges join the land: where a street goes onto a deck or off it, the gap in the drawn road and the
//                                   step in height, worst first (bridgeEnds.ts). --top 40: so many of them; --places NAME: a trial's tiles, or a folder's
// It warns and fails nothing: some of what it finds may be no fault. city-tiles and build-place run it when they are done.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { tellEnds } from './bridgeEnds.ts';
import { cityTilesRound, inLanes, lane } from './cityLanes.ts';
import { openIndex } from './db.ts';
import { PLACES_DIR } from './paths.ts';
import { bostonBridgeModels } from './place/bostonModels.ts';
import { CITY_SOURCES } from './place/cities.ts';
import { checkDecks, type DeckCheck, type DeckFault } from './place/deckCheck.ts';
import { scannedBuildings, solidOf } from './place/scanned.ts';
import { cityOf, geoToLocal, tileName, tileOf, WORLD_BUILDING_ZOOM, type CityId, type TileKey } from './place/simCore.ts';
import { placesIn } from './whichPlaces.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

/** Processes at once: each needs a core and up to 1 GB of memory. */
const LANES = 3;
/** Faults smaller than this are only counted: a crack between two of a model's triangles. Not by what they cover, m², alone: a curtain a few cm thin, from a truss down to the water, stops an airplane too, m³. */
const SMALL = { area: 0.5, room: 1 };
const KIND: Record<DeckFault['kind'], string> = { solid: 'solid air', 'no top': 'no top   ', leg: 'leg ends ' };
/** A bridge's name goes to a fault this near to one of its corners, m. */
const NEAR = 40;
/** No bridge's middle is farther from its end, degrees. */
const FAR = 0.03;

const cityDir = join(PLACES_DIR, 'tiles', 'city');
const read = (kind: 'city' | 'terrain', tile: TileKey) => { const file = join(PLACES_DIR, 'tiles', kind, `${tileName(tile)}.bin`); return existsSync(file) ? readFileSync(file) : undefined; };

if (process.send) lane(async (tile) => checkDecks(tile, read));
else if (process.argv[2] === 'ends') {
  const { positionals: [, city], values: { places, top } } = parseArgs({ allowPositionals: true, args: process.argv.slice(2), options: { places: { type: 'string' }, top: { type: 'string', default: '20' } } });
  if (!city || !(city in CITY_SOURCES)) throw new Error(`Which city? ${Object.keys(CITY_SOURCES).join(', ')}`);
  tellEnds(placesIn(places), city as CityId, +top);
} else {
  const [where, km = '8'] = process.argv.slice(2), from = Date.now();
  const tiles = (where ? await cityTilesRound(where, +km, openIndex()) : built()).filter((t) => existsSync(join(cityDir, `${tileName(t)}.bin`)));
  const all: DeckCheck[] = [];
  const failed = await inLanes<DeckCheck>(fileURLToPath(import.meta.url), LANES, tiles, (one) => { all.push(one); });
  const faults = all.flatMap((c) => c.faults), large = faults.filter((f) => f.area >= SMALL.area || f.room >= SMALL.room).sort((a, b) => b.room - a.room || b.area - a.area), nameOf = await names(large);
  for (const f of large) {
    console.log(`  ${KIND[f.kind]}  ${f.area.toFixed(1).padStart(6)} m²  ${f.room.toFixed(0).padStart(5)} m³  ${f.from.toFixed(1)} to ${f.to.toFixed(1)} m  ${f.lat.toFixed(5)},${f.lon.toFixed(5)}  ${nameOf(f)}`);
  }
  const small = faults.length - large.length, m2 = all.reduce((n, c) => n + c.area, 0);
  console.log(`Bridges: ${tiles.length} city tiles, ${(m2 / 1e4).toFixed(1)} ha of deck: ${large.length} faults${small ? ` and ${small} cracks` : ''} (${Math.round((Date.now() - from) / 1000)} s)`);
  if (failed.length) console.error(`${failed.length} tiles could not be looked at: ${failed.map(tileName).join(', ')}`);
  if (failed.length) process.exitCode = 1;
}

function built(): TileKey[] {
  const at = join(cityDir, `${WORLD_BUILDING_ZOOM}`);
  return existsSync(at) ? readdirSync(at).flatMap((x) => readdirSync(join(at, x)).filter((f) => f.endsWith('.bin')).map((f) => ({ z: WORLD_BUILDING_ZOOM, x: +x, y: +f.slice(0, -4) }))) : [];
}

/** The name of what is at a place, from Boston's own model and from our laser scans' buildings. */
async function names(faults: DeckFault[]): Promise<(f: DeckFault) => string> {
  if (!faults.length) return () => '';
  const all: { name: string; lat: number; lon: number; points: readonly (readonly [number, number, number])[] }[] = scannedBuildings().map((s) => ({ ...s, points: solidOf(s).points }));
  if (faults.some((f) => cityOf(tileOf(f.lat, f.lon, WORLD_BUILDING_ZOOM)) === 'boston')) for await (const b of bostonBridgeModels()) all.push(b);
  return (f) => {
    let best = NEAR, name = '';
    for (const b of all) {
      if (Math.abs(b.lat - f.lat) > FAR || Math.abs(b.lon - f.lon) > FAR) continue;
      const [x, z] = geoToLocal({ lat: b.lat, lon: b.lon, elevation: 0 }, f.lat, f.lon);
      for (const p of b.points) { const far = Math.hypot(p[0] - x, p[2] - z); if (far < best) { best = far; name = b.name; } }
    }
    return name;
  };
}
