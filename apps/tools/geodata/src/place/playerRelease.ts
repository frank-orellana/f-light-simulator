// Releases a built place to players: into a store (releaseStore.ts) the game downloads from.
//   index.json                  the list of maps, and the folder of the distant scenery
//   <slug>/v<version>/...       a version's files, never changed once it was in the list
//   tiles/LICENCE.txt           that of the tiles made with OpenStreetMap, there before any of them
//   tiles/<set>/<kind>/z/x/y    the distant scenery; a tile that changed makes a new set
//   releases/<slug>.json        each version that was in the list, for undo
//   releases/tiles-<set>.json   the SHA-256 of every tile of a set
// The list is written after every file it names was read back, so a release that stops halfway shows
// nothing to players and can be run again. The game only takes higher versions: undo releases the
// earlier files under a new number.
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { tileRect, WORLD_TILES } from '../../../../../packages/core/src/worldTiles.ts';
import { PLACES_DIR } from '../paths.ts';
import { INDEX_SCHEMA, type PlaceIndex, type PlaceManifest } from './manifest.ts';
import { keptWorldTile, type DynamicTileKind } from './onDemandTiles.ts';
import { LICENCE_KEY, LICENCE_TEXT, OSM_KINDS } from './osmLicence.ts';
import { indexEntry } from './placesIndex.ts';
import { StoreConflict, type ReleaseStore } from './releaseStore.ts';
import { checkBuilds, cleanSlug, readBuilt, readIndex, REPO, SyncError, webPlaces } from './sync.ts';

/** restored: the version whose files these are, released again by undo. */
type Listed = PlaceIndex['places'][number] & { restored?: number };
type PlayerIndex = Omit<PlaceIndex, 'places'> & { places: Listed[]; tiles: string };
export interface PastRelease { version: number; date: string; restored?: number }
export interface PlayerState {
  /** The version players get; null: the map is not in the list. */
  version: number | null;
  restored: number | null;
  /** The version undo would bring back; null: there is none before. */
  undoTo: number | null;
}
export interface PlayerRelease { slug: string; version: number; files: number; tiles: number; bytes: number; unchanged: boolean }

/** Those made with OpenStreetMap go with its licence beside them (osmLicence.ts). */
const TILE_KINDS = ['terrain', 'imagery', ...OSM_KINDS];
const AT_ONCE = 8;

const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const encode = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const folderOf = (slug: string, version: number) => `${slug}/v${version}`;
/** The same for two builds that differ in nothing but their number. */
const contentOf = (m: PlaceManifest) => sha(JSON.stringify({ ...m, version: 0 }));

async function each<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    try {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    } catch (e) {
      queue.length = 0; // the others stop too
      throw e;
    }
  }));
}

let last: Promise<unknown> = Promise.resolve();
/** One at a time: two releases read and write the same list. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = last.then(work, work).catch((e: unknown) => {
    throw e instanceof StoreConflict ? new SyncError(409, 'The list of maps changed meanwhile: try again.') : e;
  });
  last = run.catch(() => undefined);
  return run;
}

async function readJson<T>(store: ReleaseStore, key: string): Promise<{ value: T; tag: string } | undefined> {
  const file = await store.get(key);
  return file && { value: JSON.parse(file.data.toString('utf8')) as T, tag: file.tag };
}

async function putChecked(store: ReleaseStore, key: string, data: Buffer): Promise<void> {
  await store.put(key, data);
  const back = await store.get(key);
  if (!back || sha(back.data) !== sha(data)) throw new SyncError(502, `${key} did not arrive whole: try again.`);
}

async function open(store: ReleaseStore, slug: string) {
  const list = await readJson<PlayerIndex>(store, 'index.json');
  const index: PlayerIndex = list?.value ?? { schema: INDEX_SCHEMA, generated: '', tiles: 'tiles/1', places: [] };
  const history = await readJson<PastRelease[]>(store, `releases/${slug}.json`);
  const past = history?.value ?? [];
  const live = index.places.find((p) => p.slug === slug);
  // The list is written first: when the history could not be, the list still knows.
  const missing = !!live && !past.some((r) => r.version === live.version);
  if (missing) past.push({ version: live.version, date: index.generated, ...(live.restored ? { restored: live.restored } : {}) });
  return { index, tag: list?.tag ?? null, past, live, missing };
}
type Opened = Awaited<ReturnType<typeof open>>;

/** Lists `entry` in place of the slug's (undefined: takes it out), then notes it in the history. */
async function publish(store: ReleaseStore, slug: string, { index, tag, past, missing }: Opened, entry?: Listed, tiles = index.tiles) {
  if (missing) await store.put(`releases/${slug}.json`, encode(past));
  const generated = new Date().toISOString();
  const places = [...index.places.filter((p) => p.slug !== slug), ...(entry ? [entry] : [])].sort((a, b) => a.slug.localeCompare(b.slug));
  await store.put('index.json', encode({ ...index, generated, tiles, places }), tag);
  if (!entry) return;
  past.push({ version: entry.version, date: generated, ...(entry.restored ? { restored: entry.restored } : {}) });
  await store.put(`releases/${slug}.json`, encode(past));
}

