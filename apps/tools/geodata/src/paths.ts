import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Downloads, caches and the index. Set F_LIGHT_DATA to keep it on another drive. */
export const DATA = resolve(process.env.F_LIGHT_DATA ?? join(ROOT, 'data'));
/** Unified SQLite index file (sources, FAA airports/runways, landmarks, assets). */
export const INDEX_DB = join(DATA, 'index.sqlite');
/** Cached upstream files (OurAirports CSV, FAA NASR zips, browser open marker). */
export const CACHE = join(DATA, 'cache');
/** Downloaded tile jobs, manifests, index.json, and ATTRIBUTION files. */
export const TILES_DIR = resolve(process.env.DOWNLOAD_DIR ?? join(DATA, 'tiles'));
/** This computer's own settings, for every copy of the repo: { "buildCache": "D:/some/folder", "planets": "D:/another" }. */
export const COMPUTER_SETTINGS = join(homedir(), '.f-light-sim', 'settings.json');
const settings = (): { buildCache?: string; planets?: string } => (existsSync(COMPUTER_SETTINGS) ? JSON.parse(readFileSync(COMPUTER_SETTINGS, 'utf8')) : {});
/** The build cache that this computer's copies share, if they do. Its drive may be away: then each has its own again. */
function sharedCache(): string | undefined {
  if (process.env.F_LIGHT_BUILD_CACHE || process.env.F_LIGHT_DATA) return undefined;
  const { buildCache } = settings();
  if (!buildCache) return undefined;
  if (existsSync(buildCache)) return resolve(buildCache);
  console.warn(`${buildCache} (${COMPUTER_SETTINGS}) is not there: this copy's own build cache is used.`);
}
const shared = sharedCache();
/** Whether other copies of the repo use the build cache too: nothing of it is unused because this copy does not use it. */
export const CACHE_SHARED = !!shared;
/** The place builder's cache: source tiles, footprints and land cover, fetched once. Written with keepFile.ts only. */
export const BUILD_CACHE = resolve(process.env.F_LIGHT_BUILD_CACHE ?? shared ?? join(CACHE, 'build'));
/** OpenFreeMap's weekly files of the whole world, if this computer has any: VERSION/tiles.pmtiles (planetFile.ts). Only read. Set F_LIGHT_PLANETS to nothing to do without. */
export const PLANETS = process.env.F_LIGHT_PLANETS ?? settings().planets ?? join(DATA, 'openfreemap');
/** Built places (build-place): places/<slug>/place.json and its files, places/index.json. */
export const PLACES_DIR = resolve(process.env.F_LIGHT_PLACES ?? join(DATA, 'places'));
/** Bundled flagship places shipped inside apps/web/public/places/. */
export const WEB_PLACES_DIR = resolve(ROOT, '../../web/public/places');
/** Polite User-Agent sent on upstream HTTP requests. */
export const UA = 'geodata/0.2 (personal, manual, rate-limited downloads)';
