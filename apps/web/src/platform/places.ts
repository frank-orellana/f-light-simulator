// Loads built places (place.json manifests and their data files) into FieldMaps.
// Bundled places live under public/places/index.json; remote/dev places are merged in later.
import { mapScenery } from './courseContent';
import { describeError, reportAsyncError, reportMissing } from './errors';
import { reportError } from './telemetry';
import type { BuildingRow } from '@f-light/core/buildings';
import type { FieldMap, WaterGrid } from '@f-light/core/map';
import { findMap, MAPS } from '@f-light/core/maps';
import {
  fieldMapFromAirport, fieldMapFromManifest, INDEX_SCHEMA, mergePlaceCatalog, PLACE_CACHE_BUDGET_BYTES,
  PLACE_SCHEMA, placeDataFiles, selectCacheEvictions,
  type BasicAirportSpec, type CachedPlaceMeta, type PlaceIndex, type PlaceIndexEntry, type PlaceManifest,
} from '@f-light/core/place';

/**
 * Base URL for remote/online places and OTA updates to bundled places.
 * In dev and preview, the Vite proxy ('places-dev' -> local apps/tools/geodata on :8790; preview
 * sets it in vite.config.ts). In prod, set VITE_PLACES_BASE_URL to the R2 / CDN URL once hosted.
 * Read whole (import.meta.env.VITE_…), so vite.config.ts's define can replace it.
 */
const base = import.meta.env.VITE_PLACES_BASE_URL;
export const PLACES_BASE_URL: string =
  (typeof base === 'string' ? base.trim() : undefined)
  ?? (import.meta.env.DEV ? 'places-dev' : '');

const CACHE_NAME = 'f-light-places-v1';
const CACHE_META_KEY = 'f-light:places-cache:v1';
const BASIC_AIRPORTS_KEY = 'f-light:basic-airports:v1';
const basicAirports = new Map<string, BasicAirportSpec>();

function loadStoredBasicAirports(): void {
  if (basicAirports.size) return;
  try {
    const raw = localStorage.getItem(BASIC_AIRPORTS_KEY);
    if (!raw) return;
    for (const item of JSON.parse(raw) as BasicAirportSpec[]) {
      if (item?.slug) basicAirports.set(item.slug, item);
    }
  } catch {
    /* ignore storage errors */
  }
}

/** Saves a selected worldwide airport locally so reloads can rebuild its basic FieldMap. */
export function rememberBasicAirport(spec: BasicAirportSpec): void {
  loadStoredBasicAirports();
  basicAirports.delete(spec.slug);
  basicAirports.set(spec.slug, spec);
  while (basicAirports.size > 20) {
    const oldest = basicAirports.keys().next().value;
    if (oldest) basicAirports.delete(oldest);
  }
  try {
    localStorage.setItem(BASIC_AIRPORTS_KEY, JSON.stringify([...basicAirports.values()]));
  } catch {
    /* ignore quota errors */
  }
}

export function getBasicAirport(slug: string): BasicAirportSpec | undefined {
  loadStoredBasicAirports();
  return basicAirports.get(slug);
}

