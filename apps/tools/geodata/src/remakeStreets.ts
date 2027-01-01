// The streets of every built map (streets.bin, and its entry and version in place.json) and of every world tile there is
// (tiles/streets/14/x/y.bin) made again from the kept OpenStreetMap tiles, the rest of the maps as it is: after a change of what a
// street file holds. Writes only what comes out different, and lists it.
//   pnpm places streets             all in data/places, or F_LIGHT_PLACES
//   pnpm places streets --check     what it would change, nothing written
//   pnpm places streets --offline   a tile that is not kept is an error
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { help } from '../../../../scripts/help.ts';
import { openIndex } from './db.ts';
import { PLACES_DIR } from './paths.ts';
import { remakeStreets } from './place/addToPlace.ts';
import { keepFile } from './keepFile.ts';
import { writePlacesIndex } from './place/placesIndex.ts';
import { WORLD_STREET_ZOOM } from './place/simCore.ts';
import { network } from './place/tiles.ts';
import { bakeStreetTile } from './place/treeClearings.ts';

help(import.meta.url);
const write = !process.argv.includes('--check');
network.offline = process.argv.includes('--offline');

const db = openIndex(), changed: string[] = [];
let maps = 0, tiles = 0;
for (const slug of readdirSync(PLACES_DIR)) {
  const dir = join(PLACES_DIR, slug);
  if (!existsSync(join(dir, 'place.json'))) continue;
  maps++;
  if (await remakeStreets(db, dir, write)) changed.push(`${slug}/streets.bin`, `${slug}/place.json`);
}
if (changed.length) {
  if (write) writePlacesIndex(PLACES_DIR);
  changed.push('index.json');
}
const z = WORLD_STREET_ZOOM, top = join(PLACES_DIR, 'tiles', 'streets', String(z));
for (const x of existsSync(top) ? readdirSync(top) : []) for (const name of readdirSync(join(top, x))) {
  const y = /^(\d+)\.bin$/.exec(name)?.[1];
  if (!y) continue;
  tiles++;
  const file = join(top, x, name), bytes = Buffer.from(await bakeStreetTile({ z, x: Number(x), y: Number(y) }));
  if (readFileSync(file).equals(bytes)) continue;
  if (write) keepFile(file, bytes);
  changed.push(`tiles/streets/${z}/${x}/${name}`);
}
for (const file of changed) console.log(file);
console.log(`${maps} maps and ${tiles} world tiles in ${PLACES_DIR}: ${changed.length} files ${write ? 'written' : 'would change'}.`);
