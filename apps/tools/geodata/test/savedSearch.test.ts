// The saved searches behind one year's photos (place/savedSearch.ts), with a made-up internet.
import './madeUpInternet.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';

const folder = mkdtempSync(join(tmpdir(), 'saved-search-'));
process.env.F_LIGHT_BUILD_CACHE = join(folder, 'cache');
process.env.F_LIGHT_DATA = join(folder, 'data');
const { bakeSingleImageryTile, resolveSourcesById } = await import('../src/place/worldImagery.ts');
const { getOrBakeWorldTile, tileToRelease } = await import('../src/place/onDemandTiles.ts');
const { openIndex, upsertSources } = await import('../src/db.ts');
const { DEFAULT_SOURCES } = await import('../src/defaultSources.ts');

const db = openIndex(), photos = globalThis.fetch, realNow = Date.now, { warn } = console;
upsertSources(db, DEFAULT_SOURCES);

let registered: string[] = [], tiles: string[] = [], warnings: string[] = [], ended = new Set<string>(), down = false, mapDown = false, refuseAll = false, late = 0, made = 0;
globalThis.fetch = (async (address: string | URL, init?: RequestInit) => {
  const url = String(address);
  if (url.endsWith('/mosaic/register')) {
    registered.push(String(init?.body));
    return down ? new Response(null, { status: 503 }) : Response.json({ searchid: `pc1.${Math.floor(Date.now() / 1000) + 86_400}.${++made}` });
  }
  if (mapDown && url.includes('openfreemap')) return new Response(null, { status: 503 });
  const id = /\/mosaic\/([^/]+)\//.exec(url)?.[1];
  if (!id) return photos(address, init);
  tiles.push(id);
  return refuseAll || ended.has(id) ? new Response(null, { status: 410 }) : photos(address, init);
}) as typeof fetch;
Date.now = () => realNow() + late;
console.warn = (...said: unknown[]) => { warnings.push(said.join(' ')); };
beforeEach(() => { registered = []; tiles = []; warnings = []; ended = new Set(); down = mapDown = refuseAll = false; });
after(() => {
  Object.assign(console, { warn });
  Date.now = realNow;
  db.close();
  rmSync(folder, { recursive: true, force: true });
});
let x = 1000;
/** A photo never asked for before. */
const photo = (id: string) => bakeSingleImageryTile({ z: 17, x: x++, y: 1000 }, resolveSourcesById(db, [id]));
const HOURS = 3_600_000;

test('many photos at once share one registration, which the later ones use again', async () => {
  assert.ok((await Promise.all([photo('us-az-naip-2019'), photo('us-az-naip-2019'), photo('us-az-naip-2019')])).every(Boolean));
  await photo('us-az-naip-2019');
  assert.equal(registered.length, 1);
  assert.equal(new Set(tiles).size, 1);
  const { filter, sortby } = JSON.parse(registered[0]) as { filter: { args: unknown[] }; sortby?: unknown };
  assert.deepEqual(filter.args.slice(1), [{ op: '=', args: [{ property: 'naip:year' }, '2019'] }, { op: '=', args: [{ property: 'naip:state' }, 'az'] }]);
  assert.equal(sortby, undefined);
});

test('two flights: the first named lies on top', async () => {
  const [source] = resolveSourcesById(db, ['us-ut-naip-2011']);
  for (const flights of ['ut-2011,az-2017', 'az-2017,ut-2011']) {
    await bakeSingleImageryTile({ z: 17, x: x++, y: 1000 }, [{ ...source, url: source.url.replace(/\{naip:[^}]*\}/, `{naip:${flights}}`) }]);
  }
  assert.deepEqual(registered.map((body) => (JSON.parse(body) as { sortby: { direction: string }[] }).sortby[0].direction), ['asc', 'desc']);
});

test('a search that ended (410), or is about to, is registered anew, once', async () => {
  await photo('us-ca-naip-2020');
  ended.add(tiles[0]);
  assert.ok((await Promise.all([photo('us-ca-naip-2020'), photo('us-ca-naip-2020')])).every(Boolean));
  assert.equal(registered.length, 2);
  late += 23.9 * HOURS; // six minutes before its end
  tiles = [];
  assert.ok(await photo('us-ca-naip-2020'));
  assert.equal(registered.length, 3);
  assert.equal(new Set(tiles).size, 1);
  assert.deepEqual(warnings, []);
});

