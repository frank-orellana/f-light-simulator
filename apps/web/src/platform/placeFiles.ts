// The files of places from the places server, kept in the browser. Each version of a place has a
// cache of its own, so that an update never mixes two of them. A flown place keeps what it fetched
// until space runs out; one the player keeps for offline has every file, and stays.
import { shallowRef } from 'vue';
import { PLACE_CACHE_BUDGET_BYTES, selectCacheEvictions, type PlaceManifest } from '@f-light/core/place';
import type { ResolvedPlaceEntry } from './places';
import { fetchAnswer } from './fetchAnswer.ts';
import { cacheKey, resolveUrlPath } from './urlPath.ts';

export interface StoredPlace {
  entry: ResolvedPlaceEntry;
  lastUsed: number;
  /** Every file is here, for flights without a connection. */
  kept: boolean;
}

const META_KEY = 'f-light:places:v2';
const PREFIX = 'f-light-place:';
/** Files fetched at once when a place is kept. */
const AT_ONCE = 6;
const keyOf = ({ slug, version }: Pick<ResolvedPlaceEntry, 'slug' | 'version'>) => `${slug}@${version}`;
const cacheOf = (entry: ResolvedPlaceEntry) => PREFIX + keyOf(entry);
const canStore = () => typeof caches !== 'undefined';

function readStored(): StoredPlace[] {
  try {
    const list = JSON.parse(localStorage.getItem(META_KEY) ?? '[]') as StoredPlace[];
    return Array.isArray(list) ? list.filter((p) => p?.entry?.slug && p.entry.manifestUrl) : [];
  } catch {
    return [];
  }
}
/** The places with files here, the last flown first. */
export const storedPlaces = shallowRef<readonly StoredPlace[]>(readStored());
function store(list: StoredPlace[]) {
  storedPlaces.value = list.sort((a, b) => b.lastUsed - a.lastUsed);
  try {
    localStorage.setItem(META_KEY, JSON.stringify(list));
  } catch { /* full or not allowed: the files are only not found again */ }
}
const others = (entry: ResolvedPlaceEntry) => storedPlaces.value.filter((p) => keyOf(p.entry) !== keyOf(entry));
export const isKept = (slug: string) => storedPlaces.value.some((p) => p.kept && p.entry.slug === slug);

/** Which cache the files under a folder go in: the places used since the page opened. */
const served = new Map<string, string>();

/** A place's file: from its cache, else fetched and kept there. Other files, such as the game's own, are only fetched. */
export async function placeFetch(url: string): Promise<Response> {
  const base = [...served.keys()].find((b) => url.startsWith(b));
  if (!base) return fetchAnswer(url);
  const cache = await caches.open(served.get(base)!).catch(() => undefined);
  const hit = await cache?.match(cacheKey(url)).catch(() => undefined);
  if (hit) return hit;
  const response = await fetchAnswer(url);
  // A server without the file may answer with a page.
  if (response.ok && !response.headers.get('content-type')?.includes('text/html')) {
    await cache?.put(cacheKey(url), response.clone()).catch(() => undefined);
  }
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
 * the longest unused first. A kept place that has a new version is kept anew, and the old version goes
 * once the new one is all here.
 */
export async function usePlace(entry: ResolvedPlaceEntry): Promise<void> {
  if (!canStore()) return;
  served.set(entry.basePath + '/', cacheOf(entry));
  const known = storedPlaces.value.find((p) => keyOf(p.entry) === keyOf(entry));
  const older = storedPlaces.value.filter((p) => p.entry.slug === entry.slug && p !== known);
  store([...others(entry), { entry, lastUsed: Date.now(), kept: !!known?.kept }]);
  for (const old of older) if (!old.kept) await drop(old.entry);
  const rows = storedPlaces.value.map((p) => ({ slug: keyOf(p.entry), bytes: p.entry.bytes, lastUsed: p.lastUsed, pinned: p.kept }));
  const gone = new Set(selectCacheEvictions(rows, PLACE_CACHE_BUDGET_BYTES));
  gone.delete(keyOf(entry));
  for (const p of storedPlaces.value.filter((x) => gone.has(keyOf(x.entry)))) await drop(p.entry);
  if (!known?.kept && older.some((p) => p.kept)) keepPlace(entry).catch(() => undefined); // the old one stays, and the next flight tries again
}

async function matches(bytes: ArrayBuffer, sha256: string) {
  if (!globalThis.crypto?.subtle) return true; // over plain http, in development
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') === sha256;
}

/**
 * Keeps a place for offline: every file it has, each checked. progress: the part done, 0 to 1.
 * Throws when a file is missing or broken; the files that came stay for the next try.
 */
export async function keepPlace(entry: ResolvedPlaceEntry, progress?: (part: number) => void): Promise<void> {
  if (!canStore()) throw new Error('no cache');
  served.set(entry.basePath + '/', cacheOf(entry));
  const manifest = await (await placeFetch(entry.manifestUrl)).json() as PlaceManifest;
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
      const response = await placeFetch(url);
      if (!response.ok || !await matches(await response.arrayBuffer(), file.sha256)) {
        await cache.delete(cacheKey(url));
        queue.length = 0; // the others stop too
        throw new Error(`${entry.slug}: ${file.path}`);
      }
      if (!await cache.match(cacheKey(url))) throw new Error(`${entry.slug}: no room for ${file.path}`);
      progress?.((done += file.bytes) / Math.max(1, total));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  const lastUsed = storedPlaces.value.find((p) => keyOf(p.entry) === keyOf(entry))?.lastUsed ?? Date.now();
  store([...others(entry), { entry, lastUsed, kept: true }]);
  for (const old of storedPlaces.value.filter((p) => p.entry.slug === entry.slug && p.entry.version !== entry.version)) await drop(old.entry);
  await navigator.storage?.persist?.().catch(() => false); // ask the browser not to clear it when space runs low
}

/** Its files stay until space runs out, as any flown place's. */
export function unkeepPlace(entry: ResolvedPlaceEntry) {
  store(storedPlaces.value.map((p) => (keyOf(p.entry) === keyOf(entry) ? { ...p, kept: false } : p)));
}
export const removePlace = drop;