/** The version undo brings back: the newest one of its own before the files players have now. */
function before({ live, past }: Opened): number | null {
  if (!live) return null;
  const now = live.restored ?? live.version;
  return past.filter((r) => !r.restored && r.version < now).reduce((n, r) => Math.max(n, r.version), 0) || null;
}

/** Writes place.json under the first number from `least` up that is free, or that holds these same files. */
async function putVersion(store: ReleaseStore, slug: string, m: PlaceManifest, least: number, putFile: (name: string, to: string) => Promise<void>) {
  let version = least;
  let raw = encode({ ...m, version });
  // place.json goes last into its folder: without one, the folder is of a release that stopped.
  for (let there = await store.get(`${folderOf(slug, version)}/place.json`); there && sha(there.data) !== sha(raw);
    there = await store.get(`${folderOf(slug, version)}/place.json`)) raw = encode({ ...m, version: ++version });
  await each(m.files, (f) => putFile(f.path, `${folderOf(slug, version)}/${f.path}`));
  await putChecked(store, `${folderOf(slug, version)}/place.json`, raw);
  const entry: Listed = indexEntry({ ...m, version }, folderOf(slug, version), raw.length);
  return entry;
}

/** The built tiles a flight on this map may draw. city: also a city's own 3D model, not released yet. */
export async function tilesOf(m: PlaceManifest, placesDir: string, city = false): Promise<string[]> {
  const origin = { lat: m.origin.lat, lon: m.origin.lon, elevation: m.origin.elevation_m };
  const reach = m.worldReach_m + WORLD_TILES.reach;
  const found: string[] = [];
  for (const kind of city ? [...TILE_KINDS, 'city'] : TILE_KINDS) {
    const files = await fsp.readdir(path.join(placesDir, 'tiles', kind), { recursive: true }).catch(() => []);
    for (const file of files) {
      const name = file.replaceAll('\\', '/'), at = /^(\d+)\/(\d+)\/(\d+)\.(bin|jpg)$/.exec(name);
      if (!at) continue;
      const r = tileRect(origin, { z: +at[1], x: +at[2], y: +at[3] });
      if (r.x0 < reach && r.x1 > -reach && r.z0 < reach && r.z1 > -reach) found.push(`${kind}/${name}`);
    }
  }
  return found;
}

/** Puts the map's tiles in the store; returns the folder the list must name and how many were new. */
async function putTiles(store: ReleaseStore, folder: string, names: readonly string[], placesDir: string) {
  const listOf = (f: string) => `releases/${f.replace('/', '-')}.json`;
  const have = (await readJson<Record<string, string>>(store, listOf(folder)))?.value ?? {};
  const fresh = new Map<string, Buffer>();
  let changed = false;
  for (const name of names) {
    const data = keptWorldTile(name.split('/')[0] as DynamicTileKind, path.join(placesDir, 'tiles', name));
    if (!data || have[name] === sha(data)) continue; // none: in a format of before, which the game does not read
    changed ||= name in have;
    fresh.set(name, data);
  }
  const licence = Buffer.from(LICENCE_TEXT);
  if (names.length && !(await store.get(LICENCE_KEY))?.data.equals(licence)) await putChecked(store, LICENCE_KEY, licence);
  if (!fresh.size) return { folder, added: 0 };
  let to = folder;
  if (changed) {
    let set = Number(folder.split('/')[1]);
    do to = `tiles/${++set}`; while (await store.get(listOf(to)));
    await each(Object.keys(have).filter((n) => !fresh.has(n)), (n) => store.copy(`${folder}/${n}`, `${to}/${n}`));
  }
  await each([...fresh], ([name, data]) => putChecked(store, `${to}/${name}`, data));
  for (const [name, data] of fresh) have[name] = sha(data);
  await store.put(listOf(to), encode(have));
  return { folder: to, added: fresh.size };
}

