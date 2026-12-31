// How many trees stand on streets and buildings, and what the places weigh (docs/todo/geodata.md,
// "Automatic tree exclusion from streets"). Reads what is built and cached; downloads nothing.
//   pnpm measure-trees                 every built place
//   pnpm measure-trees kbos marshfield these only, by slug
//   pnpm measure-trees --reach=10      the world's tree tiles this far, km (default 5)
// A tree is on a street as wide as the game draws it: a city's own trees stand closer to it than made-up ones.
// Streets and buildings are OpenStreetMap's, as cached from OpenFreeMap: a tree in a tile that was
// never downloaded is counted as "unknown", not as clear.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLACES_DIR } from './paths.ts';
import { listedBlocker } from './place/cityTrees.ts';
import type { PlaceIndex, PlaceManifest } from './place/manifest.ts';
import {
  decodeTrees, decodeWorldTrees, localToGeo, tileBounds, tileName, tileOf, treeBlocker, WORLD_TREE_ZOOM, worldTreeTilesAround,
  type TileKey,
} from './place/simCore.ts';
import { network } from './place/tiles.ts';
import { tileClearings } from './place/treeClearings.ts';

network.offline = true;
const args = process.argv.slice(2);
const slugs = args.filter((a) => !a.startsWith('--'));
const reach = Number(args.find((a) => a.startsWith('--reach='))?.slice(8) ?? 5) * 1000;
if (args.includes('--help') || !(reach > 0)) {
  console.log('Usage: measure-trees [slug ...] [--reach=km]');
  process.exit(reach > 0 ? 0 : 2);
}

interface Blockers { extent: number; road: (x: number, y: number) => boolean; building: (x: number, y: number) => boolean }
const known = new Map<string, Promise<Blockers | undefined>>();
/** What stands in a tile; undefined when it is not in the cache. */
function blockers(tile: TileKey) {
  const key = tileName(tile);
  let found = known.get(key);
  if (!found) {
    known.set(key, found = tileClearings(tile).then((c) => ({
      extent: c.extent, road: listedBlocker({ ...c, buildings: [] }), building: treeBlocker({ ...c, roads: [], green: [] }),
    }), () => undefined));
  }
  return found;
}

const count = () => ({ trees: 0, roads: 0, buildings: 0, unknown: 0 });
/** Counts a tree at u (from the west) and v (from the south) of a tile. */
async function add(to: ReturnType<typeof count>, tile: TileKey, u: number, v: number) {
  to.trees++;
  const b = await blockers(tile);
  if (!b) { to.unknown++; return; }
  if (b.road(u * b.extent, (1 - v) * b.extent)) to.roads++;
  if (b.building(u * b.extent, (1 - v) * b.extent)) to.buildings++;
}

const index = JSON.parse(readFileSync(join(PLACES_DIR, 'index.json'), 'utf8')) as PlaceIndex;
const strangers = slugs.filter((s) => !index.places.some((p) => p.slug === s));
if (strangers.length) throw new Error(`not built in ${PLACES_DIR}: ${strangers.join(', ')}`);

console.log(`| Place | Place MB | trees.bin KB | Trees | On roads | On buildings | Unknown | World KB (${reach / 1000} km) | Trees | On roads | On buildings | Unknown |`);
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
const n = (v: number) => v.toLocaleString('en-US');
for (const entry of index.places) {
  if (slugs.length && !slugs.includes(entry.slug)) continue;
  const place = JSON.parse(readFileSync(join(PLACES_DIR, entry.path), 'utf8')) as PlaceManifest;
  const origin = { lat: place.origin.lat, lon: place.origin.lon, elevation: place.origin.elevation_m };
  const own = count(), world = count();
  let ownBytes = 0, worldBytes = 0;
  if (place.features?.trees) {
    const file = readFileSync(join(PLACES_DIR, entry.slug, place.features.trees.file));
    ownBytes = file.length;
    for (const t of decodeTrees(file)) {
      const [lat, lon] = localToGeo(origin, t.x, t.z), tile = tileOf(lat, lon, WORLD_TREE_ZOOM), b = tileBounds(tile);
      await add(own, tile, (lon - b.west) / (b.east - b.west), (lat - b.south) / (b.north - b.south));
    }
  }
  for (const tile of worldTreeTilesAround(origin, 0, 0, reach)) {
    const path = join(PLACES_DIR, 'tiles', 'trees', `${tileName(tile)}.bin`);
    if (!existsSync(path)) continue;
    const file = readFileSync(path);
    worldBytes += file.length;
    for (const t of decodeWorldTrees(file)) await add(world, tile, t.u, t.v);
  }
  const cells = (c: ReturnType<typeof count>) => [c.trees, c.roads, c.buildings, c.unknown].map(n).join(' | ');
  console.log(`| ${entry.slug} | ${(entry.bytes / 1024 / 1024).toFixed(2)} | ${n(Math.round(ownBytes / 1024))} | ${cells(own)} | ${n(Math.round(worldBytes / 1024))} | ${cells(world)} |`);
}
