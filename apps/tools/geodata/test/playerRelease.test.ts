import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packSet } from '@f-light/core/packList';
import { packOf, readPack } from '@f-light/core/tilePacks';
import { tileName, tileOf } from '@f-light/core/worldTiles';
import { PLACE_SCHEMA } from '../src/place/manifest.ts';
import { markClean } from '../src/place/cleanPhoto.ts';
import { keptWorldTile } from '../src/place/onDemandTiles.ts';
import { playerState, releasePreviews, releaseToPlayers, undoRelease, uploadDraft, withdraw, withdrawDraft } from '../src/place/playerRelease.ts';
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
  const store = folderStore(online, { takesDrafts: true });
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
  const read = (key: string) => (existsSync(join(online, key)) ? readFileSync(join(online, key), 'latin1') : undefined);
  /** A tile in a set's packs. */
  const packed = (set: number, tile: string) => {
    const file = join(online, `packs/${set}`, packOf(tile)), data = existsSync(file) ? readPack(new Uint8Array(readFileSync(file))).get(tile) : undefined;
    const text = data && Buffer.from(data).toString('latin1');
    return tile.endsWith('.jpg') ? text?.slice(markClean(Buffer.from('--')).length) : text;
  };
  /** What a player gets: the version in the list, its file, and that both say the same number. */
  const played = (slug = 'testfield', list = 'index.json') => {
    const index = JSON.parse(read(list) ?? '{"places":[]}') as { places: { slug: string; version: number; path: string }[] };
    const entry = index.places.find((p) => p.slug === slug);
    if (!entry) return undefined;
    assert.equal(JSON.parse(read(entry.path)!).version, entry.version);
    return [entry.version, read(entry.path.replace('place.json', 'a.bin'))];
  };
  const giving = (give: typeof releaseToPlayers) => (slug = 'testfield', to: ReleaseStore = store, sees = (_name: string) => true) => give(to, slug, async ({ kind, name }) => (sees(name) ? await keptWorldTile(kind, join(built, 'tiles', name)) : undefined) ?? null, root, built);
  const picture = (text: string) => {
    mkdirSync(join(root, 'apps/tools/geodata/previews'), { recursive: true });
    writeFileSync(join(root, 'apps/tools/geodata/previews/testfield.webp'), text);
  };
  /** The map's version in the list, and its picture. */
  const pictured = () => {
    const [entry] = (JSON.parse(read('index.json')!) as { places: { version: number; preview?: string }[] }).places;
    return [entry.version, entry.preview && read(entry.preview)];
  };
  return { root, store, picture, pictured, build, tile, read, packed, played, drafted: (slug?: string) => played(slug, 'drafts.json'), release: giving(releaseToPlayers), draft: giving(uploadDraft), tiles: () => JSON.parse(read('index.json')!).tiles as string };
}

/** The store, stopping at the first file that `stop` picks. */
const breaking = (store: ReleaseStore, stop: (key: string) => boolean): ReleaseStore => ({
  ...store, put: async (key, data, replaces) => { if (stop(key)) throw new Error('stopped'); return store.put(key, data, replaces); },
});

test('A map is released with its picture, gets another without a new version, and undo leaves it', async (t) => {
  const s = setup(t);
  s.build(5, 'one');
  await s.release();
  assert.deepEqual(s.pictured(), [5, undefined]);
  s.picture('first');
  assert.equal((await s.release()).unchanged, false);
  assert.deepEqual(s.pictured(), [5, 'first']);
  s.picture('second');
  assert.deepEqual(await releasePreviews(s.store, s.root), ['testfield']);
  assert.deepEqual(await releasePreviews(s.store, s.root), []);
  assert.deepEqual([s.pictured(), s.played()], [[5, 'second'], [5, 'one']]);
  s.build(6, 'two');
  await s.release();
  await undoRelease(s.store, 'testfield');
  assert.deepEqual([s.pictured(), s.played()], [[7, 'second'], [7, 'one']]);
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
  assert.deepEqual(await undoRelease(s.store, 'testfield'), { version: 4, restored: 2, undoTo: 1, draft: null });
  assert.deepEqual(s.played(), [4, 'two']);
  assert.deepEqual(await undoRelease(s.store, 'testfield'), { version: 5, restored: 1, undoTo: null, draft: null });
  assert.deepEqual(s.played(), [5, 'one']);
  await assert.rejects(undoRelease(s.store, 'testfield'), { code: 409 });
  // The next build's own number was used by an undo.
  s.build(4, 'four');
  assert.equal((await s.release()).version, 6);
  assert.deepEqual(s.played(), [6, 'four']);
  assert.equal((await playerState(s.store, 'testfield')).undoTo, 3);
});

