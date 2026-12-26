import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AirportList } from '@f-light/core/placeSearch';
import { createApp } from '../src/app.ts';
import { r2Files } from '../src/d1/r2Files.ts';
import { memoryStores } from '../src/stores/index.ts';
import { filePlaceStore, memoryPlaceFiles, type PlaceStore } from '../src/stores/places.ts';

const field = (codes: string[], name: string, city = '') => ({ codes, airport: { code: codes[0], slug: codes[0].toLowerCase(), name, city, lat: 1, lon: 2, elevation_m: 3, runways: [] } });
/** The most important first, as Geodata makes it. */
const list: AirportList = {
  version: 'one',
  airports: [
    field(['LSZH', 'ZRH'], 'Zürich Airport', 'Zürich'), field(['KBOS', 'BOS'], "General Edward Lawrence Logan Int'l", 'Boston'), field(['KZUR'], 'Zurich Field'),
    field(['AB-12'], 'Farm', 'New Zurich'), field(['XBOS'], 'Boston Heliport'), field(['BOST'], 'Elsewhere'), ...Array.from({ length: 30 }, (_, i) => field([`Q${i}`], `Quiet ${i}`)),
  ],
};

const appOf = (places: PlaceStore, allowSearch?: () => Promise<boolean>) => createApp({ stores: { ...memoryStores(), places }, allowedOrigins: [], allowSearch });
const codes = async (places: PlaceStore, q: string) => {
  const res = await appOf(places).request(`/v1/places?q=${encodeURIComponent(q)}`);
  return res.status === 200 ? (await res.json() as { places: { code: string }[] }).places.map((a) => a.code) : res.status;
};
const store = filePlaceStore(memoryPlaceFiles(list));

test('airports are found by code, name and city, the most important first, accents or not', async () => {
  assert.deepEqual(await codes(store, 'zurich'), ['LSZH', 'KZUR', 'AB-12']);
  assert.deepEqual(await codes(store, 'Zürich airp'), ['LSZH']);
  assert.deepEqual(await codes(store, 'zrh'), ['LSZH']);
  assert.deepEqual(await codes(store, 'bos'), ['KBOS', 'XBOS', 'BOST']); // the code itself, then names and cities, then codes that start so
  assert.deepEqual(await codes(store, 'logan boston'), ['KBOS']);
  assert.deepEqual(await codes(store, 'ab-12'), ['AB-12']);
  assert.deepEqual(await codes(store, 'nowhere'), []);
  assert.deepEqual(await codes(store, 'airport'), ['LSZH']); // a word of the names, not of how a line is written
  assert.deepEqual(await codes(store, 'runways'), []);
});

test('a search needs two letters, and never gets more than a few', async () => {
  assert.equal(await codes(store, 'z'), 400);
  assert.equal(await codes(store, ' *-" '), 400);
  assert.equal((await codes(store, 'quiet') as string[]).length, 15);
});

test('a search says enough to show a place, and all of it is a request of its own', async () => {
  const found = await appOf(store).request('/v1/places?q=kzur');
  assert.deepEqual(await found.json(), { places: [{ kind: 'airport', slug: 'kzur', code: 'KZUR', name: 'Zurich Field', city: '', runways: 0 }] });
  assert.match(found.headers.get('cache-control')!, /max-age=86400/);
  for (const { airport } of list.airports) { // after names with letters of two bytes too
    const res = await appOf(store).request(`/v1/places/airport/${airport.slug}`);
    assert.deepEqual(await res.json(), airport);
  }
  for (const none of ['airport/kbo', 'airport/nowhere', 'sight/kbos', 'airport/%22']) assert.equal((await appOf(store).request(`/v1/places/${none}`)).status, 404);
});

test('a new list takes the place of the old one within minutes, and one that is not whole never does', async () => {
  let now = 0;
  const files = memoryPlaceFiles(list), live = filePlaceStore(files, () => now);
  assert.deepEqual(await codes(live, 'zrh'), ['LSZH']);
  memoryPlaceFiles({ version: 'two', airports: [field(['NEW'], 'Näw')] }, files.files);
  assert.deepEqual(await codes(live, 'zrh'), ['LSZH']);
  now += 5 * 60_000;
  assert.deepEqual([await codes(live, 'zrh'), await codes(live, 'naw')], [[], ['NEW']]);
  files.files.set('current.json', '{"version":"three"}');
  now += 5 * 60_000;
  assert.deepEqual(await codes(live, 'naw'), ['NEW']);
});

test('a bucket is read as files are', async () => {
  const { files } = memoryPlaceFiles(list);
  const bucket = r2Files({
    async get(key, options) {
      const bytes = files.has(key) ? Buffer.from(files.get(key)!) : undefined, { offset = 0, length = bytes?.length ?? 0 } = options?.range ?? {};
      return bytes ? { text: async () => bytes.subarray(offset, offset + length).toString() } : null;
    },
  });
  assert.deepEqual(await codes(filePlaceStore(bucket), 'zurich'), ['LSZH', 'KZUR', 'AB-12']);
  assert.deepEqual(JSON.parse((await filePlaceStore(bucket).details('airport', 'xbos'))!), list.airports[4].airport);
});

test('without a list, or past the limit, the search says so', async () => {
  assert.equal(await codes(filePlaceStore(), 'boston'), 503);
  assert.equal(await codes(filePlaceStore({ text: async () => undefined, range: async () => undefined }), 'boston'), 503);
  assert.equal((await appOf(store, async () => false).request('/v1/places?q=boston')).status, 429);
});
