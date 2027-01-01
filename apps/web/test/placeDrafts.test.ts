// The maps that are not released (drafts.json): only a build that shows drafts asks for them (platform/places.ts).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import { makePackList } from '@f-light/core/packList';
import { INDEX_SCHEMA, type PlaceIndexEntry } from '@f-light/core/place';
import { packOf } from '@f-light/core/tilePacks';

// Without Vite: each opening of the game (?1, ?2) has modules and an import.meta.env of its own. Reports go nowhere.
const NOTHING = 'data:text/javascript,export const mapScenery = async () => undefined, describeError = String, reportMissing = () => {}, reportError = () => {};';
registerHooks({
  resolve: (id, context, next) => {
    const from = /\/src\/platform\/\w+\.ts(\?\d+)$/.exec(context.parentURL ?? '');
    if (!from || !id.startsWith('./')) return next(id, context);
    if (/^\.\/(courseContent|errors|telemetry)$/.test(id)) return { url: NOTHING, shortCircuit: true };
    return next(`${id.replace(/\.ts$/, '')}.ts${from[1]}`, context);
  },
  load: (url, context, next) => {
    const file = next(url, context);
    return /\/src\/platform\/\w+\.ts\?/.test(url) ? { ...file, source: `import.meta.env = globalThis.buildEnv;${String(file.source)}` } : file;
  },
});

const kept = new Map<string, string>(), caches = new Map<string, Map<string, Response>>(), server = new Map<string, unknown>();
let asked: string[] = [], online = true;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } } });
Object.defineProperty(globalThis, 'location', { configurable: true, value: { search: '', href: 'https://game.test/' } });
Object.defineProperty(globalThis, 'caches', { configurable: true, value: {
  open: async (name: string) => {
    const files = caches.get(name) ?? new Map<string, Response>();
    caches.set(name, files);
    return { match: async (k: string) => files.get(k)?.clone(), put: async (k: string, r: Response) => { files.set(k, r); }, delete: async (k: string) => files.delete(k) };
  },
  delete: async (name: string) => caches.delete(name),
} });
const STORE = 'https://maps.test', HANGS = Symbol('hangs');
globalThis.fetch = (async (url: string) => {
  asked.push(url.replace(`${STORE}/`, ''));
  if (!online) throw new TypeError('offline');
  const body = server.get(url.replace(`${STORE}/`, ''));
  if (body === HANGS) return new Promise(() => {});
  return body === undefined ? new Response('', { status: 404 }) : Response.json(body);
}) as typeof fetch;

const entry = (slug: string, version: number, more?: Partial<PlaceIndexEntry>) => ({
  slug, id: slug, name: slug, version, path: `${slug}/${version}/place.json`, bytes: 10, shippable: true, ...more,
}) as PlaceIndexEntry;
const list = (places: PlaceIndexEntry[], tiles?: string) => ({ schema: INDEX_SCHEMA, places, ...(tiles && { tiles }) });
let openings = 0;
/** Opens the game: a build with drafts, or the players'. */
async function open(drafts: boolean) {
  Object.assign(globalThis, { buildEnv: { DEV: false, MODE: 'offline', VITE_PLACES_BASE_URL: STORE, DEV_DRAFTS: drafts } });
  asked = [];
  const n = ++openings;
  const places = await import(`../src/platform/places.ts?${n}`) as typeof import('../src/platform/places.ts');
  const files = await import(`../src/platform/placeFiles.ts?${n}`) as typeof import('../src/platform/placeFiles.ts');
  const catalog = async () => await places.loadPlaceCatalog().all;
  const shown = async () => (await catalog()).map((p) => `${p.slug}@${p.version}${p.draft ? ' draft' : ''}`).sort();
  return { ...places, ...files, catalog, shown };
}
beforeEach(() => {
  for (const all of [kept, caches, server]) all.clear();
  online = true;
  server.set('places/index.json', list([]));
  server.set('index.json', list([entry('alps', 3), entry('lake', 2)], 'packs/1'));
  server.set('packs/1.json', {});
});

test('a build with drafts shows them, each instead of its released map; the players\' build never asks for them', async () => {
  server.set('drafts.json', list([entry('alps', 4), entry('new', 1)]));
  assert.deepEqual(await (await open(true)).shown(), ['alps@4 draft', 'lake@2', 'new@1 draft']);
  assert.deepEqual(await (await open(false)).shown(), ['alps@3', 'lake@2']);
  assert.ok(asked.includes('index.json') && !asked.some((url) => url.includes('drafts')), String(asked));
});

