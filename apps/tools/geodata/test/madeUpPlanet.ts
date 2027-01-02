// A small file of the whole world's map data (planetFile.ts) with made-up tiles, and OpenFreeMap's site with that file on it.
import { gzipSync } from 'node:zlib';
import type { Entry } from '../src/planetFile.ts';

const number = (value: number) => {
  const out = [];
  for (; value >= 128; value = Math.floor(value / 128)) out.push(value % 128 + 128);
  return [...out, value];
};
const index = (entries: Entry[]) => gzipSync(Buffer.from([entries.length, ...entries.map((e, i) => e.tile - (entries[i - 1]?.tile ?? 0)), ...entries.map((e) => e.run), ...entries.map((e) => e.length),
  ...entries.map((e, i) => (i && e.at === entries[i - 1].at + entries[i - 1].length ? 0 : e.at + 1))].flatMap(number)));

/** The tiles, the lowest number (tileNumber) first, `run` in a row the same, behind an index of their own; each of the parts far apart. */
export function madeUpPlanet(tiles: { tile: number; run?: number; data: string | Uint8Array }[]): Buffer {
  const data = tiles.map((t) => gzipSync(t.data)), entries: Entry[] = [];
  let at = 300; // not at the start: an offset of its own
  for (const [i, { tile, run = 1 }] of tiles.entries()) { entries.push({ tile, run, at, length: data[i].length }); at += data[i].length; }
  const leaf = index(entries), root = index([...(tiles[0].tile ? [{ tile: 0, run: 1, at: 0, length: 5 }] : []), { tile: tiles[0].tile, run: 0, at: 0, length: leaf.length }]);
  const file = Buffer.alloc(2000 + at), head: [number, number][] = [[8, 127], [16, root.length], [40, 1000], [48, leaf.length], [56, 2000], [64, at]];
  file.write('PMTiles', 0, 'latin1');
  file[7] = 3;
  for (const [field, value] of head) file.writeBigUInt64LE(BigInt(value), field);
  file[97] = file[98] = 2;
  file[99] = 1;
  root.copy(file, 127);
  leaf.copy(file, 1000);
  data.forEach((d, i) => d.copy(file, 2000 + entries[i].at));
  return file;
}

/** What the site says to that request, its files by their version; undefined: not a request to it. */
export function planetSite(files: Record<string, Buffer>, url: string, how?: RequestInit): Response | undefined {
  if (!url.startsWith('https://btrfs.openfreemap.com/')) return undefined;
  if (url.endsWith('/files.txt')) return new Response(Object.keys(files).map((version) => `areas/planet/${version}/tiles.pmtiles`).join('\n'));
  const file = files[url.split('/')[5]], [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(how?.headers).get('range') ?? '') ?? [];
  return file && from ? new Response(new Uint8Array(file.subarray(Number(from), Number(to) + 1)), { status: 206 }) : new Response(null, { status: 404 });
}
