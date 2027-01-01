// What the streamed world layers (worldTerrain, worldTrees, worldBuildings, worldAeroways) share:
// fetching their tile files, whether the ground is in under a tile, and the paving they keep off.
import type { FieldMap, Structure } from '@f-light/core/map';
import { MAX_TERRAIN_ZOOM, tileRect, WORLD_PHOTO_VERSION, type TileKey } from '@f-light/core/worldTiles';
import { readPack, tileIn } from '@f-light/core/tilePacks';
import { reportMissing } from '../platform/errors';
import { answered, countKept, fetching } from '../platform/downloads.ts';
import { askPlace, placeFetch } from '../platform/placeFiles';
import { remoteTileAt, type TileSource } from '../platform/places';
import { cacheKey } from '../platform/urlPath.ts';
import { isTile } from './isTile';

const TILE_CACHE = 'f-light-world-tiles-v1';
/** Packs of tiles kept at most, about 200 MB; past it the oldest go, KEEP staying. Counted once every CHECK new ones. */
const MOST = 1500, KEEP = 1000, CHECK = 50;
let added = 0;
async function trimTiles(cache: Cache) {
  const keys = await cache.keys();
  if (keys.length > MOST) for (const key of keys.slice(0, keys.length - KEEP)) await cache.delete(key);
}
/** Drops the world's tiles kept from past flights. */
export const clearTiles = () => caches.delete(TILE_CACHE);

/** Good for less than an hour: from Geodata on a developer's computer, which makes its tiles again. A store's never change. */
const remade = (res: Response) => Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? Infinity) < 3600;

/** After NONE requests in a row without an answer the server is taken as gone, and only what is kept is used for AWAY_MS. */
const NONE = 4, AWAY_MS = 5_000;
let unanswered = 0, lastAsked = 0;
/** How often it was gone and came back. */
let timesGone = 0;
async function ask(url: string): Promise<Response> {
  if (unanswered >= NONE && Date.now() - lastAsked < AWAY_MS) throw new Error('No connection: ' + url);
  lastAsked = Date.now();
  const start = performance.now();
  // 5xx: a proxy, or the desktop app, that reaches no server.
  // Behind all else: where the tiles come from the game's own host without HTTP/2, a browser asks it six files at a time.
  const res = answered(url, await fetch(url, { priority: 'low' }).catch((err: unknown) => { unanswered++; throw err; }), start);
  if (res.status >= 500) {
    unanswered++;
    throw new Error(`${res.status} ${url}`);
  }
  if (unanswered >= NONE) timesGone++;
  unanswered = 0;
  return res;
}

/** A file of the places server, kept in the browser's cache once fetched (not in development). */
async function fetchKept(url: string): Promise<Response> {
  const useCache = !import.meta.env.DEV && typeof caches !== 'undefined';
  const cache = useCache ? await caches.open(TILE_CACHE).catch(() => undefined) : undefined;
  const hit = await cache?.match(cacheKey(url)).catch(() => undefined);
  if (hit?.ok && !remade(hit)) {
    countKept(url, hit);
    return hit;
  }
  fetching(url);
  const res = await ask(url).catch((err: unknown) => { if (hit?.ok) return hit; throw err; });
  if (cache && res !== hit && res.ok) void cache.put(cacheKey(url), res.clone()).then(() => (++added % CHECK ? undefined : trimTiles(cache))).catch(() => {});
  return res;
}

/**
 * Geodata, which gives each tile alone, looks for seconds for a photo before it says that no source has it. Without HTTP/2 a browser
 * asks a server six files at a time: with no more than so many fine photos among them, the ground and the trees get by.
 */
const AT_ONCE = 4;
let asking = 0;
const turns: (() => void)[] = [];
async function inTurn<T>(ask: () => Promise<T>): Promise<T> {
  if (asking >= AT_ONCE) await new Promise<void>((go) => { turns.push(go); });
  else asking++;
  try {
    return await ask();
  } finally {
    const next = turns.shift();
    if (next) next(); else asking--;
  }
}

/** Seconds until a tile or photo is asked for again whose server did not answer. One it does not have is not. */
const AGAIN = 15;
/** What a layer knows of a tile; again: its server did not answer, and when to ask once more (later). */
export interface Asked { again?: { at: number; gone: number } }
/** For a tile whose server did not answer; clock: the layer's, s. */
export const later = (clock: number) => ({ at: clock + AGAIN, gone: timesGone });
/** Whether to ask for it once more: after AGAIN, or as soon as a server that was gone is back. */
export const isDue = ({ again }: Asked, clock: number) => !!again && (clock > again.at || (again.gone !== timesGone && unanswered < NONE));

