// Releases a built place to players: into a store (releaseStore.ts) the game downloads from.
//   index.json                  the list of maps, and the newest set of the distant scenery
//   drafts.json                 the maps that are not released, for test builds alone, in a store that takes
//                               them: as index.json, each with the set of the distant scenery it needs
//   <slug>/v<version>/...       a version's files, never changed once it was in the list
//   previews/<slug>-<hash>.webp a map's picture (previews.ts), named by its contents
//   packs/LICENCE.txt           that of the tiles made with OpenStreetMap, there before any of them
//   packs/<set>/<group>/z/x/y   the distant scenery, neighbouring tiles together (core tilePacks.ts): a set
//                               holds the packs with something new or changed in its release
//   packs/<set>.json            the set each pack is in, as of this one (core packList.ts); never changed either
//   releases/<slug>.json        each version that was in the list, for undo
//   releases/packs-<set>.json   the SHA-256 of every tile, as of a set
// The list is written after every file it names was read back, so a release that stops halfway shows
// nothing to players and can be run again. The game only takes higher versions: undo releases the
// earlier files under a new number.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { makePackList, packSet, type PackList } from '@f-light/core/packList';
import { packOf, readPack, writePack } from '@f-light/core/tilePacks';
import { PLACES_DIR } from '../paths.ts';
import { INDEX_SCHEMA, type PlaceIndex, type PlaceManifest } from './manifest.ts';
import { flightTiles, type FlightTile } from './flightTiles.ts';
import { LICENCE_KEY, LICENCE_TEXT } from './osmLicence.ts';
import { indexEntry } from './placesIndex.ts';
import { previewOf } from './previews.ts';
import { checkKey, DRAFTS_KEY, StoreConflict, type ReleaseStore } from './releaseStore.ts';
import { checkBuilds, cleanSlug, readBuilt, readIndex, REPO, SyncError, webPlaces } from './sync.ts';

/** restored: the version whose files these are, released again by undo. */
type Listed = PlaceIndex['places'][number] & { restored?: number };
type PlayerIndex = Omit<PlaceIndex, 'places'> & { places: Listed[]; tiles: string };
type Draft = Listed & { tiles: string };
type DraftIndex = Omit<PlaceIndex, 'places'> & { places: Draft[] };
export interface PastRelease { version: number; date: string; restored?: number }
export interface PlayerState {
  /** The version players get; null: the map is not in the list. */
  version: number | null;
  restored: number | null;
  /** The version undo would bring back; null: there is none before. */
  undoTo: number | null;
  /** The version test builds get instead; null: there is no draft of it. */
  draft: number | null;
}
export interface PlayerRelease { slug: string; version: number; files: number; tiles: number; bytes: number; unchanged: boolean;
  /** Tiles a flight may ask for that are not there: no source has them (sharp photos abroad), or building one failed. */
  missing: number }
/** A tile's file in today's format, built when it is not there (onDemandTiles.ts); null: there is none. */
export type TileSource = (tile: FlightTile) => Promise<Buffer | null>;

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
  const index: PlayerIndex = list?.value ?? { schema: INDEX_SCHEMA, generated: '', tiles: 'packs/1', places: [] };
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

/** The drafts; none in a store that does not take them. */
async function openDrafts(store: ReleaseStore) {
  const list = store.takesDrafts ? await readJson<DraftIndex>(store, DRAFTS_KEY) : undefined;
  return { places: list?.value.places ?? [], tag: list?.tag ?? null };
}
const listDrafts = (store: ReleaseStore, places: Draft[], tag: string | null) =>
  store.put(DRAFTS_KEY, encode({ schema: INDEX_SCHEMA, generated: new Date().toISOString(), places } satisfies DraftIndex), tag);
