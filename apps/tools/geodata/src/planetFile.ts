// Single tiles out of a file with the tiles of the whole world (PMTiles, version 3: https://github.com/protomaps/PMTiles), read
// over the network a part at a time: its index says where each tile is, so a place needs some megabytes of a file of 90 GB.
// As a program it tries that on OpenFreeMap's weekly file, and says what it read and how long it took; nothing is kept:
//   node apps/tools/geodata/src/planetFile.ts 42.1 -70.7 [--side 8]   8 x 8 tiles of zoom 14 round there
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { help } from '../../../../scripts/help.ts';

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

if (import.meta.main) {
  help(import.meta.url);
  const { values, positionals: [lat, lon] } = parseArgs({ args: process.argv.slice(2).map((a) => (/^-\d/.test(a) ? ` ${a}` : a)), allowPositionals: true, options: { side: { type: 'string', default: '8' } } });
  const list = await fetch(`${FILES}files.txt`);
  if (!list.ok) throw new Error(`the list of files: HTTP ${list.status}`);
  const file = newestPlanet(await list.text());
  if (!file) throw new Error('no planet in the list of files');
  let bytes = 0;
  const waits: number[] = [], n = 2 ** 14, phi = Number(lat) * Math.PI / 180, side = Number(values.side);
  const planet = await openPlanet(async (at, length) => {
    const asked = performance.now(), answer = await fetch(FILES + file, { headers: { Range: `bytes=${at}-${at + length - 1}` } });
    if (answer.status !== 206) { // the whole file: not that
      await answer.body?.cancel();
      throw new Error(`no part of the file is given: HTTP ${answer.status}`);
    }
    const data = Buffer.from(await answer.arrayBuffer());
    if (data.length !== length) throw new Error(`${data.length} bytes for ${length}`);
    bytes += length;
    waits.push(performance.now() - asked);
    return data;
  });
  const x0 = Math.floor((Number(lon) + 180) / 360 * n - side / 2), y0 = Math.floor((1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2 * n - side / 2);
  let there = 0;
  const started = performance.now();
  for (let i = 0; i < side * side; i++) if (await planet(14, x0 + i % side, y0 + Math.floor(i / side))) there++; // one at a time: a guest there
  waits.sort((a, b) => a - b);
  console.log(`${file}\n${there} of ${side * side} tiles, ${waits.length} parts, ${(bytes / 1e6).toFixed(1)} MB in ${((performance.now() - started) / 1000).toFixed(1)} s; a part ${Math.round(waits[waits.length >> 1])} ms, at most ${Math.round(waits.at(-1)!)}`);
}