/** Tiles being read, and when the last one was in, ms; 0: none yet. */
let reading = 0, lastCame = 0;
async function read<T>(body: Promise<T>): Promise<T> {
  reading++;
  try {
    return await body;
  } finally {
    reading--;
    lastCame = performance.now();
  }
}

type Pack = Map<string, Uint8Array<ArrayBuffer>>;
/** The packs read last, the newest at the end: a pack's tiles are asked for one after the other. */
const packs = new Map<string, Promise<Pack | undefined>>(), AT_HAND = 24;
async function readFrom(url: string): Promise<Pack | undefined> {
  const pack = packs.get(url) ?? fetchKept(url).then(async (res) => (isTile(res) ? readPack(new Uint8Array(await read(res.arrayBuffer()))) : undefined));
  packs.delete(url);
  packs.set(url, pack);
  if (packs.size > AT_HAND) packs.delete(packs.keys().next().value!);
  const tiles = await pack.catch((err: unknown) => { packs.delete(url); throw err; });
  if (!tiles || tiles.size === 1) packs.delete(url); // asked for again; or alone in it, as a city's model of megabytes
  return tiles;
}

/** A tile from the places server (terrain/13/2466/3037.bin); undefined: it has none; rejected: it did not say. of: a map other than the flown one, here and below. */
export async function fetchRemoteTile(file: string, of?: TileSource): Promise<Response | undefined> {
  const at = await remoteTileAt(file, of);
  if (!at) return undefined;
  if (!at.packed) return isFine(file) ? inTurn(() => fetchKept(at.url)) : fetchKept(at.url);
  const tiles = await readFrom(at.url), tile = tiles && tileIn(tiles, file);
  return tile && new Response(tile, { headers: { 'content-type': file.includes('.jpg') ? 'image/jpeg' : 'application/octet-stream' } });
}

const OWN = __OWN_TILES__;
/**
 * The game's own copy of a tile (terrain/13/2466/3037.bin); undefined: not fetched; rejected: no answer. Asked only in the
 * area where it has that layer's and zoom's: asking for each tile, and then the places server, was some
 * 600 requests for nothing in one flight over Boston, each a wait on a phone.
 */
export async function fetchOwnTile(file: string): Promise<Response | undefined> {
  const [layer, zoom, column, row] = file.split('/'), area = OWN[`${layer}/${zoom}`], x = parseInt(column, 10), y = parseInt(row, 10);
  if (!area || x < area[0] || x > area[1] || y < area[2] || y > area[3]) return undefined;
  const res = await fetch(`tiles/${file}`);
  if (res.status >= 500) throw new Error(`${res.status} ${file}`);
  return res;
}

/** The first source's file that is one; undefined: none has it; rejected: none of those that answered, and another did not. */
async function firstOf(is: (res: Response) => boolean, ...sources: (() => Promise<Response | undefined>)[]): Promise<Response | undefined> {
  const silent: unknown[] = [];
  for (const source of sources) {
    const res = await source().catch((err: unknown) => { silent.push(err); return undefined; });
    if (res && is(res)) return res;
  }
  if (silent.length) throw silent[0];
  return undefined;
}

/** A photo past the finest heights (imagery/17/…): a coarser one stands in for it. */
const isFine = (file: string) => file.startsWith('imagery/') && parseInt(file.slice(8), 10) > MAX_TERRAIN_ZOOM;
/** Of those waited for, the fine photos, and since when there are any, ms. */
let waiting = 0, fine = 0, fineSince = 0;
/** The world's tile files on their way, photos too: what is drawn isn't all there yet. */
export const tilesOnTheWay = () => waiting;
/** Counts something else that what is drawn still lacks with them, until it is there. */
export async function whileWaiting<T>(coming: Promise<T>): Promise<T> {
  waiting++;
  try { return await coming; } finally { waiting--; }
}
const SILENCE_MS = 3000;
/**
 * Whether the loading screen waits for tiles: not for fine photos alone once nothing came for SILENCE_MS, as there may be none.
 * What comes slowly is waited for, and a server that has given nothing yet.
 */
