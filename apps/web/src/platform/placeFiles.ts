// The files of places from the places server, kept in the browser. Each version of a place has a
// cache of its own, so that an update never mixes two of them. A flown place is fetched whole, the rest of it once
// the flight runs, and stays until space runs out; one the player keeps for offline is never dropped for that.
import { shallowRef } from 'vue';
import { PLACE_CACHE_BUDGET_BYTES, selectCacheEvictions, type PlaceManifest } from '@f-light/core/place';
import type { ResolvedPlaceEntry } from './places';
import { countKept, fetching } from './downloads.ts';
import { fetchAnswer } from './fetchAnswer.ts';
import { NoAnswer, wholeAnswer } from './flowing.ts';
import { cacheKey, resolveUrlPath } from './urlPath.ts';

export interface StoredPlace {
  entry: ResolvedPlaceEntry;
  lastUsed: number;
  /** Every file is here, for flights without a connection. One that is kept always is. */
  whole?: boolean;
  /** Stays when space runs out. */
  kept: boolean;
}
/** Every file of it is here. */
export const isWhole = (p: StoredPlace) => p.kept || !!p.whole;
export { NoAnswer };
/** For what a flight waits for: its answer has to start soon, and its data has to keep coming. */
const fetchSoon = async (url: string) => wholeAnswer(url, await fetchAnswer(url));

const META_KEY = 'f-light:places:v2';
const PREFIX = 'f-light-place:';
/** Files fetched at once when a place is kept. */
const AT_ONCE = 6;
const keyOf = ({ slug, version }: Pick<ResolvedPlaceEntry, 'slug' | 'version'>) => `${slug}@${version}`;
const cacheOf = (entry: ResolvedPlaceEntry) => PREFIX + keyOf(entry);
export { cacheOf as placeCacheOf };
const canStore = () => typeof caches !== 'undefined';

/** A place of the list as it was written: it lasts for years, and may be broken. */
function readPlace(saved: StoredPlace | null): StoredPlace | undefined {
  const entry = saved?.entry;
  if (!entry || ![entry.slug, entry.name, entry.manifestUrl, entry.basePath].every((text) => typeof text === 'string' && text)) return undefined;
  if (![entry.version, entry.bytes, entry.lat ?? 0, entry.lon ?? 0].every(Number.isFinite)) return undefined;
  return { entry, lastUsed: Number.isFinite(saved.lastUsed) ? saved.lastUsed : 0, whole: saved.whole === true, kept: saved.kept === true };
}
/** lost: some of the list was broken, and is left out. */
function readStored(): { places: StoredPlace[]; lost: boolean } {
  let text: string | null = null;
  try { text = localStorage.getItem(META_KEY); } catch { /* not allowed */ }
  if (text === null) return { places: [], lost: false };
  try {
    const list = JSON.parse(text) as (StoredPlace | null)[], places = Array.isArray(list) ? list.map(readPlace).filter((p) => p !== undefined) : [];
    return { places, lost: !Array.isArray(list) || places.length < list.length };
  } catch {
    return { places: [], lost: true };
  }
}
const read = readStored();
/** Some of the list of them was broken when the game started. */
export const placesLost = read.lost;
/** The places with files here, the last flown first. */
export const storedPlaces = shallowRef<readonly StoredPlace[]>(read.places);
function store(list: StoredPlace[]) {
  storedPlaces.value = list.sort((a, b) => b.lastUsed - a.lastUsed);
  try {
    localStorage.setItem(META_KEY, JSON.stringify(list));
  } catch { /* full or not allowed: the files are only not found again */ }
}
if (placesLost) store(read.places); // whole again: said once
const others = (entry: ResolvedPlaceEntry) => storedPlaces.value.filter((p) => keyOf(p.entry) !== keyOf(entry));
export const isKept = (slug: string) => storedPlaces.value.some((p) => p.kept && p.entry.slug === slug);
export const isHere = (slug: string) => storedPlaces.value.some((p) => isWhole(p) && p.entry.slug === slug);

/**
 * The stored places to list beside the server's. Those kept always; one only flown when the server gives no list
 * (answered: false): else that says which there are, and in which version.
 */
export const storedToList = (answered: boolean) => storedPlaces.value.filter((p) => p.kept || (isWhole(p) && !answered)).map((p) => p.entry);

/** Which cache the files under a folder go in: the places used since the page opened. */
const served = new Map<string, string>();
/** Files of places being fetched for a flight. */
let onTheWay = 0;

