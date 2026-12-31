// The local build pins the approved digests. Downloads can supply data, never code or
// alternative URLs. The course catalogue is populated before the menu is mounted.
import { shallowReactive } from 'vue';
import { payloadPath, type CoursePayload, type Delivery } from '@f-light/core/delivery';
import { parseModel } from '@f-light/core/model/model';
import { raceCatalog } from '@f-light/core/race/catalog';
import { parseTrack, type RaceTrack } from '@f-light/core/race/track';
import { addModels, findModel, parseMapObjects, type MapObjects } from '@f-light/core/props';
import { countKept } from './downloads.ts';
import { fetchAnswer } from './fetchAnswer.ts';
import { cacheKey, resolveUrlPath } from './urlPath.ts';

export const TRACKS = shallowReactive<RaceTrack[]>([]);
export const { findTrack, canRace, setTestTrack, isTestTrack } = raceCatalog(TRACKS);
export { raceAircraft } from '@f-light/core/race/catalog';
type AnyFile = Delivery['files'][number];
type File = CoursePayload & { bundled: boolean };
export const optionalCourses = shallowReactive<File[]>([]);
/** Every race of the catalogue, in this build or not. */
let courseFiles: File[] = [];
const CACHE = 'flight-content-v1';
const layers = new Map<string, File>();
const models = new Map<string, AnyFile>();
const ready = new Map<string, MapObjects>();
const pending = new Map<string, Promise<MapObjects>>();
let remote = '';

async function decode(response: Response, file: AnyFile) {
  if (!response.ok) throw new Error(file.key);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== file.bytes) throw new Error('Wrong size: ' + file.key);
  // HTTP development on a LAN can lack SubtleCrypto. Only same-build local files
  // are trusted there. Downloaded and cached data always require verification.
  if (!file.bundled || globalThis.crypto?.subtle) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== file.digest) throw new Error('Wrong digest: ' + file.key);
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

async function read(file: AnyFile, cachedOnly = false): Promise<unknown> {
  const path = payloadPath(file);
  if (file.bundled) return decode(await fetch(path), file);
  const cache = await globalThis.caches?.open(CACHE).catch(() => undefined);
  const cached = await cache?.match(cacheKey(path));
  if (cached) {
    countKept(path, cached);
    try { return await decode(cached, file); }
    catch { await cache?.delete(cacheKey(path)); }
  }
  if (cachedOnly || !remote) return undefined;
  const response = await fetchAnswer(resolveUrlPath(remote, path));
  const copy = response.clone();
  const json = await decode(response, file);
  await cache?.put(cacheKey(path), copy).catch(() => undefined);
  return json;
}

/** The models these ids name, in the catalogue. false: only looked for here, and one is not. */
export async function loadModels(ids: readonly string[], cachedOnly = false): Promise<boolean> {
  const got = await Promise.all(ids.map(async id => {
    const file = models.get(id);
    if (findModel(id) || !file) return true; // one that is in no release: its map says which it misses
    const json = await read(file, cachedOnly);
    if (json) addModels([parseModel(json)]);
    return !!json;
  }));
  return got.every(Boolean);
}
const modelsOf = (file: File) => file.requires.filter(r => r.key.startsWith('asset:')).map(r => r.key.slice('asset:'.length));

export async function mapScenery(id: string): Promise<MapObjects | undefined> {
  const file = layers.get(id);
  if (!file || ready.has(id)) return ready.get(id);
  if (!pending.has(id)) {
    const load = Promise.all([read(file), loadModels(modelsOf(file))]).then(([json]) => {
      const layer = parseMapObjects(json);
      if (layer.map !== id) throw new Error(file.key);
      ready.set(id, layer);
      return layer;
    }).finally(() => pending.delete(id));
    pending.set(id, load);
  }
  return pending.get(id);
}

