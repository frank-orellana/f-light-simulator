import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// Without Vite: import.meta.env is given here, and of the platform only where a tile is and a report that goes nowhere.
const PLATFORM = 'data:text/javascript,export const placeFetch = fetch, askPlace = fetch, remoteTileAt = async (file, of) => ({ url: `https://places.test/${await of ?? ""}${file}`, packed: false }), reportMissing = () => {};';
registerHooks({
  resolve: (id, context, next) => (/platform\/(placeFiles|places|errors)$/.test(id) ? { url: PLATFORM, shortCircuit: true } : next(id === './isTile' ? './isTile.ts' : id, context)),
  load: (url, context, next) => {
    const file = next(url, context);
    return url.endsWith('/worldFiles.ts') ? { ...file, source: `import.meta.env = {};${file.source}` } : file;
  },
});

test('the photos and water of a map looked at in the menu come from its own scenery, not the flown map\'s', async () => {
  const asked: string[] = [];
  Object.assign(globalThis, { __OWN_TILES__: [], caches: undefined, fetch: async (url: string) => { asked.push(url); return new Response('', { headers: { 'content-type': 'image/jpeg' } }); } });
  const { fetchPhoto, fetchTileFile } = await import('../src/render/worldFiles.ts'), its = Promise.resolve('packs/2/') as never;
  await fetchPhoto('9/81/197', undefined, its);
  await fetchTileFile('water', '12/655/1583', 1, its);
  await fetchPhoto('9/81/197');
  assert.deepEqual(asked.map((url) => url.replace(/\?.*/, '')), ['https://places.test/packs/2/imagery/9/81/197.jpg', 'https://places.test/packs/2/water/12/655/1583.bin', 'https://places.test/imagery/9/81/197.jpg']);
});

