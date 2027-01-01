import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// Without Vite: import.meta.env is given here, and of the platform only where a tile is and a report that goes nowhere.
const PLATFORM = 'data:text/javascript,export const placeFetch = fetch, remoteTileAt = async (file, of) => ({ url: `https://places.test/${await of ?? ""}${file}`, packed: false }), reportMissing = () => {};';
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

test('a photo no source has is told from one whose server did not answer, which may have it later', async () => {
  const { fetchPhoto } = await import('../src/render/worldFiles.ts');
  let status = 404;
  Object.assign(globalThis, { __OWN_TILES__: [], caches: undefined, fetch: async () => { if (!status) throw new TypeError('offline'); return new Response('', { status }); } });
  assert.equal(await fetchPhoto('17/2/2'), undefined);
  for (status of [503, 0]) await assert.rejects(fetchPhoto('17/2/2'));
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
  const get = async (file: string) => { const text = await (await fetchRemoteTile(file))!.text(); await new Promise((r) => setTimeout(r)); return text; };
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
