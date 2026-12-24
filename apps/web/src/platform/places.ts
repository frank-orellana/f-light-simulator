// Loads built places (place.json manifests and their data files) into FieldMaps.
// Bundled places live under public/places/index.json; remote/dev places are merged in later.
import { mapScenery } from './courseContent';
import { describeError, reportAsyncError, reportMissing } from './errors';
import { placeFetch, storedPlaces, usePlace } from './placeFiles';
import { reportError } from './telemetry';
import type { BuildingRow } from '@f-light/core/buildings';
import { decodeStreets } from '@f-light/core/streetFile';
import type { FieldMap, WaterGrid } from '@f-light/core/map';
import { findMap, MAPS } from '@f-light/core/maps';
import {
  fieldMapFromAirport, fieldMapFromManifest, INDEX_SCHEMA, mergePlaceCatalog,
  PLACE_SCHEMA, placeDataFiles,
  type BasicAirportSpec, type PlaceIndex, type PlaceIndexEntry, type PlaceManifest,
} from '@f-light/core/place';

/**
 * Base URL for remote/online places and OTA updates to bundled places.
 * In dev and preview, the Vite proxy ('places-dev' -> local apps/tools/geodata on :8790; preview
 * sets it in vite.config.ts). In prod, set VITE_PLACES_BASE_URL to the R2 / CDN URL once hosted.
 * Read whole (import.meta.env.VITE_…), so vite.config.ts's define can replace it.
 */
const base = import.meta.env.VITE_PLACES_BASE_URL;
/** A benchmark of a map with streamed scenery (dev/bench.ts): the bench build has none otherwise, to be the same everywhere. */
const benchMap = import.meta.env.MODE === 'bench' && new URLSearchParams(location.search).has('map');
export const PLACES_BASE_URL: string =
  (typeof base === 'string' ? base.trim() : undefined)
  ?? (import.meta.env.DEV || benchMap ? 'places-dev' : '');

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

const TILES_KEY = 'f-light:places:tiles';
/** The places server's folder of distant scenery, from its index; kept, so the tiles here are found offline. */
let tilesFolder = 'tiles';
try { tilesFolder = localStorage.getItem(TILES_KEY) ?? tilesFolder; } catch { /* not allowed */ }
function setTilesFolder(folder = 'tiles') {
  tilesFolder = folder;
  try { localStorage.setItem(TILES_KEY, folder); } catch { /* full or not allowed */ }
}
/** A tile of the places server: path is kind/z/x/y with its extension. */
export const remoteTileUrl = (path: string) => resolveUrlPath(PLACES_BASE_URL, `${tilesFolder}/${path}`);

/** Fetches a PlaceIndex JSON and resolves each entry's manifestUrl and basePath. */
export async function fetchPlaceIndex(
  indexUrl: string,
  origin: 'bundled' | 'remote',
): Promise<ResolvedPlaceEntry[]> {
  try {
    const res = await fetch(indexUrl, { cache: 'no-cache' }); // asked each time: a release shows at once
    if (!res.ok) throw new Error(`${res.status} ${indexUrl}`);
    const index = (await res.json()) as PlaceIndex;
    if (index.schema !== INDEX_SCHEMA || !Array.isArray(index.places)) throw new Error(`Not a place index: ${indexUrl}`);
    if (origin === 'remote') setTilesFolder(index.tiles);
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
  // Those kept for offline are there without a connection too. Online, the server's newer version wins.
  const kept = PLACES_BASE_URL && !import.meta.env.DEV ? storedPlaces.value.filter((p) => p.kept).map((p) => p.entry) : [];
  return mergePlaceCatalog(bundled, [...kept, ...remote], { allowUnshippable: import.meta.env.DEV });
}

/** Fetches a JSON file; undefined when there is none. */
async function fetchPlace<T>(url: string, read: (res: Response) => Promise<T>): Promise<T | undefined> {
  const res = await placeFetch(url);
  return res.ok ? read(res) : undefined;
}
const fetchPlaceJson = <T>(url: string) => fetchPlace(url, (res) => res.json() as Promise<T>);

/** The place's photos, as local addresses: the graphics engine loads its own images, past the kept files. */
async function localPhotos(map: FieldMap): Promise<FieldMap> {
  if (!map.imagery) return map;
  const imagery = await Promise.all(map.imagery.map(async (image) => {
    const response = await placeFetch(image.file).catch(() => undefined);
    return response?.ok ? { ...image, file: URL.createObjectURL(await response.blob()) } : image;
  }));
  return { ...map, imagery };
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
 * Loads a place's place.json, its buildings, water and streets, and builds a FieldMap.
 * If a built-in fallback map exists for the same id, preserves fields not yet represented
 * in place.json (anchors, hand-traced taxiways/aprons).
 */
export function loadPlaceMap(entry: ResolvedPlaceEntry, fallback?: FieldMap): Promise<FieldMap> {
  const key = `${entry.slug}@${entry.version}:${entry.manifestUrl}`;
  let pending = loadedCache.get(key);
  if (!pending) {
    pending = (async () => {
      const stored = entry.origin === 'remote' && !import.meta.env.DEV;
      if (stored) await usePlace(entry).catch(reportAsyncError);
      const manifest = await fetchPlaceJson<PlaceManifest>(entry.manifestUrl);
      if (!manifest) throw new Error(`Failed loading ${entry.manifestUrl}`);
      if (manifest.schema !== PLACE_SCHEMA) {
        throw new Error(`${manifest.id}: unsupported place schema ${manifest.schema}`);
      }
      const files = placeDataFiles(manifest);
      /** Without one of its files the place is flown all the same, and loaded anew the next time. */
      const data = async <T>(file: string | undefined, decode = (res: Response) => res.json() as Promise<T>): Promise<T | undefined> => {
        const url = file && resolveUrlPath(entry.basePath, file);
        if (!url) return undefined;
        try {
          const read = await fetchPlace(url, decode);
          if (read !== undefined) return read;
          throw new Error(`Failed loading ${url}`);
        } catch (err) {
          reportMissing(url, err);
          loadedCache.delete(key);
          return undefined;
        }
      };
      const [buildings, water, streets] = await Promise.all([
        data<BuildingRow[]>(files.buildings), data<WaterGrid>(files.water),
        data(files.streets, async (res) => decodeStreets(await res.arrayBuffer())),
      ]);
      const plain = fieldMapFromManifest(manifest, entry.basePath, { buildings, water, streets });
      const built = stored ? await localPhotos(plain) : plain;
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
