import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Downloads, caches and the index. Set F_LIGHT_DATA to keep it on another drive. */
export const DATA = resolve(process.env.F_LIGHT_DATA ?? join(ROOT, 'data'));
/** Cached upstream files (OurAirports CSV, FAA NASR zips, browser open marker). */
export const CACHE = join(DATA, 'cache');
/** Downloaded tile jobs, manifests, index.json, and ATTRIBUTION files. */
export const TILES_DIR = resolve(process.env.DOWNLOAD_DIR ?? join(DATA, 'tiles'));
/** Canonical source catalog CSV. Override with SOURCES_CSV if needed. */
export const CATALOG_CSV = resolve(process.env.SOURCES_CSV ?? join(ROOT, 'catalog', 'imagery_sources.csv'));
/** Static web UI directory. */
export const PUBLIC_DIR = join(ROOT, 'public');
/** Polite User-Agent sent on upstream HTTP requests. */
export const UA = 'f-light-geodata/0.2 (personal, manual, rate-limited downloads)';