test('A release that stops anywhere changes nothing for players, and runs again', async (t) => {
  for (const at of ['packs/', 'testfield/v2/a.bin', 'testfield/v2/place.json', 'index.json']) {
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
  assert.deepEqual(await playerState(s.store, 'testfield'), { version: 4, restored: 2, undoTo: 1, draft: null });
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
  assert.equal(s.tiles(), 'packs/1');
  assert.match(s.read('packs/LICENCE.txt')!, /OpenStreetMap[^]*Open Database License[^]*city\/ +Boston/);
  assert.deepEqual([s.packed(1, `imagery/${near}.jpg`), s.packed(1, `imagery/${far}.jpg`), s.packed(1, `aeroways/${nearLayer}.bin`), s.packed(1, `buildings/${nearLayer}.bin`)], ['a', undefined, taxiways, undefined]);
  s.tile(near, 'b');
  assert.equal((await s.release()).version, 1);
  assert.equal(s.tiles(), 'packs/2');
  assert.deepEqual([s.packed(1, `imagery/${near}.jpg`), s.packed(2, `imagery/${near}.jpg`), s.packed(2, `terrain/${near}.bin`)], ['a', 'b', undefined]);
  // The game finds each where it is, and knows what there is not; the list of before stays for those who have it.
  const setOf = (list: number, path: string) => packSet(JSON.parse(s.read(`packs/${list}.json`)!), packOf(path));
  assert.deepEqual([setOf(2, `imagery/${near}.jpg`), setOf(2, `terrain/${near}.bin`), setOf(2, `imagery/${far}.jpg`), setOf(1, `imagery/${near}.jpg`)], ['2', '1', undefined, '1']);
  s.tile(nearLayer, taxiways, 'aeroways');
  assert.deepEqual([(await s.release()).unchanged, s.tiles()], [true, 'packs/2']);
  assert.deepEqual(s.played(), [1, 'one']);
});

test('A pack on the edge of two maps keeps the tiles of both', async (t) => {
  const s = setup(t), { z, x, y } = tileOf(1, 2, 14), [px, py] = [x - x % 2, y - y % 2];
  const names = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => tileName({ z, x: px + i, y: py + j }));
  const text = (n: number) => `FLWA\x02${'\0'.repeat(8)}${n}`;
  for (const [i, name] of names.entries()) s.tile(name, text(i), 'aeroways');
  s.build(1, 'one');
  s.build(1, 'other', {}, 'otherfield');
  // Each map sees only its own half of the pack.
  const half = (slug: string, mine: string[]) => s.release(slug, s.store, (name) => mine.some((n) => name === `aeroways/${n}.bin`));
  await half('testfield', names.slice(0, 2));
  await half('otherfield', names.slice(2));
  assert.deepEqual(names.map((n) => s.packed(2, `aeroways/${n}.bin`)), [0, 1, 2, 3].map(text));
  s.tile(names[0], text(9), 'aeroways');
  assert.equal((await half('testfield', names.slice(0, 2))).tiles, 1);
  assert.deepEqual(names.map((n) => s.packed(3, `aeroways/${n}.bin`)), [9, 1, 2, 3].map(text));
});

