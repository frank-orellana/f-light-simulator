// Single tiles out of a file with the tiles of the whole world (PMTiles, version 3: https://github.com/protomaps/PMTiles), read
// a part at a time: its index says where each tile is, so a place needs some megabytes of a file of 90 GB. The map data of every
// place is from OpenFreeMap's weekly one: the copy on this computer (paths.ts, PLANETS), or else the one on their site.
// As a program it reads a square of tiles, and says how much that was and how long it took; nothing is kept:
//   node apps/tools/geodata/src/planetFile.ts 42.1 -70.7 [--side 8] [--site]   8 x 8 tiles of zoom 14 round there; --site: not from this computer's copy
//   ... --compare   each of them with the same one of OpenFreeMap's tile server, of the same week (one request a tile: keep it small)
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { help } from '../../../../scripts/help.ts';
import { PLANETS, UA } from './paths.ts';

/** So many bytes of the file from there. */
export type ReadPart = (at: number, length: number) => Promise<Buffer>;

/** The number of a tile in the file: all of the zooms before it, then its place on the curve that goes through its own. */
export function tileNumber(z: number, x: number, y: number): number {
  let number = (4 ** z - 1) / 3;
  for (let side = 2 ** (z - 1); side >= 1; side /= 2) {
    const right = (x & side) > 0 ? 1 : 0, down = (y & side) > 0 ? 1 : 0;
    number += side * side * ((3 * right) ^ down);
    if (!down) {
      if (right) [x, y] = [side - 1 - x, side - 1 - y];
      [x, y] = [y, x];
    }
  }
  return number;
}

/** Tiles from `tile` on, `run` of them, all with the same bytes; run 0: the index of those from there on. */
export interface Entry { tile: number; run: number; at: number; length: number }

export function readIndex(data: Buffer): Entry[] {
  let at = 0;
  const number = () => {
    for (let value = 0, by = 1; ; by *= 128) {
      const byte = data[at++];
      if (byte === undefined) throw new Error('an index that ends too soon');
      value += (byte & 127) * by;
      if (byte < 128) return value;
    }
  };
  const entries: Entry[] = Array.from({ length: number() }, () => ({ tile: 0, run: 0, at: 0, length: 0 }));
  let tile = 0;
  for (const e of entries) e.tile = tile += number();
  for (const e of entries) e.run = number();
  for (const e of entries) e.length = number();
  for (const [i, e] of entries.entries()) {
    const from = number(); // 0: right after the one before
    e.at = from || !i ? from - 1 : entries[i - 1].at + entries[i - 1].length;
  }
  return entries;
}

/** The last entry that begins at this tile or before it. */
function entryOf(entries: readonly Entry[], tile: number): Entry | undefined {
  let low = 0, high = entries.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (entries[middle].tile <= tile) low = middle + 1; else high = middle;
  }
  return entries[low - 1];
}

const HEADER = 127, GZIP = 2, PLAIN = 1, VECTOR = 1;

/** Opens such a file. Its tiles come unpacked; undefined: it has none there. */
export async function openPlanet(read: ReadPart) {
  const head = await read(0, HEADER);
  if (head.toString('latin1', 0, 7) !== 'PMTiles' || head[7] !== 3) throw new Error('no PMTiles file of version 3');
  if (head[99] !== VECTOR) throw new Error(`no vector tiles in it (${head[99]})`);
  const field = (at: number) => Number(head.readBigUInt64LE(at));
  const root = { at: field(8), length: field(16) }, leaves = field(40), tiles = field(56);
  const unpacked = (data: Buffer, how: number) => {
    if (how !== GZIP && how !== PLAIN) throw new Error(`packed in a way not read here (${how})`);
    return how === GZIP ? gunzipSync(data) : data;
  };
  const indexAt = async (at: number, length: number) => readIndex(unpacked(await read(at, length), head[97]));
  const first = await indexAt(root.at, root.length), further = new Map<number, Promise<Entry[]>>();
  return async (z: number, x: number, y: number): Promise<Buffer | undefined> => {
    const tile = tileNumber(z, x, y);
    let entry = entryOf(first, tile);
    for (let depth = 0; entry && !entry.run; depth++) {
      if (depth === 3) throw new Error('an index within an index without end');
      const { at, length } = entry;
      let index = further.get(at);
      if (!index) further.set(at, index = indexAt(leaves + at, length));
      index.catch(() => further.delete(at)); // asked again the next time
      entry = entryOf(await index, tile);
    }
    return entry && tile < entry.tile + entry.run ? unpacked(await read(tiles + entry.at, entry.length), head[98]) : undefined;
  };
}

const FILES = 'https://btrfs.openfreemap.com/';
/** The newest run of the whole planet in the site's list of files. */
export function newestPlanet(list: string): string | undefined {
  return list.split(/\s+/).filter((file) => /^areas\/planet\/\d{8}_\d{6}_pt\/tiles\.pmtiles$/.test(file)).sort().at(-1);
}

/** A planet file to read: which run of it, and its parts. */
export interface PlanetFile { version: string; read: ReadPart }