/**
 * A place's file: from its cache, else fetched and kept there. Other files, such as the game's own, are only fetched.
 * forLater: not for the flight, but to have the place whole (telemetry).
 */
export async function placeFetch(url: string, forLater = false): Promise<Response> {
  const base = [...served.keys()].find((b) => url.startsWith(b));
  if (!base) return fetchSoon(url);
  const cache = await caches.open(served.get(base)!).catch(() => undefined);
  const hit = await cache?.match(cacheKey(url)).catch(() => undefined);
  if (hit) {
    if (!forLater) countKept(url, hit);
    return hit;
  }
  fetching(url, forLater);
  onTheWay++;
  try {
    const response = await fetchSoon(url);
    // A server without the file may answer with a page.
    if (response.ok && !response.headers.get('content-type')?.includes('text/html')) {
      await cache?.put(cacheKey(url), response.clone()).catch(() => undefined);
    }
    return response;
  } finally { onTheWay--; }
}

/** placeFetch, which says when it is the connection that fails (5xx: a proxy, or the desktop app, that reaches no server). */
export async function askPlace(url: string): Promise<Response> {
  const response = await placeFetch(url).catch((cause: unknown) => { throw new NoAnswer(url, { cause }); });
  if (response.status >= 500) throw new NoAnswer(`${response.status} ${url}`);
  return response;
}

/** Drops a version of a place and its files. */
async function drop(entry: ResolvedPlaceEntry) {
  store(others(entry));
  if (served.get(entry.basePath + '/') === cacheOf(entry)) served.delete(entry.basePath + '/');
  await caches.delete(cacheOf(entry)).catch(() => false);
}

/**
 * A place is about to be flown: its files are kept from now on, and what makes room for them goes,
 * the longest unused first. An old version that is whole goes once the new one is (finishPlace).
 * Throws when its first file cannot be had: nothing is then changed.
 */
export async function usePlace(entry: ResolvedPlaceEntry): Promise<void> {
  if (!canStore()) return;
  served.set(entry.basePath + '/', cacheOf(entry));
  await askPlace(entry.manifestUrl);
  const known = storedPlaces.value.find((p) => keyOf(p.entry) === keyOf(entry));
  const older = storedPlaces.value.filter((p) => p.entry.slug === entry.slug && p !== known);
  store([...others(entry), { entry, lastUsed: Date.now(), whole: known?.whole, kept: !!known?.kept }]);
  for (const old of older) if (!isWhole(old)) await drop(old.entry);
  const rows = storedPlaces.value.map((p) => ({ slug: keyOf(p.entry), bytes: p.entry.bytes, lastUsed: p.lastUsed, pinned: p.kept }));
  const gone = new Set(selectCacheEvictions(rows, PLACE_CACHE_BUDGET_BYTES));
  gone.delete(keyOf(entry));
  for (const p of storedPlaces.value.filter((x) => gone.has(keyOf(x.entry)))) await drop(p.entry);
}

async function matches(bytes: ArrayBuffer, sha256: string) {
  if (!globalThis.crypto?.subtle) return true; // over plain http, in development
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') === sha256;
}

/**
 * Fetches every file a place has that is not here, and checks each. turn: awaited before each file, one at a time.
 * Throws when a file is missing or broken; the files that came stay for the next try.
 */
async function fetchWhole(entry: ResolvedPlaceEntry, { progress, turn }: { progress?: (part: number) => void; turn?: () => Promise<void> }): Promise<void> {
  if (!canStore()) throw new Error('no cache');
  served.set(entry.basePath + '/', cacheOf(entry));
  await turn?.();
  const manifest = await (await placeFetch(entry.manifestUrl, true)).json() as PlaceManifest;
  if (manifest.version !== entry.version) {
    await (await caches.open(cacheOf(entry))).delete(cacheKey(entry.manifestUrl));
    throw new Error(`${entry.slug}: version ${manifest.version}, expected ${entry.version}`);
  }
  const cache = await caches.open(cacheOf(entry));
  const queue = manifest.files.filter((f) => resolveUrlPath(entry.basePath, f.path) !== entry.manifestUrl);
  const total = queue.reduce((n, f) => n + f.bytes, 0);
  let done = 0;
  const work = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const url = resolveUrlPath(entry.basePath, file.path);
      await turn?.();
      const response = await placeFetch(url, true);
      if (!response.ok || !await matches(await response.arrayBuffer(), file.sha256)) {
        await cache.delete(cacheKey(url));
        queue.length = 0; // the others stop too
        throw new Error(`${entry.slug}: ${file.path}`);
      }
      if (!await cache.match(cacheKey(url))) throw new Error(`${entry.slug}: no room for ${file.path}`);
      progress?.((done += file.bytes) / Math.max(1, total));
    }
  };
  await Promise.all(Array.from({ length: turn ? 1 : AT_ONCE }, work));
  await keepPicture(entry).catch(() => undefined); // the place is whole without it
}

