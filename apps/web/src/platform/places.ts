// Loads built places (place.json manifests and their data files) into FieldMaps.
// Bundled places live under public/places/index.json; remote/dev places are merged in later.
import { API } from './api';
import { mapScenery } from './courseContent';
import { SHOW_DRAFTS } from './devFeatures';
import { describeError, reportMissing } from './errors';
import { fetchAnswer } from './fetchAnswer';
import { keptMaps } from './keptMaps';
import { askPlace, fetchWith, NoAnswer, placesLost, storedToList, usePlace } from './placeFiles';
import { placesBase } from './placesBase';
import { tellSavedTrouble } from './savedTrouble';
import { reportError } from './telemetry';
import { withDoors, type BuildingRow } from '@f-light/core/buildings';
import { decodeStreets } from '@f-light/core/streetFile';
import type { FieldMap, WaterGrid } from '@f-light/core/map';
import {  MAPS } from '@f-light/core/maps';
import {
  fieldMapFromAirport, fieldMapFromManifest, INDEX_SCHEMA, mergePlaceCatalog,
  PLACE_SCHEMA, placeDataFiles, withPreviews,
  type BasicAirportSpec, type PlaceIndex, type PlaceIndexEntry, type PlaceManifest,
} from '@f-light/core/place';
import { PLACE_SEARCH, searchWords, type FoundPlace } from '@f-light/core/placeSearch';
import { packSet, type PackList } from '@f-light/core/packList';
import { packOf } from '@f-light/core/tilePacks';

/**
 * Base URL for remote/online places and OTA updates to bundled places.
 * In dev, preview and a played pnpm bench --serve build, the Vite proxy ('places-dev' -> local apps/tools/geodata on
 * :8790; preview sets it in vite.config.ts, --serve in e2e/bench.ts). In prod, set VITE_PLACES_BASE_URL to the R2 /
 * CDN URL once hosted. Read whole (import.meta.env.VITE_…), so vite.config.ts's define can replace it.
 */
export const PLACES_BASE_URL: string = placesBase(import.meta.env.VITE_PLACES_BASE_URL, import.meta.env.MODE, import.meta.env.DEV, location.search);
/** A benchmark of a map (dev/bench.ts). */
const benchMap = import.meta.env.MODE === 'bench' && new URLSearchParams(location.search).has('map');
/** Maps not published yet too: a benchmark names the map it measures. */
const drafts = SHOW_DRAFTS || benchMap;

if (placesLost) tellSavedTrouble('damaged', 'places_load', 'the list of stored places');

const BASIC_AIRPORTS_KEY = 'f-light:basic-airports:v1';
const basicAirports = new Map<string, BasicAirportSpec>();

/** A broken one is left out: the server is asked for it again. */
function isUsable(item: BasicAirportSpec | null): item is BasicAirportSpec {
  if (!item || ![item.slug, item.code, item.name].every((text) => typeof text === 'string' && text) || ![item.lat, item.lon, item.elevation_m].every(Number.isFinite) || !Array.isArray(item.runways)) return false;
  try {
    const { structures, start } = fieldMapFromAirport(item);
    return start.every(Number.isFinite) && structures.every((s) => [s.x, s.z, s.width, s.length, s.heading ?? 0].every(Number.isFinite));
  } catch {
    return false;
  }
}

function loadStoredBasicAirports(): void {
  if (basicAirports.size) return;
  try {
    const raw = localStorage.getItem(BASIC_AIRPORTS_KEY);
    if (!raw) return;
    for (const item of JSON.parse(raw) as BasicAirportSpec[]) if (isUsable(item)) basicAirports.set(item.slug, item);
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
  /** Its picture in the list of maps. */
  previewUrl?: string;
  /** Where this entry came from. */
  origin: 'bundled' | 'remote';
  /** Not released: from the list only test builds read. */
  draft?: boolean;
}

import { dirnameUrl, resolveUrlPath } from './urlPath';

export { dirnameUrl, resolveUrlPath };

/** An object kept on this device; undefined: none, or what is there is no object, or the browser does not allow it. */
function keptObject<T extends object>(key: string): Partial<T> | undefined {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return kept && typeof kept === 'object' ? kept : undefined;
  } catch { return undefined; }
}

const TILES_KEY = 'f-light:places:tiles';
/** The places server's distant scenery: its newest set (packs/8) and which set each pack is in; no list: a server that
 *  makes each tile it is asked for (geodata). Kept, so the scenery here is found offline. */