/** Takes the map's draft out of the list; false: there was none. Its files stay, as a release's do. */
async function dropDraft(store: ReleaseStore, slug: string): Promise<boolean> {
  const { places, tag } = await openDrafts(store);
  const others = places.filter((p) => p.slug !== slug);
  if (others.length === places.length) return false;
  await listDrafts(store, others, tag);
  return true;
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

/** Puts the picture the map has now in the store, if it is not there; returns its name, for the list. */
async function putPreview(store: ReleaseStore, repo: string, slug: string): Promise<{ preview?: string }> {
  const now = previewOf(repo, slug);
  if (now && !await store.get(now.name)) await putChecked(store, now.name, now.data);
  return now ? { preview: now.name } : {};
}

/** Puts the packs with the map's new and changed tiles in the store, as a set of their own; returns the set the list must name, how many such tiles there were and how many there are not. */
async function putPacks(store: ReleaseStore, listed: string, tiles: readonly FlightTile[], source: TileSource) {
  const folder = listed.startsWith('packs/') ? listed : 'packs/1'; // before packs, each tile was a file: those go in anew
  const sumsOf = (f: string) => `releases/${f.replace('/', '-')}.json`;
  /** The SHA-256 of every tile, by pack. */
  const have = (await readJson<Record<string, Record<string, string>>>(store, sumsOf(folder)))?.value ?? {};
  const mine = new Map<string, Map<string, Buffer>>();
  let missing = 0, added = 0;
  await each(tiles, async (tile) => {
    const data = await source(tile), pack = packOf(tile.name);
    if (!data) return void missing++;
    if (!mine.has(pack)) mine.set(pack, new Map());
    mine.get(pack)!.set(tile.name, data);
  });
  const licence = Buffer.from(LICENCE_TEXT);
  if (mine.size && !(await store.get(LICENCE_KEY))?.data.equals(licence)) await putChecked(store, LICENCE_KEY, licence);
  for (const [pack, files] of mine) {
    const changed = [...files].filter(([name, data]) => have[pack]?.[name] !== sha(data)).length;
    if (!changed) mine.delete(pack);
    added += changed;
  }
  if (!mine.size) return { folder, added, missing };
  const old = (await readJson<PackList>(store, `${folder}.json`))?.value ?? {}, now = folder.split('/')[1];
  const sets = new Map(Object.keys(have).map((pack) => [pack, packSet(old, pack) ?? now]));
  let set = Number(now), to = folder;
  while (await store.get(sumsOf(to))) to = `packs/${++set}`;
  await each([...mine], async ([pack, files]) => {
    // Another map's tiles in it stay: this one's flights do not come near them.
    const others = Object.keys(have[pack] ?? {}).filter((name) => !files.has(name));
    if (others.length) {
      const before = await store.get(`packs/${sets.get(pack)}/${pack}`);
      if (!before) throw new SyncError(502, `packs/${sets.get(pack)}/${pack} is no longer in the store.`);
      const kept = readPack(new Uint8Array(before.data));
      for (const name of others) files.set(name, Buffer.from(kept.get(name)!));
    }
    await putChecked(store, `${to}/${pack}`, Buffer.from(writePack(files)));
    have[pack] = Object.fromEntries([...files].map(([name, data]) => [name, sha(data)]));
    sets.set(pack, `${set}`);
  });
  await putChecked(store, `${to}.json`, Buffer.from(JSON.stringify(makePackList(sets))));
  await store.put(sumsOf(to), encode(have));
  return { folder: to, added, missing };
}

/** The maps that test builds get another version of than players, or that only they get. */
export const draftedMaps = async (store: ReleaseStore) => (await openDrafts(store)).places.map((p) => p.slug);

export async function playerState(store: ReleaseStore, slug: string): Promise<PlayerState> {
  const clean = cleanSlug(slug), opened = await open(store, clean);
  const draft = (await openDrafts(store)).places.find((p) => p.slug === clean);
  return { version: opened.live?.version ?? null, restored: opened.live?.restored ?? null, undoTo: before(opened), draft: draft?.version ?? null };
}

/** The built place, once its licence and the game's builds allow it. */
function buildOf(slug: string, repo: string, placesDir: string) {
  const built = readBuilt(path.join(placesDir, slug), slug), app = readIndex(webPlaces(repo));
  checkBuilds(repo, { ...app, places: [...app.places.filter((p) => p.slug !== slug), indexEntry(built.manifest, slug, built.files.get('place.json')!.length)] });
  return built;
}
/** Whether the version in a list has the build's files. */
async function holds(store: ReleaseStore, entry: Listed | undefined, manifest: PlaceManifest): Promise<boolean> {
  const there = entry && await readJson<PlaceManifest>(store, entry.path);
  return !!there && contentOf(there.value) === contentOf(manifest);
}
/** The first number a build may get: the game takes only higher ones, also where the map's draft was flown. */
const leastOf = (manifest: PlaceManifest, past: readonly PastRelease[], draft: Draft | undefined) =>
  Math.max(manifest.version, draft?.version ?? 0, ...past.map((r) => r.version + 1));

/** Gives players the built place, under its own number or a higher one, and ends its draft. */
export const releaseToPlayers = (store: ReleaseStore, slug: string, source: TileSource, repo = REPO, placesDir = PLACES_DIR): Promise<PlayerRelease> => inTurn(async () => {
  const clean = cleanSlug(slug);
  const { manifest, files } = buildOf(clean, repo, placesDir);
  const opened = await open(store, clean);
  const { live, past, index } = opened;
  const tiles = await putPacks(store, index.tiles, flightTiles(manifest), source);
  const picture = await putPreview(store, repo, clean);
  if (live && await holds(store, live, manifest)) {
    const other = picture.preview !== live.preview;
    if (other || tiles.folder !== index.tiles) await relist(store, opened, index.places.map((p) => (p === live ? repictured(p, picture) : p)), tiles.folder);
    await dropDraft(store, clean);
    return { slug: clean, version: live.version, files: files.size, tiles: tiles.added, bytes: live.bytes, unchanged: !tiles.added && !other, missing: tiles.missing };
  }
  const draft = (await openDrafts(store)).places.find((p) => p.slug === clean);
  const entry = await putVersion(store, clean, manifest, leastOf(manifest, past, draft), (name, to) => putChecked(store, to, files.get(name)!));
  await publish(store, clean, opened, { ...entry, ...picture }, tiles.folder);
  await dropDraft(store, clean);
  return { slug: clean, version: entry.version, files: files.size, tiles: tiles.added, bytes: entry.bytes, unchanged: false, missing: tiles.missing };
});

/** Gives test builds the built place, in place of the version players have; players' list stays as it is. */
export const uploadDraft = (store: ReleaseStore, slug: string, source: TileSource, repo = REPO, placesDir = PLACES_DIR): Promise<PlayerRelease> => inTurn(async () => {
  checkKey(DRAFTS_KEY, store); // before any file of it goes in
  const clean = cleanSlug(slug);
  const { manifest, files } = buildOf(clean, repo, placesDir);
  const { index, live, past } = await open(store, clean);
  if (await holds(store, live, manifest)) throw new SyncError(409, `Players already have this build (v${live!.version}).`);
  const { places, tag } = await openDrafts(store), there = places.find((p) => p.slug === clean);
  const tiles = await putPacks(store, there?.tiles ?? index.tiles, flightTiles(manifest), source);
  const picture = await putPreview(store, repo, clean);
  const entry = there && await holds(store, there, manifest) ? there
    : await putVersion(store, clean, manifest, leastOf(manifest, past, there), (name, to) => putChecked(store, to, files.get(name)!));
  const unchanged = entry === there && !tiles.added && picture.preview === there.preview;
  if (!unchanged) await listDrafts(store, [...places.filter((p) => p !== there), { ...repictured(entry, picture), tiles: tiles.folder }].sort((a, b) => a.slug.localeCompare(b.slug)), tag);
  return { slug: clean, version: entry.version, files: files.size, tiles: tiles.added, bytes: entry.bytes, unchanged, missing: tiles.missing };
});

/** Takes a map's draft away from test builds, which get the version players have again. */
export const withdrawDraft = (store: ReleaseStore, slug: string): Promise<PlayerState> => inTurn(async () => {
  const clean = cleanSlug(slug);
  if (!await dropDraft(store, clean)) throw new SyncError(409, 'There is no draft of this map.');
  return playerState(store, clean);
});

const repictured = ({ preview: _, ...entry }: Listed, picture: { preview?: string }): Listed => ({ ...entry, ...picture });
/** The maps stay as they are; only their pictures or the distant scenery changed. */
const relist = (store: ReleaseStore, { index, tag }: Pick<Opened, 'index' | 'tag'>, places: Listed[], tiles = index.tiles) =>
  store.put('index.json', encode({ ...index, generated: new Date().toISOString(), tiles, places }), tag);

/** Gives players, and test builds their drafts, the pictures the maps have now, and nothing else; returns the maps whose picture changed. */
export const releasePreviews = (store: ReleaseStore, repo = REPO): Promise<string[]> => inTurn(async () => {
  /** The maps of a list with today's pictures, and those that changed. */
  const today = async <T extends Listed>(old: readonly T[]) => {
    const places: T[] = [];
    for (const entry of old) places.push({ ...entry, preview: undefined, ...await putPreview(store, repo, entry.slug) });
    return { places, changed: places.filter((p, i) => p.preview !== old[i].preview).map((p) => p.slug) };
  };
  const list = await readJson<PlayerIndex>(store, 'index.json'), drafts = await openDrafts(store);
  const released = await today(list?.value.places ?? []), unreleased = await today(drafts.places);
  if (list && released.changed.length) await relist(store, { index: list.value, tag: list.tag }, released.places);
  if (unreleased.changed.length) await listDrafts(store, unreleased.places, drafts.tag);
  return [...new Set([...released.changed, ...unreleased.changed])];
});

/** Gives players the version before, under a new number. The distant scenery and the picture stay. */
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
  await publish(store, clean, opened, { ...repictured(entry, opened.live!.preview ? { preview: opened.live!.preview } : {}), restored: target });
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