export function downloadBytes(file: File) {
  const layer = layers.get(file.map);
  const uses = new Set([...modelsOf(file), ...(layer ? modelsOf(layer) : [])].filter(id => !findModel(id)));
  return file.bytes + (layer && !layer.bundled && !ready.has(file.map) ? layer.bytes : 0)
    + [...uses].reduce((n, id) => { const m = models.get(id); return n + (m && !m.bundled ? m.bytes : 0); }, 0);
}

export async function installCourse(file: File, localOnly = false): Promise<RaceTrack | undefined> {
  const json = await read(file, localOnly);
  if (!json || !await loadModels(modelsOf(file), localOnly)) return undefined;
  const track = parseTrack(json);
  if ('race:' + track.id !== file.key || track.map !== file.map) throw new Error(file.key);
  const layer = layers.get(track.map);
  // Never offer a race with a missing collision layer, even on a damaged install.
  if (layer?.bundled) await mapScenery(track.map);
  else if (layer) {
    if (localOnly && !ready.has(track.map)) {
      const data = await read(layer, true);
      if (!data || !await loadModels(modelsOf(layer), true)) return undefined;
      const parsed = parseMapObjects(data);
      if (parsed.map !== track.map) throw new Error(layer.key);
      ready.set(track.map, parsed);
    } else await mapScenery(track.map);
  }
  return track;
}

export async function loadCourses(base: string) {
  remote = base;
  const res = await fetch('content/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('Missing content catalogue');
  const index = await res.json() as Delivery;
  if (index.schema !== 1) throw new Error('Invalid content catalogue');
  for (const file of index.files) {
    if (!('map' in file)) models.set(file.key.slice('asset:'.length), file);
    else if (file.key === 'scenery:' + file.map) layers.set(file.map, file);
  }
  const courses = courseFiles = index.files.filter((f): f is File => f.key.startsWith('race:'));
  const result = await Promise.allSettled(courses.map(file => installCourse(file, true)));
  result.forEach((row, i) => {
    if (row.status === 'fulfilled' && row.value) TRACKS.push(row.value);
    else if (remote && !courses[i].bundled) optionalCourses.push(courses[i]);
    else if (row.status === 'rejected') console.warn(row.reason);
  });
  dropUnlisted(new Set(index.files.map(payloadPath))).catch(() => undefined); // only room is lost
}

/** Files of releases this build no longer names: no race can use them. */
async function dropUnlisted(listed: ReadonlySet<string>) {
  const cache = await globalThis.caches?.open(CACHE);
  for (const request of await cache?.keys() ?? []) {
    if (!listed.has(new URL(request.url).pathname.replace(/^.*\/(?=content\/)/, ''))) await cache.delete(request);
  }
}

/** The races downloaded here, beyond those of the build. */
export const downloadedCourses = () => courseFiles.filter((f) => !f.bundled && TRACKS.some((t) => 'race:' + t.id === f.key));

/**
 * Removes a downloaded race, with the models no other downloaded race uses and, unless another race or
 * a kept place (keepMaps) needs it, its map's scenery. It can be downloaded again.
 */
export async function removeCourse(file: File, keepMaps: ReadonlySet<string>) {
  const at = TRACKS.findIndex((t) => 'race:' + t.id === file.key);
  if (at < 0) return;
  TRACKS.splice(at, 1);
  optionalCourses.push(file);
  const rest = downloadedCourses();
  const layerOf = (map: string) => { const layer = layers.get(map); return layer ? [layer] : []; };
  const kept = [...rest, ...new Set([...keepMaps, ...rest.map((f) => f.map)])].flatMap((f) => (typeof f === 'string' ? layerOf(f) : [f]));
  const needed = new Set(kept.flatMap((f) => [f, ...modelsOf(f).map((id) => models.get(id))]));
  const going = [file, ...layerOf(file.map)].flatMap((f) => [f, ...modelsOf(f).map((id) => models.get(id))]);
  const cache = await globalThis.caches?.open(CACHE);
  for (const f of going) if (f && !f.bundled && !needed.has(f)) await cache?.delete(cacheKey(payloadPath(f)));
}
