// Single tiles out of a file of the whole world: only the parts they need are read.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { newestPlanet, openPlanet, planetHere, readIndex, tileNumber } from '../src/planetFile.ts';
import { madeUpPlanet } from './madeUpPlanet.ts';

test('a tile\'s number in the file, as the format\'s own examples have it', () => {
  assert.deepEqual([[0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0], [2, 0, 0]].map(([z, x, y]) => tileNumber(z, x, y)), [0, 1, 2, 3, 4, 5]);
  assert.equal(tileNumber(12, 3423, 1763), 19078479);
  const all = new Set(Array.from({ length: 4 ** 5 }, (_, i) => tileNumber(5, i % 32, i >> 5)));
  assert.deepEqual([all.size, Math.min(...all), Math.max(...all)], [1024, 341, 1364]);
});

/** Three tiles of zoom 14, the last one for two places. */
function made() {
  const places = [[4960, 6070], [4961, 6070], [5000, 6100]].map(([x, y]) => ({ x, y, tile: tileNumber(14, x, y) })).sort((a, b) => a.tile - b.tile);
  return { file: madeUpPlanet(places.map(({ x, y, tile }, i) => ({ tile, run: i === 2 ? 2 : 1, data: `${x}/${y}` }))), places };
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

test('this computer\'s copies: the newest whole one, not one that is still coming in, nor another folder', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'planets-')), { file, places: [{ x, y }] } = made();
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }));
  assert.equal(planetHere(folder), undefined);
  assert.equal(planetHere(''), undefined);
  assert.equal(planetHere(join(folder, 'none')), undefined);
  for (const [name, data] of [['20261220_080001_pt', file], ['20261227_080001_pt', file], ['20270103_080001_pt', file.subarray(0, -1)], ['20270110_080001_pt', file.subarray(0, 50)], ['notes', file]] as const) {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, 'tiles.pmtiles'), data);
  }
  mkdirSync(join(folder, '20270117_080001_pt'));
  const copy = planetHere(folder)!;
  assert.equal(copy.version, '20261227_080001_pt');
  assert.equal(String(await (await openPlanet(copy.read))(14, x, y)), `${x}/${y}`);
  await assert.rejects(copy.read(file.length - 2, 10), /2 bytes for 10/);
});
