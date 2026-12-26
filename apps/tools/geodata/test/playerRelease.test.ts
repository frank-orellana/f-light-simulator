import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tileSet } from '../../../../packages/core/src/tileList.ts';
import { tileName, tileOf } from '../../../../packages/core/src/worldTiles.ts';
import { PLACE_SCHEMA } from '../src/place/manifest.ts';
import { markClean } from '../src/place/cleanPhoto.ts';
import { keptWorldTile } from '../src/place/onDemandTiles.ts';
import { playerState, releaseAirports, releaseToPlayers, undoRelease, withdraw } from '../src/place/playerRelease.ts';
import { folderStore, type ReleaseStore } from '../src/place/releaseStore.ts';

const REPO = join(import.meta.dirname, '../../../..');
const near = tileName(tileOf(1, 2, 13)), far = tileName(tileOf(40, 2, 13)), nearLayer = tileName(tileOf(1, 2, 14));

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'player-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of ['packages/core/src/data', 'packages/core/src/race/tracks.ts', 'content/targets.json', 'apps/web/public/places/index.json']) {
    cpSync(join(REPO, f), join(root, f), { recursive: true });
  }
  const built = join(root, 'built'), online = join(root, 'online');
  const store = folderStore(online);
  const build = (version: number, text: string, change: object = {}, slug = 'testfield') => {
    mkdirSync(join(built, slug), { recursive: true });
    writeFileSync(join(built, slug, 'a.bin'), text);
    writeFileSync(join(built, slug, 'place.json'), JSON.stringify({
      schema: PLACE_SCHEMA, id: slug, slug, name: 'Test', kind: 'field', origin: { lat: 1, lon: 2, elevation_m: 0 }, version, worldReach_m: 10000,
      release: { shippable: true, reasons: [] }, bundleIn: [],
      files: [{ path: 'a.bin', bytes: text.length, sha256: createHash('sha256').update(text).digest('hex') }], ...change,
    }));
  };
  const tile = (name: string, text: string, kind = 'imagery') => {
    const file = join(built, 'tiles', kind, `${name}.${kind === 'imagery' ? 'jpg' : 'bin'}`);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, kind === 'imagery' ? markClean(Buffer.from(`--${text}`)) : text); // a photo of today
  };
  const read = (key: string) => {
    if (!existsSync(join(online, key))) return undefined;
    const text = readFileSync(join(online, key), 'latin1');
    return key.endsWith('.jpg') ? text.slice(markClean(Buffer.from('--')).length) : text;
  };
  /** What a player gets: the version in the list, its file, and that both say the same number. */
  const played = (slug = 'testfield') => {
    const index = JSON.parse(read('index.json') ?? '{"places":[]}') as { places: { slug: string; version: number; path: string }[] };
    const entry = index.places.find((p) => p.slug === slug);
    if (!entry) return undefined;
    assert.equal(JSON.parse(read(entry.path)!).version, entry.version);
    return [entry.version, read(entry.path.replace('place.json', 'a.bin'))];
  };
  const release = (slug = 'testfield', to: ReleaseStore = store) => releaseToPlayers(to, slug, async ({ kind, name }) => keptWorldTile(kind, join(built, 'tiles', name)) ?? null, root, built);
  return { store, build, tile, read, played, release, tiles: () => JSON.parse(read('index.json')!).tiles as string };
}

/** The store, stopping at the first file that `stop` picks. */
const breaking = (store: ReleaseStore, stop: (key: string) => boolean): ReleaseStore => ({
  ...store, put: async (key, data, replaces) => { if (stop(key)) throw new Error('stopped'); return store.put(key, data, replaces); },
});

test('Players get each release, and the files of the one before stay as they were', async (t) => {
  const s = setup(t);
  s.build(5, 'one');
  assert.deepEqual([(await s.release()).version, s.played()], [5, [5, 'one']]);
  assert.equal((await s.release()).unchanged, true);
  s.build(6, 'two');
  await s.release();
  assert.deepEqual(s.played(), [6, 'two']);
  assert.equal(s.read('testfield/v5/a.bin'), 'one');
});

test('Undo goes back one version at a time, always under a higher number', async (t) => {
  const s = setup(t);
  for (const [n, text] of [[1, 'one'], [2, 'two'], [3, 'three']] as const) { s.build(n, text); await s.release(); }
  assert.deepEqual(await undoRelease(s.store, 'testfield'), { version: 4, restored: 2, undoTo: 1 });
  assert.deepEqual(s.played(), [4, 'two']);
  assert.deepEqual(await undoRelease(s.store, 'testfield'), { version: 5, restored: 1, undoTo: null });
  assert.deepEqual(s.played(), [5, 'one']);
  await assert.rejects(undoRelease(s.store, 'testfield'), { code: 409 });
  // The next build's own number was used by an undo.
  s.build(4, 'four');
  assert.equal((await s.release()).version, 6);
  assert.deepEqual(s.played(), [6, 'four']);
  assert.equal((await playerState(s.store, 'testfield')).undoTo, 3);
});

test('A release that stops anywhere changes nothing for players, and runs again', async (t) => {
  for (const at of ['tiles/', 'testfield/v2/a.bin', 'testfield/v2/place.json', 'index.json']) {
    await t.test(at, async (t2) => {
      const s = setup(t2);
      s.build(1, 'one');
      await s.release();
      s.build(2, 'two');
      s.tile(near, 'tree');
      const list = s.read('index.json');
      await assert.rejects(s.release('testfield', breaking(s.store, (k) => k.startsWith(at))), /stopped/);
      assert.equal(s.read('index.json'), list);
      assert.deepEqual(s.played(), [1, 'one']);
      assert.equal((await s.release()).version, 2);
      assert.deepEqual(s.played(), [2, 'two']);
      assert.equal((await playerState(s.store, 'testfield')).undoTo, 1);
    });
  }
});