let remoteTiles: { folder: string; list?: PackList } = { folder: 'tiles' };
const keptTiles = keptObject<typeof remoteTiles>(TILES_KEY);
if (typeof keptTiles?.folder === 'string' && (!keptTiles.list || typeof keptTiles.list === 'object')) remoteTiles = keptTiles as typeof remoteTiles;
async function fetchTiles(folder: string, ask = (url: string) => fetchAnswer(url)): Promise<typeof remoteTiles> {
  if (!folder.startsWith('packs/')) return { folder };
  const res = await ask(resolveUrlPath(PLACES_BASE_URL, `${folder}.json`));
  if (!res.ok) throw new Error(`${res.status} ${folder}.json`);
  return { folder, list: await res.json() as PackList };
}
async function setTiles(folder = 'tiles') {
  if (folder === remoteTiles.folder && (remoteTiles.list || !folder.startsWith('packs/'))) return;
  remoteTiles = await fetchTiles(folder);
  try { localStorage.setItem(TILES_KEY, JSON.stringify(remoteTiles)); } catch { /* full or not allowed */ }
}
let tilesKnown: Promise<void> = Promise.resolve();
/** Where a map's distant scenery is, when it is a draft: the released list does not name it. undefined in it: that list. */
export type TileSource = Promise<typeof remoteTiles | undefined>;
export async function tilesOf(entry: ResolvedPlaceEntry | undefined): TileSource {
  return entry?.tiles ? fetchTiles(entry.tiles, (url) => fetchWith(entry, url)).catch(() => undefined) : undefined;
}
let flownTiles: TileSource = Promise.resolve(undefined);
/** The scenery asked for from now on is this map's. */
export function setTilesFor(entry: ResolvedPlaceEntry | undefined): void {
  flownTiles = tilesOf(entry);
}
/** The folder a map's distant scenery is in, and the list of its packs. */
export async function tileFolder(of: TileSource): Promise<typeof remoteTiles> {
  await tilesKnown;
  return await of ?? remoteTiles;
}
/** Where the places server has a tile (path: kind/z/x/y with its extension), alone or in a pack; undefined: it does not. of: a map other than the flown one. */
export async function remoteTileAt(path: string, of: TileSource = flownTiles): Promise<{ url: string; packed: boolean } | undefined> {
  if (!PLACES_BASE_URL) return undefined;
  const { folder, list } = await tileFolder(of);
  if (!list) return { url: resolveUrlPath(PLACES_BASE_URL, `${folder}/${path}`), packed: false };
  const pack = packOf(path), set = packSet(list, pack);
  return set ? { url: resolveUrlPath(PLACES_BASE_URL, `packs/${set}/${pack}`), packed: true } : undefined;
}

/** The places server did not say what it has, the last time it was asked. */
let away = false;
export const placesAway = () => away;
const NAMES_KEY = 'f-light:places:names';
let names: Partial<Record<string, string>> = Object.fromEntries(Object.entries(keptObject<Record<string, unknown>>(NAMES_KEY) ?? {}).filter((of): of is [string, string] => typeof of[1] === 'string'));
/** The name of a place the server had when it last answered. */
export const placeNameOf = (slug: string): string | undefined => names[slug];
function rememberNames(places: readonly PlaceIndexEntry[]) {
  names = { ...names, ...Object.fromEntries(places.map((p) => [p.slug, p.name])) };
  try { localStorage.setItem(NAMES_KEY, JSON.stringify(names)); } catch { /* full or not allowed */ }
}

/** Fetches a PlaceIndex JSON and resolves each entry's manifestUrl and basePath. ms: how long its answer is waited for. */
async function readPlaceIndex(indexUrl: string, origin: ResolvedPlaceEntry['origin'], ms?: number) {
  const res = await fetchAnswer(indexUrl, { cache: 'no-cache' }, ms); // asked each time: a release shows at once
  if (!res.ok) throw new Error(`${res.status} ${indexUrl}`);
  const index = (await res.json()) as PlaceIndex;
  if (index.schema !== INDEX_SCHEMA || !Array.isArray(index.places)) throw new Error(`Not a place index: ${indexUrl}`);
  if (origin === 'remote') rememberNames(index.places);
  const indexDir = dirnameUrl(indexUrl);
  const places = index.places.map((entry): ResolvedPlaceEntry => {
    const manifestUrl = resolveUrlPath(indexDir, entry.path);
    return {
      ...entry,
      manifestUrl,
      basePath: dirnameUrl(manifestUrl),
      ...(entry.preview && { previewUrl: resolveUrlPath(indexDir, entry.preview) }),
      origin,
    };
  });
  return { places, tiles: index.tiles };
}

