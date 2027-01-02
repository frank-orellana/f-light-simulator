// Single tiles out of a file of the whole world: only the parts they need are read.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { newestPlanet, openPlanet, readIndex, tileNumber, type Entry } from '../src/planetFile.ts';

test('a tile\'s number in the file, as the format\'s own examples have it', () => {
  assert.deepEqual([[0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0], [2, 0, 0]].map(([z, x, y]) => tileNumber(z, x, y)), [0, 1, 2, 3, 4, 5]);
  assert.equal(tileNumber(12, 3423, 1763), 19078479);
  const all = new Set(Array.from({ length: 4 ** 5 }, (_, i) => tileNumber(5, i % 32, i >> 5)));
  assert.deepEqual([all.size, Math.min(...all), Math.max(...all)], [1024, 341, 1364]);
});

const number = (value: number) => {
  const out = [];
  for (; value >= 128; value = Math.floor(value / 128)) out.push(value % 128 + 128);
  return [...out, value];
};
const index = (entries: Entry[]) => gzipSync(Buffer.from([entries.length, ...entries.map((e, i) => e.tile - (entries[i - 1]?.tile ?? 0)), ...entries.map((e) => e.run), ...entries.map((e) => e.length),
  ...entries.map((e, i) => (i && e.at === entries[i - 1].at + entries[i - 1].length ? 0 : e.at + 1))].flatMap(number)));

/** Three tiles of zoom 14, the last one for two places, behind an index of their own, far apart in the file. */
function made() {
  const places = [[4960, 6070], [4961, 6070], [5000, 6100]].map(([x, y]) => ({ x, y, tile: tileNumber(14, x, y) })).sort((a, b) => a.tile - b.tile);
  const data = places.map(({ x, y }) => gzipSync(`${x}/${y}`));
  const entries: Entry[] = [];
  let at = 300; // not at the start: an offset of its own
  for (const [i, { tile }] of places.entries()) { entries.push({ tile, run: i === 2 ? 2 : 1, at, length: data[i].length }); at += data[i].length; }
  const leaf = index(entries), root = index([{ tile: 1, run: 1, at: 0, length: 5 }, { tile: entries[0].tile, run: 0, at: 0, length: leaf.length }]);
  const file = Buffer.alloc(5000), head: [number, number][] = [[8, 127], [16, root.length], [40, 1000], [48, leaf.length], [56, 2000]];
  file.write('PMTiles', 0, 'latin1');
  file[7] = 3;
  for (const [field, value] of head) file.writeBigUInt64LE(BigInt(value), field);
  file[97] = file[98] = 2;
  file[99] = 1;
  root.copy(file, 127);
  leaf.copy(file, 1000);
  data.forEach((d, i) => d.copy(file, 2000 + entries[i].at));
  return { file, places };
}

test('each tile comes as it was put in, with its index read once, and nothing where there is none', async () => {
  const { file, places } = made(), read: number[] = [];
  const planet = await openPlanet(async (at, length) => { read.push(at); return file.subarray(at, at + length); });
  for (const { x, y } of places) assert.equal(String(await planet(14, x, y)), `${x}/${y}`);
  assert.equal(await planet(14, 1, 1), undefined);
  assert.equal(await planet(14, 16000, 16000), undefined);
  assert.deepEqual(read.slice(0, 3), [0, 127, 1000]);
  assert.equal(read.length, 6, 'the head, two indexes and three tiles');
});

test('a part that failed is asked for again, and another kind of file is refused', async () => {
  const { file, places: [{ x, y }] } = made();
  let down = false;
  const planet = await openPlanet(async (at, length) => { if (down) throw new Error('no line'); return file.subarray(at, at + length); });
  down = true;
  await assert.rejects(planet(14, x, y), /no line/);
  down = false;
  assert.equal(String(await planet(14, x, y)), `${x}/${y}`);
  await assert.rejects(openPlanet(async (at, length) => Buffer.alloc(length)), /no PMTiles/);
  assert.throws(() => readIndex(Buffer.from([2, 1])), /too soon/);
});

test('the newest run of the planet, not of Monaco', () => {
  const list = ['areas/planet/20261227_080001_pt/tiles.pmtiles', 'areas/planet/20261220_080001_pt/tiles.pmtiles', 'areas/planet/20270103_080001_pt/done', 'areas/monaco/20270101_033001_pt/tiles.pmtiles'];
  assert.equal(newestPlanet(list.join('\n')), list[0]);
  assert.equal(newestPlanet(''), undefined);
});