/** The newest whole one in that folder; one that is still coming in is passed over. */
export function planetHere(folder = PLANETS): PlanetFile | undefined {
  if (!folder || !existsSync(folder)) return undefined;
  for (const version of readdirSync(folder).filter((name) => /^\d{8}_\d{6}_pt$/.test(name)).sort().reverse()) {
    const path = join(folder, version, 'tiles.pmtiles');
    if (!existsSync(path)) continue;
    const file = openSync(path, 'r'), head = Buffer.alloc(HEADER);
    const ends = readSync(file, head, 0, HEADER, 0) === HEADER ? Number(head.readBigUInt64LE(56)) + Number(head.readBigUInt64LE(64)) : Infinity;
    if (fstatSync(file).size >= ends) {
      return { version, read: async (at, length) => {
        const data = Buffer.alloc(length), got = readSync(file, data, 0, length, at);
        if (got !== length) throw new Error(`${path}: ${got} bytes for ${length}`);
        return data;
      } };
    }
    closeSync(file);
  }
  return undefined;
}

/** The newest one on OpenFreeMap's site, read from there. */
export async function planetOnSite(): Promise<PlanetFile> {
  const headers = { 'User-Agent': UA }, list = await fetch(`${FILES}files.txt`, { headers });
  if (!list.ok) throw new Error(`OpenFreeMap's list of files: HTTP ${list.status}`);
  const file = newestPlanet(await list.text());
  if (!file) throw new Error('no planet in OpenFreeMap\'s list of files');
  return { version: file.split('/')[2], read: async (at, length) => {
    const answer = await fetch(FILES + file, { headers: { ...headers, Range: `bytes=${at}-${at + length - 1}` } });
    if (answer.status !== 206) { // the whole file: not that
      await answer.body?.cancel();
      throw new Error(`OpenFreeMap's ${file} gives no part of itself: HTTP ${answer.status}`);
    }
    const data = Buffer.from(await answer.arrayBuffer());
    if (data.length !== length) throw new Error(`OpenFreeMap's ${file}: ${data.length} bytes for ${length}`);
    return data;
  } };
}

type Planet = Awaited<ReturnType<typeof openPlanet>>;
let here: Promise<Planet> | undefined, onSite: Promise<Planet> | undefined;
/** A tile of the planet, unpacked; undefined: there is none. offline: from this computer's copy or not at all. */
export async function planetTile({ z, x, y }: { z: number; x: number; y: number }, offline = false): Promise<Buffer | undefined> {
  const copy = here ? undefined : planetHere();
  if (copy) here = openPlanet(copy.read);
  if (here) return (await here)(z, x, y);
  if (offline) throw new Error('offline, not cached, and no planet file on this computer');
  const planet = onSite ??= planetOnSite().then(({ read }) => openPlanet(read));
  try {
    return await (await planet)(z, x, y);
  } catch (err) { // the next time from the list on: a run of some weeks ago is gone from there
    if (onSite === planet) onSite = undefined;
    throw err;
  }
}

if (import.meta.main) {
  help(import.meta.url);
  const { values, positionals: [lat, lon] } = parseArgs({
    args: process.argv.slice(2).map((a) => (/^-\d/.test(a) ? ` ${a}` : a)), allowPositionals: true,
    options: { side: { type: 'string', default: '8' }, site: { type: 'boolean', default: false }, compare: { type: 'boolean', default: false } },
  });
  const copy = values.site ? undefined : planetHere(), { version, read } = copy ?? await planetOnSite();
  let bytes = 0;
  const waits: number[] = [], n = 2 ** 14, phi = Number(lat) * Math.PI / 180, side = Number(values.side);
  const planet = await openPlanet(async (at, length) => {
    const asked = performance.now(), data = await read(at, length);
    bytes += length;
    waits.push(performance.now() - asked);
    return data;
  });
  const x0 = Math.floor((Number(lon) + 180) / 360 * n - side / 2), y0 = Math.floor((1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2 * n - side / 2);
  const tiles: { x: number; y: number; data?: Buffer }[] = [], started = performance.now();
  for (let i = 0; i < side * side; i++) { // one at a time: a guest there
    const x = x0 + i % side, y = y0 + Math.floor(i / side);
    tiles.push({ x, y, data: await planet(14, x, y) });
  }
  const took = (performance.now() - started) / 1000;
  waits.sort((a, b) => a - b);
  console.log(`${version}, ${copy ? 'this computer\'s copy' : 'on OpenFreeMap\'s site'}\n${tiles.filter((t) => t.data).length} of ${side * side} tiles, ${waits.length} parts, ${(bytes / 1e6).toFixed(1)} MB in ${took.toFixed(1)} s; a part ${Math.round(waits[waits.length >> 1])} ms, at most ${Math.round(waits.at(-1)!)}`);
  if (values.compare) {
    let same = 0;
    for (const { x, y, data } of tiles) {
      const answer = await fetch(`https://tiles.openfreemap.org/planet/${version}/14/${x}/${y}.pbf`, { headers: { 'User-Agent': UA } });
      if (!answer.ok && answer.status !== 404) throw new Error(`the tile server: HTTP ${answer.status}`);
      const theirs = answer.ok ? Buffer.from(await answer.arrayBuffer()) : Buffer.alloc(0);
      if (theirs.equals(data ?? Buffer.alloc(0))) same++;
      else console.log(`14/${x}/${y}: ${data?.length ?? 0} bytes here, ${theirs.length} there`);
      await new Promise((go) => { setTimeout(go, 100); });
    }
    console.log(`${same} of ${tiles.length} the same as the tile server's, byte by byte`);
    if (same < tiles.length) process.exitCode = 1;
  }
}