/** The places in an index; none when it cannot be had. */
export async function fetchPlaceIndex(
  indexUrl: string,
  origin: 'bundled' | 'remote',
  ms?: number,
): Promise<ResolvedPlaceEntry[]> {
  try {
    const { places, tiles } = await readPlaceIndex(indexUrl, origin, ms);
    if (origin === 'remote') {
      away = false;
      tilesKnown = setTiles(tiles).catch(() => {}); // not reached: those known from before
    }
    return places;
  } catch (err) {
    // The remote one is often away (offline, or no geodata server); the game's own never should be.
    if (origin === 'remote') away = true;
    else reportError({ level: 'error', code: 'place_index', message: describeError(err) });
    return [];
  }
}

/** Loads the bundled places catalog from public/places/index.json. */
export function loadBundledPlaceIndex(): Promise<ResolvedPlaceEntry[]> {
  return fetchPlaceIndex('places/index.json', 'bundled');
}

/** The maps that are not released (drafts.json, beside the index). Most servers have none; the released ones, once here, do not wait long for it. */
async function fetchDrafts(released: Promise<unknown>, ms?: number): Promise<ResolvedPlaceEntry[]> {
  const asked = readPlaceIndex(resolveUrlPath(PLACES_BASE_URL, 'drafts.json'), 'remote', ms)
    .then(({ places }) => places.map((p) => ({ ...p, draft: true })), () => []);
  await released;
  return Promise.race([asked, new Promise<[]>((over) => { setTimeout(over, PATIENCE_MS, []); })]);
}

/**
 * Loads and merges bundled places with remote/dev places (from PLACES_BASE_URL/index.json).
 * Remote entries override bundled ones when remote.version > bundled.version.
 * Maps that are not released only where this build shows drafts (devFeatures.ts), and in a benchmark of a map.
 * ms: how long the server is waited for.
 */
export function loadPlaceCatalog(ms?: number): PlaceCatalog {
  const bundledP = loadBundledPlaceIndex();
  const remoteP = PLACES_BASE_URL
    ? fetchPlaceIndex(resolveUrlPath(PLACES_BASE_URL, 'index.json'), 'remote', ms)
    : Promise.resolve<ResolvedPlaceEntry[]>([]);
  return { all: merged(bundledP, remoteP, PLACES_BASE_URL && drafts ? fetchDrafts(remoteP, ms) : []), here: merged(bundledP, []), patience: new Promise((over) => { setTimeout(over, PATIENCE_MS); }) };
}

/** What is packed, what is stored whole, and what the server has; a newer version wins, and a draft stands in for the released one. Of a packed place the packed picture: it needs no connection. */
async function merged(bundled: Promise<ResolvedPlaceEntry[]>, remote: ResolvedPlaceEntry[] | Promise<ResolvedPlaceEntry[]>,
  unreleased: ResolvedPlaceEntry[] | Promise<ResolvedPlaceEntry[]> = []) {
  const released = await remote, own = await unreleased;
  const listed = [...own, ...released.filter((p) => !own.some((d) => d.slug === p.slug))];
  // Of the same version the server's entry counts: a draft that is kept here may be released since.
  const stored = PLACES_BASE_URL && !import.meta.env.DEV ? storedToList(!!released.length).filter((p) => drafts || !p.draft) : [];
  const packed = await bundled;
  return withPreviews(mergePlaceCatalog(packed, [...listed, ...stored], { allowUnshippable: drafts }), packed, listed, stored);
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
  const res = await askPlace(url);
  return res.ok ? read(res) : undefined;
}
const fetchPlaceJson = <T>(url: string) => fetchPlace(url, (res) => res.json() as Promise<T>);

/** The addresses of photos below: each keeps its photo in memory until it is let go. */
const photos = keptMaps.store<string>((address) => { URL.revokeObjectURL(address); });
/** The place's photos, as local addresses: the graphics engine loads its own images, past the kept files. */
async function localPhotos(map: FieldMap): Promise<FieldMap> {
  if (!map.imagery) return map;
  const imagery = await Promise.all(map.imagery.map(async (image) => {
    const response = await askPlace(image.file);
    if (!response.ok) return image;
    const file = URL.createObjectURL(await response.blob());
    photos.set(map.id, file, file);
    return { ...image, file };
  }));
  return { ...map, imagery };
}

