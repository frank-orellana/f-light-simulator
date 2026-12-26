import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { AirportList } from '@f-light/core/airportSearch';
import { createApp } from '../src/app.ts';
import { airportListSql, d1AirportStore } from '../src/d1/airportStore.ts';
import { memoryAirportStore, type AirportStore } from '../src/stores/airports.ts';
import { memoryStores } from '../src/stores/index.ts';
import { sqliteD1 } from './sqliteD1.ts';

const field = (codes: string[], name: string, city = '') => ({ codes, airport: { code: codes[0], slug: codes[0].toLowerCase(), name, city, lat: 1, lon: 2, elevation_m: 3, runways: [] } });
/** The most important first, as Geodata makes it. */
const list: AirportList = {
  version: 'one',
  airports: [
    field(['LSZH', 'ZRH'], 'Zürich Airport', 'Zürich'), field(['KBOS', 'BOS'], "General Edward Lawrence Logan Int'l", 'Boston'), field(['KZUR'], 'Zurich Field'),
    field(['AB-12'], 'Farm', 'New Zurich'), field(['XBOS'], 'Boston Heliport'), field(['BOST'], 'Elsewhere'), ...Array.from({ length: 30 }, (_, i) => field([`Q${i}`], `Quiet ${i}`)),
  ],
};

const loaded = (of: AirportList) => {
  const db = sqliteD1();
  for (const sql of airportListSql(of)) db.raw.exec(sql);
  return db;
};
const appOf = (airports: AirportStore, allowSearch?: () => Promise<boolean>) => createApp({ stores: { ...memoryStores(), airports }, allowedOrigins: [], allowSearch });
const codes = async (airports: AirportStore, q: string) => {
  const res = await appOf(airports).request(`/v1/airports?q=${encodeURIComponent(q)}`);
  return res.status === 200 ? (await res.json() as { airports: { code: string }[] }).airports.map((a) => a.code) : res.status;
};

for (const [name, store] of [['in memory', memoryAirportStore(list)], ['in D1', d1AirportStore(loaded(list))]] as const) {
  test(`airports are found by code, name and city, the most important first, accents or not (${name})`, async () => {
    assert.deepEqual(await codes(store, 'zurich'), ['LSZH', 'KZUR', 'AB-12']);
    assert.deepEqual(await codes(store, 'Zürich airp'), ['LSZH']);
    assert.deepEqual(await codes(store, 'zrh'), ['LSZH']);
    assert.deepEqual(await codes(store, 'bos'), ['KBOS', 'XBOS', 'BOST']); // the code itself, then names and cities, then codes that start so
    assert.deepEqual(await codes(store, 'logan boston'), ['KBOS']);
    assert.deepEqual(await codes(store, 'ab-12'), ['AB-12']);
    assert.deepEqual(await codes(store, 'nowhere'), []);
    assert.deepEqual(await codes(store, '" OR *'), []); // asked as the word "or", never as a query of its own
  });

  test(`a search needs two letters, and never gets more than a few (${name})`, async () => {
    assert.equal(await codes(store, 'z'), 400);
    assert.equal(await codes(store, ' *-" '), 400);
    assert.equal((await codes(store, 'quiet') as string[]).length, 15);
  });
}

test('an airport comes back whole, and the browser keeps the answer', async () => {
  const res = await appOf(d1AirportStore(loaded(list))).request('/v1/airports?q=kbos');
  assert.deepEqual((await res.json() as { airports: unknown[] }).airports, [list.airports[1].airport]);
  assert.match(res.headers.get('cache-control')!, /max-age=86400/);
});

test('a new list takes the place of the old one, in statements D1 takes', async () => {
  const db = loaded(list), next: AirportList = { version: 'two', airports: Array.from({ length: 900 }, (_, i) => field([`N${i}`], `Näw ${'x'.repeat(200)} ${i}`)) };
  const sql = [...airportListSql(next)];
  assert.ok(sql.every((s) => Buffer.byteLength(s) < 100_000));
  for (const s of sql) db.raw.exec(s);
  const store = d1AirportStore(db);
  assert.deepEqual([await codes(store, 'zurich'), await codes(store, 'n899')], [[], ['N899']]);
  assert.deepEqual({ ...(db.raw as DatabaseSync).prepare('SELECT version FROM airport_list').get() }, { version: 'two' });
});

test('without a list, or past the limit, the search says so', async () => {
  assert.equal(await codes(d1AirportStore(), 'boston'), 503);
  assert.equal(await codes(d1AirportStore(sqliteD1()), 'boston'), 503);
  assert.equal((await appOf(memoryAirportStore(list), async () => false).request('/v1/airports?q=boston')).status, 429);
});