export const tilesAwaited = (now = performance.now()) => waiting > fine || (fine > 0 && (reading > 0 || !lastCame || now - Math.max(lastCame, fineSince) < SILENCE_MS));

/** The photo of a tile (13/2466/3037): the place's own (FieldMap.bundledTiles), the game's, or the places server's; undefined: there is none; rejected: the server did not say, and may have it later. */
export async function fetchPhoto(name: string, bundled?: FieldMap['bundledTiles'], of?: TileSource): Promise<Blob | undefined> {
  const counts = isFine(`imagery/${name}`) ? 1 : 0;
  waiting++;
  if (counts && !fine) fineSince = performance.now();
  fine += counts;
  try {
    return await photoFile(name, bundled, of);
  } finally {
    waiting--;
    fine -= counts;
  }
}

async function photoFile(name: string, bundled?: FieldMap['bundledTiles'], of?: TileSource): Promise<Blob | undefined> {
  const kept = bundled?.get(`tiles/imagery/${name}.jpg`);
  const photo = await firstOf((res) => res.ok && !!res.headers.get('content-type')?.startsWith('image/'),
    async () => (kept ? askPlace(kept) : undefined), () => fetchOwnTile(`imagery/${name}.jpg`), () => fetchRemoteTile(`imagery/${name}.jpg?v=${WORLD_PHOTO_VERSION}`, of));
  return photo && read(photo.blob());
}

/**
 * A layer's tile (tiles/<layer>/<name>.bin): the game's own copy, else the places server's; undefined:
 * neither has it; rejected: one did not say, and may have it later (isDue). version: its format's, asked for by address, as the browser keeps those of before.
 */
export async function fetchTileFile(layer: string, name: string, version?: number, of?: TileSource): Promise<ArrayBuffer | undefined> {
  waiting++;
  try {
    const path = `${layer}/${name}.bin${version ? `?v=${version}` : ''}`;
    const file = await firstOf(isTile, () => fetchOwnTile(path), () => fetchRemoteTile(path, of));
    return file && await read(file.arrayBuffer());
  } finally {
    waiting--;
  }
}

/** A place's skyline (FieldMap.skyline): its city tiles, by name (city/14/4957/6058.bin); undefined: it can't be read. */
export async function fetchSkyline(file: string): Promise<Pack | undefined> {
  waiting++;
  try {
    const { ok, body } = await placeFetch(file);
    if (!ok || !body) throw new Error(`No ${file}`);
    return readPack(new Uint8Array(await new Response(body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
  } catch (err) {
    reportMissing(file, err);
    return undefined;
  } finally {
    waiting--;
  }
}

/**
 * True when ground heights are there for all four corners of this tile: the map's own terrain
 * within reach (m, either way from its origin), the world's streamed ground beyond.
 */
export function groundUnder(map: FieldMap | undefined, reach: number, tile: TileKey): boolean {
  if (!map?.origin) return false;
  const r = tileRect(map.origin, tile);
  const inLocal = (x: number, z: number) => Math.abs(x) < reach && Math.abs(z) < reach;
  for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1]]) {
    if (inLocal(x, z)) continue;
    if (map.world?.heightAt(x, z) === undefined) return false;
  }
  return true;
}

const isPaving = (s: Structure) => s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron';
/** The map's runways, taxiways and aprons, for onPaving. */
export const pavingOf = (map: FieldMap | undefined): Structure[] => (map ? map.structures.filter(isPaving) : []);

/** How far from paving (m): past a runway's ends, beside it, and round a taxiway or apron. */
export interface Clearance { ends: number; sides: number; other: number }

/** True when (x, z) lies on a runway, taxiway or apron, or within its clearance. */
export function onPaving(structures: readonly Structure[], x: number, z: number, clear: Clearance): boolean {
  for (const s of structures) {
    if (!isPaving(s)) continue;
    const h = s.heading ?? 0;
    const sin = Math.sin(h), cos = Math.cos(h);
    const dx = x - s.x, dz = z - s.z;
    const along = dx * sin + dz * cos;
    const across = dx * cos - dz * sin;
    const marginL = s.kind === 'runway' ? clear.ends : clear.other;
    const marginW = s.kind === 'runway' ? clear.sides : clear.other;
    if (Math.abs(along) < s.length / 2 + marginL && Math.abs(across) < s.width / 2 + marginW) return true;
  }
  return false;
}
