// The shared world terrain tiles around a place (place/worldTerrain.ts), on their own: what
// the repo's bootstrap (scripts/bootstrap.mjs) runs, written straight into the web app's public folder with --out.
//   pnpm world-terrain KGHG                    the place's worldReach (its recipe), or 10 km
//   pnpm world-terrain 41.909,-70.729 10       around a point, radius in km
//   pnpm world-terrain KGHG --out=D:/tiles/terrain --offline
//   pnpm world-terrain --check [--fix]         the tiles in the output folder with false peaks or holes (--fix: bakes them again)
// Default output: places/tiles/terrain (data/places, or F_LIGHT_PLACES).
import { join } from 'node:path';
import { PLACES_DIR } from './paths.ts';
import { placeLocation } from './place/settings.ts';
import { network } from './place/tiles.ts';
import { bakeWorldTiles, checkWorldTiles } from './place/worldTerrain.ts';
import { openIndex } from './db.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [where, km] = args.filter((a) => !a.startsWith('--'));
network.offline = args.includes('--offline');
const out = flag('out') || join(PLACES_DIR, 'tiles', 'terrain');

function locate(arg: string | undefined) {
  const [lat, lon] = (arg ?? '').split(',').map(Number);
  if (arg?.includes(',') && Number.isFinite(lat) && Number.isFinite(lon)) {
    return { name: `${lat},${lon}`, origin: { lat, lon, elevation: 0 }, reach: undefined };
  }
  if (!arg) throw new Error('usage: world-terrain <ICAO | lat,lon> [radius km] [--out=dir] [--offline], or --check [--fix]');
  const recipe = placeLocation(arg);
  const code = (recipe?.icao ?? arg).toUpperCase();
  const row = openIndex().prepare('SELECT lat, lon FROM airports WHERE icao = ? OR id = ? ORDER BY (icao = ?) DESC LIMIT 1')
    .get(code, code.replace(/^K/, ''), code) as { lat: number; lon: number } | undefined;
  const origin = recipe?.origin
    ? { lat: recipe.origin.lat, lon: recipe.origin.lon, elevation: 0 }
    : row && { lat: row.lat, lon: row.lon, elevation: 0 };
  if (!origin) throw new Error(`${arg}: no recipe and not in data/index.sqlite`);
  return { name: recipe?.slug ?? code, origin, reach: recipe?.worldReach_m };
}

if (args.includes('--check')) await checkWorldTiles(out, args.includes('--fix'));
else {
  const { name, origin, reach } = locate(where);
  await bakeWorldTiles(name, origin, km ? Number(km) * 1000 : reach ?? 10000, out);
}
