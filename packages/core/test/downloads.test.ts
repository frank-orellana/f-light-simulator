import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDownloads, downloadKind } from '../src/downloads.ts';

test('a file\'s kind comes from its address, the same for the game\'s own, the store\'s and the apps\'', () => {
  const store = 'https://maps.test/';
  for (const [url, kind] of [
    ['https://game.test/play/', 'code'], ['https://game.test/play/assets/index-BX1.js', 'code'], ['flight://game/assets/main.css', 'code'],
    ['https://game.test/models/aircraft/cadet.glb', 'aircraft'], ['https://game.test/models/aircraft/cadet-thumb.png', 'pictures'],
    ['https://game.test/models/props/birchTree-low.glb', 'objects'], ['https://game.test/trees/near-high.glb', 'trees'],
    ['https://game.test/ground/detail.png', 'ground'], ['https://game.test/icon-192.png', 'pictures'],
    [`${store}kbos/place.json`, 'data'], [`${store}kbos/buildings.json`, 'buildings'], [`${store}kbos/near.jpg`, 'photo'],
    [`${store}kbos/terrain.bin`, 'ground'], [`${store}kbos/skyline.bin`, 'buildings'], [`${store}kbos/streets.bin`, 'streets'],
    [`${store}kbos/trees.bin`, 'trees'], [`${store}kbos/water.json`, 'water'], [`${store}previews/kbos-0a1b2c3d.webp`, 'pictures'],
    [`${store}packs/8/photo/15/10/12.pack`, 'photo'], [`${store}packs/8/ground/13/10/12.pack`, 'ground'],
    [`${store}packs/8/city/14/10/12.pack`, 'buildings'], [`${store}packs/8/features/14/10/12.pack`, 'features'], [`${store}packs/8.json`, 'data'],
    ['flight://game/places-dev/tiles/imagery/15/1/2.jpg?v=3', 'photo'], [`${store}tiles/aeroways/14/1/2.bin`, 'streets'],
    [`${store}something.bin`, 'other'],
  ]) assert.equal(downloadKind(url), kind, url);
});

test('sums by kind, and the seconds with something on its way counted once', () => {
  const sums = createDownloads(), file = { url: 'https://a.test/x.js', bytes: 1000 };
  sums.network({ ...file, start: 0, end: 1000, firstByte: 20 });
  sums.network({ ...file, start: 500, end: 1500, firstByte: 41 });
  sums.network({ ...file, start: 3000, end: 4000 });
  sums.network({ ...file, start: 5000, end: 5500, kind: 'later' });
  assert.equal(sums.totals().seconds, 3);
  sums.network({ ...file, start: 2000, end: 6000, bytes: undefined }); // over the last two
  assert.deepEqual(sums.totals(), { seconds: 5.5, kinds: { code: { files: 4, bytes: 3000 }, later: { files: 1, bytes: 1000 } }, firstByte: 31, unsized: 1 });
});

test('a file that ended before it began, as Chrome has it of a worker\'s script, takes no time off', () => {
  const sums = createDownloads();
  sums.network({ url: 'https://a.test/worker.js', start: 9000, end: 3000, bytes: 1000 });
  assert.equal(sums.totals().seconds, 0);
  sums.network({ url: 'https://a.test/x.js', start: 9500, end: 10_500, bytes: 1000 });
  assert.equal(sums.totals().seconds, 1);
});

test('what was kept, failed and was asked for again; take() starts over but knows what had failed', () => {
  const sums = createDownloads(), url = 'https://a.test/near.jpg';
  sums.cached(500);
  sums.app();
  sums.missing('https://a.test/none.bin');
  sums.failed(url);
  assert.deepEqual(sums.take(), { seconds: 0, kinds: {}, cached: { files: 1, bytes: 500 }, app: 1, missing: 1, failed: 1 });
  sums.failed(url);
  sums.network({ url, start: 0, end: 100, bytes: 10 });
  sums.network({ url, start: 0, end: 100, bytes: 10 });
  assert.deepEqual(sums.take(), { seconds: 0.1, kinds: { photo: { files: 2, bytes: 20 } }, failed: 1, retried: 2 });
  assert.deepEqual(sums.take(), { seconds: 0, kinds: {} });
});