const loadedCache = keptMaps.store<Promise<FieldMap>>();

/** Forgets a loaded place, to load it anew (the preview's reload). */
export const clearPlaceCache = (slug: string) => { loadedCache.drop(slug); };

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
      if (stored) await usePlace(entry);
      const manifest = await fetchPlaceJson<PlaceManifest>(entry.manifestUrl);
      if (!manifest) throw new Error(`Failed loading ${entry.manifestUrl}`);
      if (manifest.schema !== PLACE_SCHEMA) {
        throw new Error(`${manifest.id}: unsupported place schema ${manifest.schema}`);
      }
      const files = placeDataFiles(manifest);
      /** Without a file its server lacks the place is flown all the same, and loaded anew the next time; not when there is no connection. */
      const data = async <T>(file: string | undefined, decode = (res: Response) => res.json() as Promise<T>): Promise<T | undefined> => {
        const url = file && resolveUrlPath(entry.basePath, file);
        if (!url) return undefined;
        try {
          const read = await fetchPlace(url, decode);
          if (read !== undefined) return read;
          throw new Error(`Failed loading ${url}`);
        } catch (err) {
          if (err instanceof NoAnswer) throw err;
          reportMissing(url, err);
          loadedCache.delete(key);
          return undefined;
        }
      };
      const [buildings, water, streets] = await Promise.all([
        data<BuildingRow[]>(files.buildings), data<WaterGrid>(files.water),
        data(files.streets, async (res) => decodeStreets(await res.arrayBuffer())),
        stored && manifest.terrain ? askPlace(resolveUrlPath(entry.basePath, manifest.terrain.file)) : undefined, // here when the ground is made (field.ts)
      ]);
      const plain = fieldMapFromManifest(manifest, entry.basePath, { buildings, water, streets });
      const built = stored ? await localPhotos(plain) : plain;
      if (!fallback || fallback.id !== built.id) return withDoors(built);
      // Preserve hand-crafted fields not yet in place.json (taxiways, aprons, anchors).
      const extraPaving = fallback.structures.filter((s) => s.kind === 'taxiway' || s.kind === 'apron');
      return withDoors({
        ...built,
        ...(fallback.anchors ? { anchors: fallback.anchors } : {}),
        structures: extraPaving.length ? [...built.structures, ...extraPaving] : built.structures,
      }); // now, with all the paving there is
    })().catch((err: unknown) => {
      loadedCache.delete(key);
      throw err;
    });
    loadedCache.set(entry.slug, key, pending);
  }
  return pending;
}

const decorated = new WeakMap<FieldMap, FieldMap>();

/** A map that cannot be flown now. away: it is not here, and its server cannot be reached; else there is none by that name, or it is broken. */
export class NoPlace extends Error {
  readonly slug: string;
  readonly away: boolean;
  constructor(slug: string, away: boolean, cause?: unknown) {
    super(`${slug}: ${away ? 'not here, and its server gives no answer' : 'no such place'}`, { cause });
    this.slug = slug;
    this.away = away;
  }
}

/**
 * Resolves a map id to a FieldMap: its place in the catalog, else another version of it that is here, else the
 * built-in map or the basic airport of that name. Throws NoPlace when there is none.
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
  const load = async (entry: ResolvedPlaceEntry) => {
    try {
      return await loadPlaceMap(entry, builtin);
    } catch (err) {
      failure = err;
      if (!(err instanceof NoAnswer)) reportError({ level: 'error', code: 'place_load', message: describeError(err), source: entry.slug });
      return undefined;
    }
  };
  let failure: unknown;
  const entry = catalog.find((p) => p.slug === targetId), map = entry && await load(entry);
  if (map) return map;
  if (entry?.origin === 'remote') {
    const other = (await merged(loadBundledPlaceIndex(), [])).find((p) => p.slug === targetId && p.version !== entry.version);
    const older = other && await load(other);
    if (older) return older;
  }
  if (builtin) return builtin;
  const basic = entry ? undefined : getBasicAirport(targetId);
  if (basic) return fieldMapFromAirport(basic);
  throw new NoPlace(targetId, failure ? failure instanceof NoAnswer : away, failure);
}