test('the loading screen waits for what comes, however slowly, but not for fine photos that there may not be', async () => {
  const { fetchPhoto, fetchTileFile, tilesAwaited, tilesOnTheWay } = await import('../src/render/worldFiles.ts');
  const answers = new Map<string, (res: Response) => void>();
  Object.assign(globalThis, { __OWN_TILES__: [], caches: undefined, fetch: (url: string) => new Promise((done) => { answers.set(/(\w+\/\d+\/\d+)\//.exec(url)![1], done); }) });
  const image = (body: BodyInit | null) => new Response(body, { headers: { 'content-type': 'image/jpeg' } });
  const later = () => performance.now() + 4000, turn = () => new Promise((r) => setTimeout(r));
  const coarse = fetchPhoto('15/1/1'), slow = fetchPhoto('16/1/1'), absent = fetchPhoto('17/1/1');
  await turn();
  assert.ok(tilesAwaited(later()), 'a photo nothing stands in for');
  answers.get('imagery/15/1')!(image('photo'));
  assert.ok(await coarse);
  let end!: () => void;
  answers.get('imagery/16/1')!(image(new ReadableStream({ start(body) { end = () => { body.close(); }; } })));
  await turn();
  assert.ok(tilesAwaited(later()), 'one is being read');
  end();
  assert.ok(await slow);
  assert.ok(tilesAwaited(), 'one has just come');
  assert.ok(!tilesAwaited(later()), 'nothing comes any more');
  assert.equal(tilesOnTheWay(), 1, 'though one is asked for');
  const ground = fetchTileFile('terrain', '15/1/1');
  await turn();
  assert.ok(tilesAwaited(later()), 'the ground is missing');
  answers.get('terrain/15/1')!(new Response('', { status: 404 }));
  assert.equal(await ground, undefined);
  answers.get('imagery/17/1')!(new Response('', { status: 404 }));
  assert.equal(await absent, undefined);
  assert.ok(!tilesAwaited(), 'one that there is not is no longer waited for');
});

test('a server that makes each tile is asked for four fine photos at a time, and for the ground beside them', async () => {
  const { fetchPhoto, fetchTileFile } = await import('../src/render/worldFiles.ts');
  const answers: (() => void)[] = [], asked: string[] = [];
  Object.assign(globalThis, { __OWN_TILES__: [], caches: undefined, fetch: (url: string) => new Promise((done) => { asked.push(url); answers.push(() => { done(new Response('', { status: 404 })); }); }) });
  const turn = () => new Promise((r) => setTimeout(r)), photos = Array.from({ length: 10 }, (_, i) => fetchPhoto(`17/3/${i}`));
  await turn();
  const ground = fetchTileFile('terrain', '12/3/3');
  await turn();
  assert.equal(asked.length, 5);
  assert.match(asked[4], /terrain/);
  while (answers.length) { answers.shift()!(); await turn(); }
  assert.deepEqual(await Promise.all([ground, ...photos]), Array(11).fill(undefined));
  assert.equal(asked.length, 11);
});

test('a photo or tile no source has is told from one whose server did not answer, which is asked for again 15 s later', async () => {
  const { fetchPhoto, fetchTileFile, isDue, later } = await import('../src/render/worldFiles.ts');
  let status = 404;
  Object.assign(globalThis, { __OWN_TILES__: [], caches: undefined, fetch: async () => { if (!status) throw new TypeError('offline'); return new Response('', { status }); } });
  assert.equal(await fetchPhoto('17/2/2'), undefined);
  assert.equal(await fetchTileFile('trees', '14/2/2'), undefined);
  for (const none of [503, 0]) {
    status = none;
    await assert.rejects(fetchPhoto('17/2/2'));
    await assert.rejects(fetchTileFile('trees', '14/2/2'));
    status = 200;
    assert.ok(await fetchTileFile('trees', '14/2/2'));
  }
  const [known, silent] = [{}, { again: later(3) }];
  assert.ok(!isDue(known, 1e6));
  assert.ok(!isDue(silent, 17));
  assert.ok(isDue(silent, 18.1));
  // A server that is gone is asked now and then; once it is back all that was missed is due at once.
  status = 503;
  for (let i = 0; i < 4; i++) await assert.rejects(fetchTileFile('trees', '14/2/2'));
  const missed = { again: later(3) };
  assert.ok(!isDue(missed, 4));
  const { now } = Date;
  Date.now = () => now() + 6000;
  status = 200;
  try { await fetchTileFile('trees', '14/2/2'); } finally { Date.now = now; }
  assert.ok(isDue(missed, 4));
});

test('a tile Geodata makes again is asked for again, and the kept one serves without a connection; a store\'s is kept for good', async () => {
  const kept = new Map<string, Response>();
  const cache = { match: async (url: string) => kept.get(url)?.clone(), put: async (url: string, res: Response) => { kept.set(url, res); }, keys: async () => [] };
  let age = '', body = '', online = true, asked = 0;
  Object.assign(globalThis, {
    __OWN_TILES__: [], caches: { open: async () => cache },
    fetch: async () => { asked++; if (body === '502') return new Response('', { status: 502 }); if (!online) throw new TypeError('offline'); return new Response(body, { headers: { 'cache-control': age } }); },
  });
  const { fetchRemoteTile } = await import('../src/render/worldFiles.ts');
  const get = async (file: string) => { const text = new TextDecoder().decode((await fetchRemoteTile(file))!.body); await new Promise((r) => setTimeout(r)); return text; };
  for (const [file, how, then] of [['geodata.bin', 'public, max-age=600', 'new'], ['store.bin', 'public, max-age=31536000, immutable', 'old']]) {
    [age, body, online] = [how, 'old', true];
    assert.equal(await get(file), 'old');
    body = 'new';
    assert.equal(await get(file), then, file);
    online = false;
    assert.equal(await get(file), then, `${file}, no connection`);
  }
  // The desktop app answers 502 for a server it does not reach. After a few of those nothing more is asked for a while.
  [age, body, online] = ['public, max-age=600', 'old', true];
  await get('near.bin');
  [body, asked] = ['502', 0];
  for (let i = 0; i < 20; i++) assert.equal(await get('near.bin'), 'old', 'the kept one is used');
  await assert.rejects(fetchRemoteTile('never.bin'));
  assert.ok(asked <= 4, `asked ${asked} times`);
});
