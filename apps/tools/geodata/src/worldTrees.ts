// Standalone baker for shared Web Mercator z14 world tree tiles (place/worldTrees.ts):
//   pnpm world-trees KGHG                  the place's worldReach (or 10 km)
//   pnpm world-trees KOWD 10 --force       re-bake within 10 km radius
// Default output: places/tiles/trees (data/places, or F_LIGHT_PLACES).
import { join } from 'node:path';
import { openIndex } from './db.ts';
import { findAirportByCode } from './ourairports.ts';
import { PLACES_DIR } from './paths.ts';
import { regionalDefaultsFor } from './place/recipes.ts';
import { placeLocation } from './place/settings.ts';
import { network } from './place/tiles.ts';
import { bakeWorldTrees } from './place/worldTrees.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [where, km] = args.filter((a) => !a.startsWith('--'));
network.offline = args.includes('--offline');
network.noCache = args.includes('--no-cache');
const force = args.includes('--force') || network.noCache;
const out = flag('out') || join(PLACES_DIR, 'tiles', 'trees');

const db = openIndex();
if (!where) throw new Error('usage: world-trees <ICAO> [radius km] [--out=dir] [--offline] [--no-cache] [--force]');

const recipe = placeLocation(where);
const code = (recipe?.icao ?? where).toUpperCase();
const row = db.prepare('SELECT lat, lon, state, country FROM airports WHERE icao = ? OR id = ? ORDER BY (icao = ?) DESC LIMIT 1')
  .get(code, code.replace(/^K/, ''), code) as { lat: number; lon: number; state: string | null; country: string | null } | undefined;
const oa = row ? null : await findAirportByCode(code, db).catch(() => null);
const origin = recipe?.origin
  ? { lat: recipe.origin.lat, lon: recipe.origin.lon, elevation: 0 }
  : row ? { lat: row.lat, lon: row.lon, elevation: 0 }
  : oa ? { lat: oa.lat, lon: oa.lon, elevation: 0 }
  : undefined;
if (!origin) throw new Error(`${where}: no recipe and not in FAA NASR or OurAirports`);

const state = row?.state ?? (oa?.region?.startsWith('US-') ? oa.region.slice(3) : null);
const country = row?.country ?? oa?.country ?? (state ? 'US' : 'WORLD');
const featFn = regionalDefaultsFor(state, country)?.features;
if (!featFn) throw new Error(`${where}: no land-cover provider configured for ${state ?? country}`);
const feat = featFn([]);
const radius = km ? Number(km) * 1000 : recipe?.worldReach_m ?? 10000;
await bakeWorldTrees(
  recipe?.slug ?? code,
  origin,
  radius,
  {
    id: feat.landCoverSourceId,
    kind: feat.landCoverKind,
    landCoverUrl: feat.landCover,
    forest: feat.forest,
  },
  out,
  { force },
);