test('Undo knows its way when the history could not be written', async (t) => {
  const s = setup(t);
  for (const n of [1, 2, 3]) { s.build(n, `v${n}`); await s.release(); }
  await assert.rejects(undoRelease(breaking(s.store, (k) => k === 'releases/testfield.json'), 'testfield'), /stopped/);
  assert.deepEqual(await playerState(s.store, 'testfield'), { version: 4, restored: 2, undoTo: 1 });
  s.build(4, 'new');
  assert.equal((await s.release()).version, 5);
});

test('A file that arrives broken, a bad build and a change by someone else are refused', async (t) => {
  const s = setup(t);
  s.build(1, 'one');
  const cut: ReleaseStore = { ...s.store, put: (k, d, r) => s.store.put(k, k.endsWith('a.bin') ? d.subarray(1) : d, r) };
  await assert.rejects(s.release('testfield', cut), { code: 502 });
  s.build(1, 'one', { release: { shippable: false, reasons: ['licence'] } });
  await assert.rejects(s.release(), { code: 403 });
  assert.equal(s.played(), undefined);
  s.build(1, 'one');
  const raced: ReleaseStore = { ...s.store, put: async (k, d, r) => {
    if (k === 'index.json') await s.store.put(k, Buffer.from('{"places":[]}'));
    return s.store.put(k, d, r);
  } };
  await assert.rejects(s.release('testfield', raced), { code: 409 });
});

test('A map is taken down and released again; two at once both arrive', async (t) => {
  const s = setup(t);
  s.build(1, 'one');
  s.build(7, 'other', {}, 'otherfield');
  await Promise.all([s.release(), s.release('otherfield')]);
  assert.deepEqual([s.played(), s.played('otherfield')], [[1, 'one'], [7, 'other']]);
  assert.equal((await withdraw(s.store, 'testfield')).version, null);
  assert.deepEqual([s.played(), s.played('otherfield')], [undefined, [7, 'other']]);
  assert.equal((await s.release()).version, 2);
});

test('Distant scenery: only what is near, in the format of today, beside its licence; only what is new or changed goes up again', async (t) => {
  const s = setup(t);
  s.build(1, 'one');
  s.tile(near, 'a');
  s.tile(near, 'ground', 'terrain');
  s.tile(far, 'x');
  const taxiways = `FLWA\x02${'\0'.repeat(9)}`;
  s.tile(nearLayer, taxiways, 'aeroways');
  s.tile(nearLayer, 'of a format of before', 'buildings');
  const first = await s.release();
  assert.equal(first.tiles, 3);
  assert.ok(first.missing > 100, 'those there are not are counted');
  assert.equal(s.tiles(), 'tiles/1');
  assert.match(s.read('tiles/LICENCE.txt')!, /OpenStreetMap[^]*Open Database License[^]*city\/ +Boston/);
  assert.deepEqual([s.read(`tiles/1/imagery/${near}.jpg`), s.read(`tiles/1/imagery/${far}.jpg`), s.read(`tiles/1/aeroways/${nearLayer}.bin`), s.read(`tiles/1/buildings/${nearLayer}.bin`)], ['a', undefined, taxiways, undefined]);
  s.tile(near, 'b');
  assert.equal((await s.release()).version, 1);
  assert.equal(s.tiles(), 'tiles/2');
  assert.deepEqual([s.read(`tiles/1/imagery/${near}.jpg`), s.read(`tiles/2/imagery/${near}.jpg`), s.read(`tiles/2/terrain/${near}.bin`)], ['a', 'b', undefined]);
  // The game finds each where it is, and knows what there is not; the list of before stays for those who have it.
  const setOf = (list: number, path: string) => tileSet(JSON.parse(s.read(`tiles/${list}.json`)!), path);
  assert.deepEqual([setOf(2, `imagery/${near}.jpg`), setOf(2, `terrain/${near}.bin`), setOf(2, `buildings/${nearLayer}.bin`), setOf(1, `imagery/${near}.jpg`)], ['2', '1', undefined, '1']);
  s.tile(nearLayer, taxiways, 'aeroways');
  assert.deepEqual([(await s.release()).unchanged, s.tiles()], [true, 'tiles/2']);
  assert.deepEqual(s.played(), [1, 'one']);
});

test('The world\'s airports go up beside the maps, once until they change, and stay through a release', async (t) => {
  const { store, build, read, release } = setup(t);
  assert.equal(await releaseAirports(store, '{"airports":[]}'), false); // no list of maps to be beside
  build(1, 'one');
  await release();
  assert.equal(await releaseAirports(store, '{"airports":[1]}'), true);
  assert.equal(await releaseAirports(store, '{"airports":[1]}'), false);
  const named = () => (JSON.parse(read('index.json')!) as { airports: string }).airports;
  assert.equal(read(named()), '{"airports":[1]}');
  const first = named();
  build(2, 'two');
  await release();
  assert.equal(named(), first);
  assert.equal(await releaseAirports(store, '{"airports":[2]}'), true);
  assert.notEqual(named(), first);
});