/** A file of the store that goes with a place, such as the list of a draft's scenery: kept and dropped with it. */
export async function fetchWith(entry: ResolvedPlaceEntry, url: string): Promise<Response> {
  const here = canStore() && storedPlaces.value.some((p) => keyOf(p.entry) === keyOf(entry));
  const cache = here ? await caches.open(cacheOf(entry)).catch(() => undefined) : undefined;
  const hit = await cache?.match(cacheKey(url)).catch(() => undefined);
  if (hit) {
    countKept(url, hit);
    return hit;
  }
  if (cache) fetching(url);
  const response = await fetchSoon(url);
  if (response.ok && !response.headers.get('content-type')?.includes('text/html')) await cache?.put(cacheKey(url), response.clone()).catch(() => undefined);
  return response;
}

async function keepPicture(entry: ResolvedPlaceEntry) {
  if (!entry.previewUrl) return;
  const cache = await caches.open(cacheOf(entry)), key = cacheKey(entry.previewUrl);
  if (await cache.match(key)) return;
  const response = await fetchSoon(entry.previewUrl);
  if (response.ok && response.headers.get('content-type')?.startsWith('image/')) await cache.put(key, response);
}
/** The picture of a place that is here, for when it cannot be fetched. */
export async function keptPicture(url: string): Promise<Blob | undefined> {
  const of = canStore() && storedPlaces.value.find((p) => p.entry.previewUrl === url);
  if (!of) return undefined;
  return (await (await caches.open(cacheOf(of.entry))).match(cacheKey(url)).catch(() => undefined))?.blob();
}

/** A place is all here: its other versions go. */
async function setWhole(entry: ResolvedPlaceEntry, kept: boolean) {
  const known = storedPlaces.value.find((p) => keyOf(p.entry) === keyOf(entry));
  store([...others(entry), { entry, lastUsed: known?.lastUsed ?? Date.now(), whole: true, kept: kept || !!known?.kept }]);
  for (const old of storedPlaces.value.filter((p) => p.entry.slug === entry.slug && p.entry.version !== entry.version)) await drop(old.entry);
}

/** Keeps a place for offline, never to be dropped for space. progress: the part done, 0 to 1. Throws when it cannot be had whole. */
export async function keepPlace(entry: ResolvedPlaceEntry, progress?: (part: number) => void): Promise<void> {
  await fetchWhole(entry, { progress });
  await setWhole(entry, true);
  await navigator.storage?.persist?.().catch(() => false); // ask the browser not to clear it when space runs low
}

/** Between looks whether the flight still loads, and the longest it is waited for: over a city tiles never stop coming, ms. */
const LOOK_MS = 2000, LOADS_MS = 60_000;
let finishing = 0;
/**
 * The rest of a place that is flown, fetched while the flight runs, so that it can be flown again without a connection.
 * One file at a time, once what the flight itself loads is in (busy: other files on their way). A new version of a kept
 * place is then kept in its stead. Throws when that did not work out: the next flight tries again.
 */
export async function finishPlace(slug: string, busy: () => boolean): Promise<void> {
  const own = ++finishing, here = () => storedPlaces.value.find((p) => p.entry.slug === slug && served.get(p.entry.basePath + '/') === cacheOf(p.entry));
  const flown = here();
  if (!flown || isWhole(flown)) return;
  const until = Date.now() + LOADS_MS;
  const turn = async () => {
    do await new Promise((look) => { setTimeout(look, LOOK_MS); });
    while ((onTheWay || busy()) && Date.now() < until);
    await new Promise<void>((idle) => { if ('requestIdleCallback' in globalThis) requestIdleCallback(() => idle(), { timeout: LOOK_MS }); else idle(); });
    if (own !== finishing || here()?.entry.version !== flown.entry.version) throw new Error(`${slug}: no longer flown`);
  };
  await fetchWhole(flown.entry, { turn });
  if (here()) await setWhole(flown.entry, isKept(slug));
}

/** Its files stay until space runs out, as any flown place's. */
export function unkeepPlace(entry: ResolvedPlaceEntry) {
  store(storedPlaces.value.map((p) => (keyOf(p.entry) === keyOf(entry) ? { ...p, whole: true, kept: false } : p)));
}
export const removePlace = drop;