export async function playerState(store: ReleaseStore, slug: string): Promise<PlayerState> {
  const opened = await open(store, cleanSlug(slug));
  return { version: opened.live?.version ?? null, restored: opened.live?.restored ?? null, undoTo: before(opened) };
}

/** Gives players the built place, under its own number or a higher one. */
export const releaseToPlayers = (store: ReleaseStore, slug: string, repo = REPO, placesDir = PLACES_DIR): Promise<PlayerRelease> => inTurn(async () => {
  const clean = cleanSlug(slug);
  const { manifest, files } = readBuilt(path.join(placesDir, clean), clean);
  const app = readIndex(webPlaces(repo));
  checkBuilds(repo, { ...app, places: [...app.places.filter((p) => p.slug !== clean), indexEntry(manifest, clean, files.get('place.json')!.length)] });
  const opened = await open(store, clean);
  const { live, past, index } = opened;
  const tiles = await putTiles(store, index.tiles, await tilesOf(manifest, placesDir), placesDir);
  const now = live && await readJson<PlaceManifest>(store, live.path);
  if (live && now && contentOf(now.value) === contentOf(manifest)) {
    if (tiles.folder !== index.tiles) await publishTiles(store, opened, tiles.folder);
    return { slug: clean, version: live.version, files: files.size, tiles: tiles.added, bytes: live.bytes, unchanged: !tiles.added };
  }
  const least = Math.max(manifest.version, ...past.map((r) => r.version + 1));
  const entry = await putVersion(store, clean, manifest, least, (name, to) => putChecked(store, to, files.get(name)!));
  await publish(store, clean, opened, entry, tiles.folder);
  return { slug: clean, version: entry.version, files: files.size, tiles: tiles.added, bytes: entry.bytes, unchanged: false };
});

/** The map stays as it is; only its distant scenery changed. */
const publishTiles = (store: ReleaseStore, { index, tag }: Opened, tiles: string) =>
  store.put('index.json', encode({ ...index, generated: new Date().toISOString(), tiles }), tag);

/** Gives players the version before, under a new number. The distant scenery stays. */
export const undoRelease = (store: ReleaseStore, slug: string): Promise<PlayerState> => inTurn(async () => {
  const clean = cleanSlug(slug);
  const opened = await open(store, clean);
  const target = before(opened);
  if (!target) throw new SyncError(409, 'There is no earlier version to go back to.');
  const old = await readJson<PlaceManifest>(store, `${folderOf(clean, target)}/place.json`);
  if (!old) throw new SyncError(409, `Version ${target} is no longer in the store.`);
  const sums = new Map(old.value.files.map((f) => [f.path, f.sha256]));
  const least = Math.max(...opened.past.map((r) => r.version)) + 1;
  const entry = await putVersion(store, clean, old.value, least, async (name, to) => {
    await store.copy(`${folderOf(clean, target)}/${name}`, to);
    const back = await store.get(to);
    if (!back || sha(back.data) !== sums.get(name)) throw new SyncError(502, `${to} did not arrive whole: try again.`);
  });
  await publish(store, clean, opened, { ...entry, restored: target });
  return playerState(store, clean);
});

/** Takes the map out of the list. Players who have it keep it until their device makes room. */
export const withdraw = (store: ReleaseStore, slug: string): Promise<PlayerState> => inTurn(async () => {
  const clean = cleanSlug(slug);
  const opened = await open(store, clean);
  if (!opened.live) throw new SyncError(409, 'Players do not have this map.');
  await publish(store, clean, opened);
  return playerState(store, clean);
});