/** Searches worldwide airports via PLACES_BASE_URL/airports?q=... (returns [] when offline/unavailable). */
export async function searchRemoteAirports(query: string): Promise<BasicAirportSpec[]> {
  const q = query.trim();
  if (!PLACES_BASE_URL || q.length < 2) return [];
  try {
    const url = `${resolveUrlPath(PLACES_BASE_URL, 'airports')}?q=${encodeURIComponent(q)}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const list = (await res.json()) as unknown;
    return Array.isArray(list) ? (list as BasicAirportSpec[]) : [];
  } catch {
    return [];
  }
}

export interface ResolvedPlaceEntry extends PlaceIndexEntry {
  /** URL to fetch place.json from (relative to app base or absolute). */
  manifestUrl: string;
  /** Folder URL prefix for files named in place.json (without trailing slash). */
  basePath: string;
  /** Where this entry came from. */
  origin: 'bundled' | 'remote';
}

import { dirnameUrl, resolveUrlPath } from './urlPath';

export { dirnameUrl, resolveUrlPath };

/** Fetches a PlaceIndex JSON and resolves each entry's manifestUrl and basePath. */
export async function fetchPlaceIndex(
  indexUrl: string,
  origin: 'bundled' | 'remote',
): Promise<ResolvedPlaceEntry[]> {
  try {
    const res = await fetch(indexUrl);
    if (!res.ok) throw new Error(`${res.status} ${indexUrl}`);
    const index = (await res.json()) as PlaceIndex;
    if (index.schema !== INDEX_SCHEMA || !Array.isArray(index.places)) throw new Error(`Not a place index: ${indexUrl}`);
    const indexDir = dirnameUrl(indexUrl);
    return index.places.map((entry) => {
      const manifestUrl = resolveUrlPath(indexDir, entry.path);
      return {
        ...entry,
        manifestUrl,
        basePath: dirnameUrl(manifestUrl),
        origin,
      };
    });
  } catch (err) {
    // The remote one is often away (offline, or no geodata server); the game's own never should be.
    if (origin === 'bundled') reportError({ level: 'error', code: 'place_index', message: describeError(err) });
    return [];
  }
}

/** Loads the bundled places catalog from public/places/index.json. */
export function loadBundledPlaceIndex(): Promise<ResolvedPlaceEntry[]> {
  return fetchPlaceIndex('places/index.json', 'bundled');
}

/**
 * Loads and merges bundled places with remote/dev places (from PLACES_BASE_URL/index.json).
 * Remote entries override bundled ones when remote.version > bundled.version.
 * Unshippable remote drafts are only included in dev builds.
 */
export async function loadPlaceCatalog(): Promise<ResolvedPlaceEntry[]> {
  const bundledP = loadBundledPlaceIndex();
  // The dev 3D preview (?preview=) also sees builds not published yet: geodata lists them with ?drafts.
  const drafts = import.meta.env.DEV && new URLSearchParams(location.search).has('preview');
  const remoteP = PLACES_BASE_URL
    ? fetchPlaceIndex(resolveUrlPath(PLACES_BASE_URL, drafts ? 'index.json?drafts' : 'index.json'), 'remote')
    : Promise.resolve<ResolvedPlaceEntry[]>([]);
  const [bundled, remote] = await Promise.all([bundledP, remoteP]);
  return mergePlaceCatalog(bundled, remote, { allowUnshippable: import.meta.env.DEV });
}

interface StoredCacheEntry extends CachedPlaceMeta {
  urls: string[];
}

function readCacheMeta(): StoredCacheEntry[] {
  try {
    const raw = localStorage.getItem(CACHE_META_KEY);
    return raw ? (JSON.parse(raw) as StoredCacheEntry[]) : [];
  } catch {
    return [];
  }
}

function writeCacheMeta(entries: StoredCacheEntry[]): void {
  try {
    localStorage.setItem(CACHE_META_KEY, JSON.stringify(entries));
  } catch {
    /* ignore storage quota errors */
  }
}

/** Records a remote place access and evicts oldest unpinned places beyond 300 MB. */
async function touchRemoteCache(entry: ResolvedPlaceEntry, urls: string[]): Promise<void> {
  if (entry.origin !== 'remote' || typeof caches === 'undefined') return;
  const meta = readCacheMeta();
  const now = Date.now();
  const next = meta.filter((m) => m.slug !== entry.slug);
  next.push({ slug: entry.slug, bytes: entry.bytes, lastUsed: now, urls });
  const evict = new Set(selectCacheEvictions(next, PLACE_CACHE_BUDGET_BYTES));
  if (evict.size) {
    try {
      const cache = await caches.open(CACHE_NAME);
      for (const item of next) {
        if (!evict.has(item.slug)) continue;
        await Promise.all(item.urls.map((u) => cache.delete(u).catch(() => false)));
      }
    } catch {
      /* ignore cache API errors */
    }
  }
  writeCacheMeta(next.filter((m) => !evict.has(m.slug)));
}

/** Fetches a JSON resource, using Cache API for remote places in production. */
async function fetchPlaceJson<T>(url: string, useCache: boolean): Promise<T | undefined> {
  if (useCache && typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(url);
      if (hit?.ok) return (await hit.json()) as T;
      const res = await fetch(url);
      if (!res.ok) return undefined;
      void cache.put(url, res.clone()).catch(() => {});
      return (await res.json()) as T;
    } catch {
      /* fall through to plain fetch */
    }
  }
  const res = await fetch(url);
  if (!res.ok) return undefined;
  return (await res.json()) as T;
}

const loadedCache = new Map<string, Promise<FieldMap>>();

/** Clears cached loaded FieldMaps (e.g. when a place version updates). */
export function clearPlaceCache(slug?: string): void {
  if (!slug) {
    loadedCache.clear();
    return;
  }
  for (const key of loadedCache.keys()) {
    if (key.startsWith(`${slug}@`)) loadedCache.delete(key);
  }
}

/**
 * Loads a place's place.json, its buildings and water JSON files, and builds a FieldMap.
 * If a built-in fallback map exists for the same id, preserves fields not yet represented
 * in place.json (anchors, hand-traced taxiways/aprons).
 */
export function loadPlaceMap(entry: ResolvedPlaceEntry, fallback?: FieldMap): Promise<FieldMap> {
  const key = `${entry.slug}@${entry.version}:${entry.manifestUrl}`;
  let pending = loadedCache.get(key);
  if (!pending) {
    pending = (async () => {
      const useCache = entry.origin === 'remote' && !import.meta.env.DEV;
      const manifest = await fetchPlaceJson<PlaceManifest>(entry.manifestUrl, useCache);
      if (!manifest) throw new Error(`Failed loading ${entry.manifestUrl}`);
      if (manifest.schema !== PLACE_SCHEMA) {
        throw new Error(`${manifest.id}: unsupported place schema ${manifest.schema}`);
      }
      const files = placeDataFiles(manifest);
      const buildingsUrl = files.buildings ? resolveUrlPath(entry.basePath, files.buildings) : undefined;
      const waterUrl = files.water ? resolveUrlPath(entry.basePath, files.water) : undefined;
      /** Without one of its files the place is flown all the same, and loaded anew the next time. */
      const data = async <T>(url: string | undefined): Promise<T | undefined> => {
        if (!url) return undefined;
        try {
          const read = await fetchPlaceJson<T>(url, useCache);
          if (read !== undefined) return read;
          throw new Error(`Failed loading ${url}`);
        } catch (err) {
          reportMissing(url, err);
          loadedCache.delete(key);
          return undefined;
        }
      };
      const [buildings, water] = await Promise.all([data<BuildingRow[]>(buildingsUrl), data<WaterGrid>(waterUrl)]);
      if (useCache) {
        const urls = [entry.manifestUrl, buildingsUrl, waterUrl].filter((u): u is string => !!u);
        touchRemoteCache(entry, urls).catch(reportAsyncError);
      }
      const built = fieldMapFromManifest(manifest, entry.basePath, { buildings, water });
      if (!fallback || fallback.id !== built.id) return built;
      // Preserve hand-crafted fields not yet in place.json (taxiways, aprons, anchors).
      const extraPaving = fallback.structures.filter((s) => s.kind === 'taxiway' || s.kind === 'apron');
      return {
        ...built,
        ...(fallback.anchors ? { anchors: fallback.anchors } : {}),
        structures: extraPaving.length ? [...built.structures, ...extraPaving] : built.structures,
      };
    })().catch((err) => {
      loadedCache.delete(key);
      throw err;
    });
    loadedCache.set(key, pending);
  }
  return pending;
}

const decorated = new WeakMap<FieldMap, FieldMap>();

/**
 * Resolves a map id to a FieldMap, preferring a place.json entry from the catalog when present
 * and falling back to the built-in MAPS list if unavailable or if loading fails.
 */
export async function resolveMap(id: string | undefined, catalog: readonly ResolvedPlaceEntry[]): Promise<FieldMap> {
  const base = await resolveBase(id, catalog);
  const cached = decorated.get(base);
  if (cached) return cached;
  const objects = await mapScenery(base.id).catch((error: unknown) => {
    reportMissing(`scenery ${base.id}`, error);
    return undefined;
  });
  if (!objects) return base;
  const field = { ...base, objects };
  decorated.set(base, field);
  return field;
}

async function resolveBase(
  id: string | undefined,
  catalog: readonly ResolvedPlaceEntry[],
): Promise<FieldMap> {
  const targetId = id ?? MAPS[0].id;
  const builtin = MAPS.find((m) => m.id === targetId);
  const entry = catalog.find((p) => p.slug === targetId);
  if (entry) {
    try {
      return await loadPlaceMap(entry, builtin);
    } catch (err) {
      // Its built-in map, or the default one, is flown instead.
      reportError({ level: 'error', code: 'place_load', message: describeError(err), source: entry.slug });
    }
  }
  if (builtin) return builtin;
  const basic = getBasicAirport(targetId);
  if (basic) return fieldMapFromAirport(basic);
  return findMap(id);
}
