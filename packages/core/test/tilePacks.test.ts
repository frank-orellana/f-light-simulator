import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packOf, readPack, tileIn, writePack } from '../src/tilePacks.ts';

test('neighbours of a group share a pack; photos, heights and a city have their own', () => {
  const pack = 'features/14/2475/3029.pack';
  for (const tile of ['trees/14/4950/6058.bin', 'trees/14/4951/6059.bin?v=2', 'buildings/14/4950/6059.bin', 'water/14/4951/6058.bin']) assert.equal(packOf(tile), pack, tile);
  assert.equal(packOf('trees/14/4952/6059.bin'), 'features/14/2476/3029.pack');
  assert.deepEqual(['terrain/13/1/3.bin', 'imagery/13/1/3.jpg', 'city/14/5/7.bin'].map(packOf), ['ground/13/0/1.pack', 'photo/13/0/1.pack', 'city/14/5/7.pack']);
});

test('a pack gives back its tiles, and is the same file in whatever order they came', () => {
  const tiles: [string, Uint8Array][] = [['trees/14/4/7.bin', Uint8Array.of(1, 2, 3)], ['piers/14/5/7.bin', new Uint8Array()], ['streets/14/4/6.bin', Uint8Array.of(9)]];
  const pack = writePack(new Map(tiles)), read = readPack(pack);
  assert.deepEqual(writePack(new Map([...tiles].reverse())), pack);
  assert.equal(read.size, tiles.length);
  for (const [name, data] of tiles) assert.deepEqual([...read.get(name)!], [...data], name);
  assert.deepEqual([...tileIn(read, 'trees/14/4/7.bin?v=3')!], [1, 2, 3]);
  assert.equal(tileIn(read, 'trees/14/5/7.bin'), undefined);
  assert.throws(() => readPack(pack.slice(0, -1)), /cut short/);
  assert.throws(() => readPack(new TextEncoder().encode('<!doctype html>')), /Not a pack/);
});
