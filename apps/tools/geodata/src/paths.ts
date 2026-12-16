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
/** The place builder's cache: source tiles, footprints and land cover, fetched once. */
export const BUILD_CACHE = resolve(process.env.F_LIGHT_BUILD_CACHE ?? join(CACHE, 'build'));
/** Built places (build-place): places/<slug>/place.json and its files, places/index.json. */
export const PLACES_DIR = resolve(process.env.F_LIGHT_PLACES ?? join(DATA, 'places'));
/** Bundled flagship places shipped inside apps/web/public/places/. */
export const WEB_PLACES_DIR = resolve(ROOT, '../../web/public/places');
/** Static web UI directory. */
export const PUBLIC_DIR = join(ROOT, 'public');
/** Polite User-Agent sent on upstream HTTP requests. */
export const UA = 'geodata/0.2 (personal, manual, rate-limited downloads)';
