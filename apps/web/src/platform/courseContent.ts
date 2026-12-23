// The local build pins the approved digests. Downloads can supply data, never code or
// alternative URLs. The course catalogue is populated before the menu is mounted.
import { shallowReactive } from 'vue';
import { payloadPath, type Delivery } from '@f-light/core/delivery';
import { raceCatalog } from '@f-light/core/race/catalog';
import { parseTrack, type RaceTrack } from '@f-light/core/race/track';
import { parseMapObjects, type MapObjects } from '@f-light/core/props';
import { resolveUrlPath } from './urlPath.ts';

export const TRACKS = shallowReactive<RaceTrack[]>([]);
export const { findTrack, canRace, setTestTrack, isTestTrack } = raceCatalog(TRACKS);
export { raceAircraft } from '@f-light/core/race/catalog';
type File = Delivery['files'][number];
export const optionalCourses = shallowReactive<File[]>([]);
const layers = new Map<string, File>();
const ready = new Map<string, MapObjects>();
const pending = new Map<string, Promise<MapObjects>>();
let remote = '';

async function decode(response: Response, file: File) {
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

async function read(file: File, cachedOnly = false): Promise<unknown> {
  const path = payloadPath(file);
  if (file.bundled) return decode(await fetch(path), file);
  const cache = await globalThis.caches?.open('flight-content-v1').catch(() => undefined);
  const cached = await cache?.match(path);
  if (cached) {
    try { return await decode(cached, file); }
    catch { await cache?.delete(path); }
  }
  if (cachedOnly || !remote) return undefined;
  const response = await fetch(resolveUrlPath(remote, path));
  const copy = response.clone();
  const json = await decode(response, file);
  await cache?.put(path, copy).catch(() => undefined);
  return json;
}

export async function mapScenery(id: string): Promise<MapObjects | undefined> {
  const file = layers.get(id);
  if (!file || ready.has(id)) return ready.get(id);
  if (!pending.has(id)) {
    const load = read(file).then(json => {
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
  return file.bytes + (layer && !layer.bundled && !ready.has(file.map) ? layer.bytes : 0);
}

export async function installCourse(file: File, localOnly = false): Promise<RaceTrack | undefined> {
  const json = await read(file, localOnly);
  if (!json) return undefined;
  const track = parseTrack(json);
  if ('race:' + track.id !== file.key || track.map !== file.map) throw new Error(file.key);
  const layer = layers.get(track.map);
  // Never offer a race with a missing collision layer, even on a damaged install.
  if (layer?.bundled) await mapScenery(track.map);
  else if (layer) {
    if (localOnly && !ready.has(track.map)) {
      const data = await read(layer, true);
      if (!data) return undefined;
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
  for (const file of index.files) if (file.key === 'scenery:' + file.map) layers.set(file.map, file);
  const courses = index.files.filter(f => f.key.startsWith('race:'));
  const result = await Promise.allSettled(courses.map(file => installCourse(file, true)));
  result.forEach((row, i) => {
    if (row.status === 'fulfilled' && row.value) TRACKS.push(row.value);
    else if (remote && !courses[i].bundled) optionalCourses.push(courses[i]);
    else if (row.status === 'rejected') console.warn(row.reason);
  });
}