test('no list of drafts, a broken one or no answer leaves the released maps as they are', async (t) => {
  assert.deepEqual(await (await open(true)).shown(), ['alps@3', 'lake@2']);
  server.set('drafts.json', { schema: 0 });
  const game = await open(true);
  assert.deepEqual(await game.shown(), ['alps@3', 'lake@2']);
  assert.equal(game.placesAway(), false);
  server.set('drafts.json', HANGS);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waiting = (await open(true)).shown();
  for (let i = 0; i < 20; i++) { await new Promise((r) => setImmediate(r)); t.mock.timers.tick(200); }
  assert.deepEqual(await waiting, ['alps@3', 'lake@2'], 'waited for 4 s at most');
});

test('a draft that is kept is flown without a connection, and is a map like any other once it is released', async () => {
  const place = { version: 4, files: [] };
  server.set('drafts.json', list([entry('alps', 4)]));
  server.set('alps/4/place.json', place);
  const game = await open(true);
  await game.keepPlace((await game.catalog()).find((p) => p.slug === 'alps')!);
  server.delete('drafts.json');
  assert.deepEqual(await (await open(true)).shown(), ['alps@4 draft', 'lake@2'], 'withdrawn: it stays for who has it');
  assert.deepEqual(await (await open(false)).shown(), ['alps@3', 'lake@2'], 'not in the players\' build');
  online = false;
  assert.deepEqual(await (await open(true)).shown(), ['alps@4 draft']);
  assert.deepEqual(await (await open(false)).shown(), []);
  online = true;
  server.set('index.json', list([entry('alps', 4)]));
  assert.deepEqual(await (await open(true)).shown(), ['alps@4']);
});

test('a draft has its own scenery, also without a connection when it is kept; the other maps have the released one', async () => {
  const tile = 'photo/14/1/1.jpg';
  const pack = packOf(tile), sets = (set: string) => makePackList(new Map([[pack, set]]));
  server.set('drafts.json', list([entry('alps', 4, { tiles: 'packs/2' })]));
  server.set('packs/1.json', sets('1'));
  server.set('packs/2.json', sets('2'));
  server.set('alps/4/place.json', { version: 4, files: [] });
  const game = await open(true), maps = await game.catalog(), alps = maps.find((p) => p.slug === 'alps')!;
  const at = async (from: typeof game) => (await from.remoteTileAt(tile))?.url.replace(`${STORE}/`, '');
  assert.equal(await at(game), `packs/1/${pack}`);
  await game.keepPlace(alps);
  game.setTilesFor(alps);
  assert.equal(await at(game), `packs/2/${pack}`);
  const lake = maps.find((p) => p.slug === 'lake');
  assert.equal((await game.remoteTileAt(tile, game.tilesOf(lake)))?.url, `${STORE}/packs/1/${pack}`, 'a released map looked at in the menu while the draft is flown');
  game.setTilesFor(lake);
  assert.equal(await at(game), `packs/1/${pack}`);
  assert.equal((await game.remoteTileAt(tile, game.tilesOf(alps)))?.url, `${STORE}/packs/2/${pack}`, 'the draft looked at while the released map is flown');
  online = false;
  const again = await open(true);
  again.setTilesFor((await again.catalog())[0]);
  assert.equal(await at(again), `packs/2/${pack}`);
});

test('what is kept on the device of the places server\'s answers may be damaged: the game opens, and asks again', async () => {
  const tile = 'photo/14/1/1.jpg', pack = packOf(tile);
  server.set('packs/1.json', makePackList(new Map([[pack, '1']])));
  for (const damaged of ['null', '5', '"x"', '[]', '{"folder":7}', '{"folder":"packs/1","list":3}', '{"folder":"packs/1","list":{"1":null}}', '{"folder"']) {
    kept.clear();
    for (const key of ['tiles', 'names', 'basic-airports:v1', 'v2']) kept.set(`f-light:places:${key}`.replace('places:basic', 'basic'), damaged);
    online = true;
    const game = await open(false);
    assert.equal(game.placeNameOf('alps'), undefined, damaged);
    assert.equal(game.getBasicAirport('kgym'), undefined, damaged);
    await game.remoteTileAt(tile);
    assert.deepEqual(await game.shown(), ['alps@3', 'lake@2'], damaged);
    assert.equal(game.placeNameOf('alps'), 'alps', damaged);
  }
});
