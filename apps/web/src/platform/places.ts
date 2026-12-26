// Loads built places (place.json manifests and their data files) into FieldMaps.
// Bundled places live under public/places/index.json; remote/dev places are merged in later.
import { mapScenery } from './courseContent';
import { SHOW_DRAFTS } from './devFeatures';
import { describeError, reportAsyncError, reportMissing } from './errors';
import { fetchAnswer } from './fetchAnswer';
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
import { PLACE_SEARCH, searchWords, type FoundPlace } from '@f-light/core/placeSearch';
import { packSet, type PackList } from '@f-light/core/packList';
import { packOf } from '@f-light/core/tilePacks';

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
/** Maps not published yet too: a benchmark names the map it measures. */
const drafts = SHOW_DRAFTS || benchMap;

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
function rememberBasicAirport(spec: BasicAirportSpec): void {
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

const API: string | undefined = import.meta.env.VITE_API_URL;
/** An answer of the API's place search; undefined: it is not reached, or this build has none. */
async function askPlaces<T>(path: string): Promise<T | undefined> {
  if (!API) return undefined;
  try {
    const res = await fetch(`${API}/v1/places${path}`, { signal: AbortSignal.timeout(10_000) });
    return res.ok ? await res.json() as T : undefined;
  } catch {
    return undefined;
  }
}

/** The world's airports that match best, as the API finds them; undefined: it could not be asked. */
export async function searchWorldAirports(query: string): Promise<FoundPlace[] | undefined> {
  const words = searchWords(query);
  if (words.join('').length < PLACE_SEARCH.minLength) return [];
  return (await askPlaces<{ places: FoundPlace[] }>(`?q=${encodeURIComponent(words.join(' '))}`))?.places;
}

/** Fetches what it takes to fly to an airport that was found, and remembers it; false: neither here nor to be had. */
export async function fetchBasicAirport(slug: string): Promise<boolean> {
  const spec = await askPlaces<BasicAirportSpec>(`/airport/${encodeURIComponent(slug)}`) ?? getBasicAirport(slug);
  if (spec) rememberBasicAirport(spec);
  return !!spec;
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
/** The places server's distant scenery: its newest set (packs/8) and which set each pack is in; no list: a server that
 *  makes each tile it is asked for (geodata). Kept, so the scenery here is found offline. */
let remoteTiles: { folder: string; list?: PackList } = { folder: 'tiles' };
try { remoteTiles = JSON.parse(localStorage.getItem(TILES_KEY) ?? 'null') ?? remoteTiles; } catch { /* not allowed */ }
async function setTiles(folder = 'tiles') {
  if (folder === remoteTiles.folder && (remoteTiles.list || !folder.startsWith('packs/'))) return;
  let list: PackList | undefined;
  if (folder.startsWith('packs/')) {
    const res = await fetchAnswer(resolveUrlPath(PLACES_BASE_URL, `${folder}.json`));
    if (!res.ok) throw new Error(`${res.status} ${folder}.json`);
    list = await res.json() as PackList;
  }
  remoteTiles = { folder, list };
  try { localStorage.setItem(TILES_KEY, JSON.stringify(remoteTiles)); } catch { /* full or not allowed */ }
}
let tilesKnown: Promise<void> = Promise.resolve();
/** Where the places server has a tile (path: kind/z/x/y with its extension), alone or in a pack; undefined: it does not. */
export async function remoteTileAt(path: string): Promise<{ url: string; packed: boolean } | undefined> {
  if (!PLACES_BASE_URL) return undefined;
  await tilesKnown;
  const { folder, list } = remoteTiles;
  if (!list) return { url: resolveUrlPath(PLACES_BASE_URL, `${folder}/${path}`), packed: false };
  const pack = packOf(path), set = packSet(list, pack);
  return set ? { url: resolveUrlPath(PLACES_BASE_URL, `packs/${set}/${pack}`), packed: true } : undefined;
}

/** Fetches a PlaceIndex JSON and resolves each entry's manifestUrl and basePath. */
export async function fetchPlaceIndex(
  indexUrl: string,
  origin: 'bundled' | 'remote',
): Promise<ResolvedPlaceEntry[]> {
  try {
    const res = await fetchAnswer(indexUrl, { cache: 'no-cache' }); // asked each time: a release shows at once
    if (!res.ok) throw new Error(`${res.status} ${indexUrl}`);
    const index = (await res.json()) as PlaceIndex;
    if (index.schema !== INDEX_SCHEMA || !Array.isArray(index.places)) throw new Error(`Not a place index: ${indexUrl}`);
    if (origin === 'remote') tilesKnown = setTiles(index.tiles).catch(() => {}); // not reached: those known from before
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
 * Unshippable remote drafts only where this build shows drafts (devFeatures.ts), and in a benchmark of a map.
 */
export function loadPlaceCatalog(): PlaceCatalog {
  const bundledP = loadBundledPlaceIndex();
  // Places not published yet too, where this build shows them: geodata lists them with ?drafts.
  const remoteP = PLACES_BASE_URL
    ? fetchPlaceIndex(resolveUrlPath(PLACES_BASE_URL, drafts ? 'index.json?drafts' : 'index.json'), 'remote')
    : Promise.resolve<ResolvedPlaceEntry[]>([]);
  // Those kept for offline are there without a connection too. Online, the server's newer version wins.
  const kept = PLACES_BASE_URL && !import.meta.env.DEV ? storedPlaces.value.filter((p) => p.kept).map((p) => p.entry) : [];
  const merged = async (remote: ResolvedPlaceEntry[] | Promise<ResolvedPlaceEntry[]>) =>
    mergePlaceCatalog(await bundledP, [...kept, ...await remote], { allowUnshippable: drafts });
  return { all: merged(remoteP), here: merged([]), patience: new Promise((over) => { setTimeout(over, PATIENCE_MS); }) };
}

/** How long a flight to a place that is here waits to hear of a newer version of it, from when the list was asked for, ms. */
const PATIENCE_MS = 3000;
/** all: once the server said what it has, or is given up; here: those that need no server. */
export interface PlaceCatalog { all: Promise<ResolvedPlaceEntry[]>; here: Promise<ResolvedPlaceEntry[]>; patience: Promise<void> }
/** The places to look for this map in. One that is here is not held up by a server that is slow or gone. */
export async function catalogFor(id: string | undefined, { all, here, patience }: PlaceCatalog): Promise<ResolvedPlaceEntry[]> {
  const known = await Promise.race([all, patience]);
  if (known) return known;
  const target = id ?? MAPS[0].id, mine = await here;
  return mine.some((p) => p.slug === target) || MAPS.some((m) => m.id === target) || getBasicAirport(target) ? mine : all;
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
