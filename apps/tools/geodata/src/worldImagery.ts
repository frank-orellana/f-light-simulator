// Standalone baker for shared Web Mercator world imagery tiles (place/worldImagery.ts):
//   pnpm world-imagery KGHG                           the place's worldReach (or 10 km)
//   pnpm world-imagery 41.909,-70.729 10              around a point, radius in km
//   pnpm world-imagery KOWD --source=us-ma-massgis-ortho-2025 --force
// Default output: places/tiles/imagery (data/places, or F_LIGHT_PLACES).
import { join } from 'node:path';
import { openIndex } from './db.ts';
import { PLACES_DIR } from './paths.ts';
import { cleanerFor } from './place/onDemandTiles.ts';
import { regionalDefaultsFor } from './place/recipes.ts';
import { placeLocation } from './place/settings.ts';
import { network } from './place/tiles.ts';
import { bakeWorldImagery, resolveWorldImagerySources } from './place/worldImagery.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [where, km] = args.filter((a) => !a.startsWith('--'));
network.offline = args.includes('--offline');
const force = args.includes('--force');
const sourceOverride = flag('source')?.trim() || undefined;
const out = flag('out') || join(PLACES_DIR, 'tiles', 'imagery');

const db = openIndex();

function locate(arg: string | undefined) {
  const [lat, lon] = (arg ?? '').split(',').map(Number);
  if (arg?.includes(',') && Number.isFinite(lat) && Number.isFinite(lon)) {
    return { name: `${lat},${lon}`, origin: { lat, lon, elevation: 0 }, reach: undefined, sourceId: sourceOverride, isUs: false };
  }
  if (!arg) throw new Error('usage: world-imagery <ICAO | lat,lon> [radius km] [--source=id] [--out=dir] [--offline] [--force]');
  const recipe = placeLocation(arg);
  const code = (recipe?.icao ?? arg).toUpperCase();
  const row = db.prepare('SELECT lat, lon, state FROM airports WHERE icao = ? OR id = ? ORDER BY (icao = ?) DESC LIMIT 1')
    .get(code, code.replace(/^K/, ''), code) as { lat: number; lon: number; state: string | null } | undefined;
  const origin = recipe?.origin
    ? { lat: recipe.origin.lat, lon: recipe.origin.lon, elevation: 0 }
    : row && { lat: row.lat, lon: row.lon, elevation: 0 };
  if (!origin) throw new Error(`${arg}: no recipe and not in data/index.sqlite`);
  const regional = regionalDefaultsFor(row?.state);
  return {
    name: recipe?.slug ?? code,
    origin,
    reach: recipe?.worldReach_m,
    sourceId: sourceOverride ?? recipe?.imagerySourceId ?? regional?.imagery?.sourceId,
    isUs: !!row?.state,
  };
}

const { name, origin, reach, sourceId, isUs } = locate(where);
const sources = resolveWorldImagerySources(db, sourceId, { isUs });
await bakeWorldImagery(name, origin, km ? Number(km) * 1000 : reach ?? 10000, sources, out, { force, clean: cleanerFor(db, PLACES_DIR) });