test('A draft reaches test builds alone, beside the version players have, until it is released', async (t) => {
  const s = setup(t);
  s.build(5, 'one');
  s.tile(near, 'a');
  await s.release();
  const released = s.read('index.json');
  s.build(6, 'two');
  s.tile(near, 'b');
  s.picture('new');
  assert.equal((await s.draft()).version, 6);
  assert.equal(s.read('index.json'), released, 'the list of players is not written');
  assert.deepEqual([s.played(), s.drafted()], [[5, 'one'], [6, 'two']]);
  const drafts = () => JSON.parse(s.read('drafts.json')!).places as { tiles: string; preview?: string }[];
  assert.deepEqual(drafts().map((d) => [d.tiles, s.read(d.preview!)]), [['packs/2', 'new']]);
  assert.deepEqual([s.tiles(), s.packed(1, `imagery/${near}.jpg`), s.packed(2, `imagery/${near}.jpg`)], ['packs/1', 'a', 'b']);
  assert.deepEqual(await playerState(s.store, 'testfield'), { version: 5, restored: null, undoTo: null, draft: 6 });
  assert.equal((await s.draft()).unchanged, true);
  s.picture('newer');
  assert.deepEqual(await releasePreviews(s.store, s.root), ['testfield']);
  assert.equal(s.read(drafts()[0].preview!), 'newer');
  // Another map's release in between does not take the packs of the draft.
  s.build(1, 'other', {}, 'otherfield');
  s.tile(near, 'c');
  await s.release('otherfield');
  assert.deepEqual([s.tiles(), s.packed(2, `imagery/${near}.jpg`)], ['packs/3', 'b']);
  assert.equal((await s.release()).version, 6);
  assert.deepEqual([s.played(), s.drafted()], [[6, 'two'], undefined]);
  assert.deepEqual(await playerState(s.store, 'testfield'), { version: 6, restored: null, undoTo: 5, draft: null });
  await assert.rejects(s.draft(), { code: 409 }, 'players have this build');
});

test('A draft is replaced and taken away; the versions of players and undo stay as they were', async (t) => {
  const s = setup(t);
  for (const [n, text] of [[1, 'one'], [2, 'two']] as const) { s.build(n, text); await s.release(); }
  s.build(3, 'three');
  await s.draft();
  s.build(3, 'other three');
  assert.equal((await s.draft()).version, 4, 'a number that test builds may have is not used again');
  assert.deepEqual(s.drafted(), [4, 'other three']);
  // Undo takes the next free number, and leaves the draft.
  assert.deepEqual(await undoRelease(s.store, 'testfield'), { version: 5, restored: 1, undoTo: null, draft: 4 });
  assert.deepEqual(await withdrawDraft(s.store, 'testfield'), { version: 5, restored: 1, undoTo: null, draft: null });
  assert.deepEqual([s.played(), s.drafted(), s.read('testfield/v2/a.bin')], [[5, 'one'], undefined, 'two']);
  await assert.rejects(withdrawDraft(s.store, 'testfield'), { code: 409 });
  // An earlier build is released after a later draft: under a higher number, so that who flew the draft gets it too.
  for (const text of ['six', 'other six']) { s.build(6, text); await s.draft(); }
  s.build(6, 'six');
  assert.deepEqual([(await s.release()).version, s.played(), s.drafted()], [8, [8, 'six'], undefined]);
});

test('A store for players refuses drafts, before any file goes in; a map whose licence is not cleared is no draft either', async (t) => {
  const s = setup(t), online = join(s.root, 'production');
  // @ts-expect-error A new store has to say whether it takes drafts.
  assert.ok(folderStore(online, {}));
  const production = folderStore(online, { takesDrafts: false });
  s.build(1, 'one');
  await assert.rejects(s.draft('testfield', production), { code: 403 });
  assert.equal(existsSync(online), false);
  // Neither does the store itself write their list, whoever asks.
  await assert.rejects(production.put('drafts.json', Buffer.from('{}')), { code: 403 });
  assert.equal(existsSync(online), false);
  const puts: string[] = [];
  const handmade: ReleaseStore = { takesDrafts: false, get: async () => undefined, put: async (key) => { puts.push(key); }, copy: async (_, to) => { puts.push(to); } };
  await assert.rejects(s.draft('testfield', handmade), { code: 403 });
  assert.deepEqual(puts, []);
  // It takes releases as any other.
  assert.equal((await s.release('testfield', production)).version, 1);
  assert.deepEqual([existsSync(join(online, 'index.json')), existsSync(join(online, 'drafts.json'))], [true, false]);
  s.build(2, 'two', { release: { shippable: false, reasons: ['no licence for the photos'] } });
  await assert.rejects(s.draft(), { code: 403, message: /no licence for the photos/ });
  assert.equal(s.read('drafts.json'), undefined);
});
