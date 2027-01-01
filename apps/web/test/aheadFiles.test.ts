import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePackList } from '@f-light/core/packList';
import { PLACE_SCHEMA } from '@f-light/core/place';

Object.assign(globalThis, { __OWN_TILES__: {} });
const { fetchPlan } = await import('../src/platform/aheadFiles.ts');
const { getFile } = await import('../src/platform/fileAnswer.ts');

const SERVER = 'https://maps.test', FOLDER = `${SERVER}/kbos`;
const place = {
  schema: PLACE_SCHEMA, id: 'x', slug: 'x', name: 'x', kind: 'area', version: 1, built: '', builder: '', origin: { lat: 42.36, lon: -71, elevation_m: 0 }, bounds: { half_m: 1000 },
  spots: Object.fromEntries(['airplane', 'helicopter', 'drone', 'rcAirplane', 'rcHelicopter'].map((kind) => [kind, { start: [0, 0, 0], startHeading_deg: 0, pilot: [0, 1.7, 0] }])),
  flatten: [], features: { buildings: { file: 'buildings.json' } }, landmarks: [], worldReach_m: 1000, files: [], sources: [],
};
/** The browser's caches, and a server that answers once it is let. */
function stand() {
  const kept = new Map<string, Map<string, Response>>(), asked: string[] = [];
  let hold: Promise<void> | undefined, fails = false;
  Object.assign(globalThis, {
    caches: { open: async (name: string) => {
      const files = kept.get(name) ?? new Map<string, Response>();
      kept.set(name, files);
      return { match: async (key: string) => files.get(key)?.clone(), put: async (key: string, res: Response) => { files.set(key, res); }, keys: async () => [...files.keys()] };
    } },
    fetch: async (url: string) => {
      asked.push(url);
      await hold;
      if (fails) throw new TypeError('offline');
      return url.endsWith('place.json') ? Response.json(place) : new Response('file');
    },
  });
  return { kept, asked, hold: (until?: Promise<void>) => { hold = until; }, fail: (on: boolean) => { fails = on; } };
}
const plan = (list?: ReturnType<typeof makePackList>) => ({
  manifest: `${FOLDER}/place.json`, folder: FOLDER, cache: 'place', tiles: { server: SERVER, folder: 'tiles', list, cache: 'tiles' }, kind: 'airplane', scenery: 'low',
} as const);

test('a plan brings the place\'s files and the tiles round its start into their caches, and no file twice', async () => {
  const { kept, asked } = stand(), withOwn = () => ({ ...plan(), own: ['https://game.test/trees.png'] });
  await fetchPlan(withOwn());
  assert.ok(asked.includes('https://game.test/trees.png'));
  assert.ok(kept.get('place')!.has(`${FOLDER}/buildings.json`));
  const tiles = [...kept.get('tiles')!.keys()];
  for (const kind of ['terrain', 'imagery', 'buildings', 'trees', 'water']) assert.ok(tiles.some((url) => url.startsWith(`${SERVER}/tiles/${kind}/`)), kind);
  const first = asked.length;
  await fetchPlan(withOwn());
  assert.equal(asked.length, first, 'all of it is here');
});

test('from a store of packs only those it has are asked for', async () => {
  const { kept } = stand();
  const near = 'ground/13/1240/1514.pack';
  await fetchPlan(plan(makePackList(new Map([[near, '3']]))));
  assert.deepEqual([...kept.get('tiles')?.keys() ?? []].filter((url) => !url.startsWith(`${SERVER}/packs/3/`)), []);
});

test('Fly: no more are begun, and one on its way is waited for', async () => {
  const { asked, hold } = stand();
  await fetchPlan({ ...plan(), tiles: undefined });
  let go!: () => void;
  hold(new Promise((done) => { go = done; }));
  const running = fetchPlan(plan());
  while (!asked.some((url) => url.includes('/tiles/'))) await new Promise((next) => { setTimeout(next); });
  void fetchPlan();
  const onWay = asked.filter((url) => url.includes('/tiles/')), url = onWay[0];
  const file = getFile({ url, key: url, cache: 'tiles', away: false });
  go();
  assert.equal(new TextDecoder().decode((await file).body), 'file');
  await running;
  assert.deepEqual(asked.filter((u) => u.includes('/tiles/')), onWay);
});

test('a file that does not come ahead of a flight is asked for again by it', async () => {
  const { kept, asked, fail } = stand();
  await fetchPlan({ ...plan(), tiles: undefined });
  fail(true);
  await fetchPlan(plan());
  const url = asked.find((u) => u.includes('/tiles/'))!;
  assert.equal(kept.get('tiles')?.size ?? 0, 0);
  fail(false);
  assert.equal((await getFile({ url, key: url, cache: 'tiles', away: false })).status, 200);
});