test('no registration: said once, not tried again and again, and a photo from the next source is not kept', async () => {
  late += 25 * HOURS;
  down = true;
  const places = join(folder, 'places'), tile = { z: 15, x: 6183, y: 12861 }; // at the Grand Canyon's village
  const file = join(places, 'tiles', 'imagery', '15', '6183', '12861.jpg');
  assert.ok(await getOrBakeWorldTile(db, 'imagery', tile, places), 'from the basemap');
  assert.equal(registered.length, 1);
  assert.equal(tiles.length, 0);
  assert.equal(warnings.filter((w) => w.startsWith('us-az-naip-2019: its photo search could not be registered (HTTP 503)')).length, 1, warnings.join('\n'));
  assert.ok(warnings.some((w) => /imagery\/15\/6183\/12861\.jpg: us-az-naip-2019 did not answer/.test(w)), warnings.join('\n'));
  assert.equal(existsSync(file), false);
  down = false;
  late += HOURS;
  assert.ok(await getOrBakeWorldTile(db, 'imagery', tile, places));
  assert.equal(existsSync(file), true);
});

test('a release stops at a photo whose source does not answer, and takes it once it does', async () => {
  late += 25 * HOURS;
  down = true;
  const places = join(folder, 'places'), village = { z: 15, x: 6182, y: 12861 }, near = { z: 17, x: 24725, y: 51431 };
  for (const tile of [village, near]) { // one the next source has, one none has
    await assert.rejects(tileToRelease(db, 'imagery', tile, places), (e: Error & { code?: number }) => e.code === 502 && /^Not released: us-az-naip-2019 did not answer/.test(e.message));
  }
  assert.ok(await getOrBakeWorldTile(db, 'imagery', village, places), 'the game still gets one');
  down = false;
  late += HOURS;
  for (const tile of [village, near]) assert.ok(await tileToRelease(db, 'imagery', tile, places));
});

test('a release stops at a photo that its bridges and boats could not be taken out of, and takes it once they can', async () => {
  const places = join(folder, 'places'), tile = { z: 15, x: 9372, y: 12532 }; // by the National Mall
  mapDown = true;
  await assert.rejects(tileToRelease(db, 'imagery', tile, places), /^Error: Not released: the bridges and boats could not be taken out of the photo 15\/9372\/12532 \(/);
  assert.ok(await getOrBakeWorldTile(db, 'imagery', tile, places), 'the game still gets it');
  await assert.rejects(tileToRelease(db, 'imagery', tile, places), /Not released/, 'also once it is in the folder');
  mapDown = false;
  assert.ok(await tileToRelease(db, 'imagery', tile, places));
});

test('a photo that could not be made comes as soon as there is a search, whoever registered it', async () => {
  late += 25 * HOURS;
  down = true;
  const tile = { z: 17, x: 24724, y: 51430 }, places = join(folder, 'places'), make = () => getOrBakeWorldTile(db, 'imagery', tile, places);
  assert.equal(await make(), null);
  assert.equal(await make(), null);
  assert.equal(registered.length, 1);
  const ends = Date.now() + 24 * HOURS;
  writeFileSync(join(folder, 'cache', 'photo-searches', 'az-2019.json'), JSON.stringify({ id: 'of-a-build', made: Date.now(), ends }));
  assert.ok(await make());
  assert.deepEqual([...new Set(tiles)], ['of-a-build']);
  assert.equal(registered.length, 1);
});

test('a new search that is refused too is not registered over and over', async () => {
  late += 25 * HOURS;
  refuseAll = true;
  assert.equal(await photo('us-ca-naip-2020'), undefined);
  assert.equal(await photo('us-ca-naip-2020'), undefined);
  assert.equal(registered.length, 2);
  assert.equal(warnings.length, 1, warnings.join('\n'));
});

test('an index of before, with a dated search in it, gets what the search is', async () => {
  db.prepare('UPDATE sources SET sample_url = ? WHERE id = ?').run('https://planetarycomputer.microsoft.com/api/data/v1/mosaic/pc1.1798620780.b2f2/tiles/{z}/{x}/{y}', 'us-az-naip-2019');
  const again = openIndex();
  assert.match(resolveSourcesById(again, ['us-az-naip-2019'])[0].url, /\/mosaic\/\{naip:az-2019\}\/tiles\//);
  again.close();
});
