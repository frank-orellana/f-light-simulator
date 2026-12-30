// The geodata server's routes (server.ts, on Hono): what each answers, its status, type and body,
// for the routes that need no index. Every route sends JSON that is never cached unless it says
// otherwise; an API address nobody answers is a 404, and the rest of the addresses are the UI's.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { previewOf } from '../src/place/previews.ts';

const REPO = join(import.meta.dirname, '../../../..');

const scratch = mkdtempSync(join(tmpdir(), 'f-light-geodata-routes-'));
let server: Server;
let base = '';

before(async () => {
  // Nothing of the test's machine is read: no index, places or settings of its own.
  const data = join(scratch, 'data');
  mkdirSync(join(data, 'places', 'tiles', 'terrain', '14', '1'), { recursive: true });
  mkdirSync(join(data, 'tiles', 'x'), { recursive: true });
  writeFileSync(join(data, 'places', 'index.json'), JSON.stringify({ places: [{ slug: 'kxyz' }] }));
  writeFileSync(join(data, 'places', 'a b.txt'), 'hello\n');
  writeFileSync(join(data, 'places', 'tiles', 'terrain', '14', '1', '2.bin'), 'BIN');
  writeFileSync(join(data, 'tiles', 'x', 't.json'), '{"a":1}');
  process.env.F_LIGHT_DATA = data;
  process.env.F_LIGHT_PLACE_SETTINGS = join(scratch, 'place-settings');
  process.env.GEODATA_ON_DEMAND_TILES = '0';
  const { onRequest } = await import('../src/server.ts');
  server = createServer(onRequest);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await new Promise((done) => server.close(done));
  rmSync(scratch, { recursive: true, force: true });
});

/** A request's status, type, cache rule and body. */
async function call(method: string, path: string, body?: string) {
  const r = await fetch(base + path, { method, body, headers: body ? { 'content-type': 'application/json' } : {} });
  return { status: r.status, type: r.headers.get('content-type'), cache: r.headers.get('cache-control'), body: await r.text() };
}
const json = (status: number, body: unknown) => ({ status, type: 'application/json', cache: 'no-store', body: JSON.stringify(body) });

test('the routes that keep no index answer as before', async () => {
  assert.deepEqual(await call('GET', '/api/build-place'), json(200, []));
  assert.deepEqual(await call('GET', '/api/build-place/nope'), json(404, { error: 'no such build job' }));
  assert.deepEqual(await call('POST', '/api/build-place/nope/cancel'), json(404, { error: 'no such build job' }));
  assert.deepEqual(await call('GET', '/api/jobs'), json(200, []));
  assert.deepEqual(await call('POST', '/api/jobs/nope/cancel'), json(404, { error: 'no such job' }));
  assert.deepEqual(await call('GET', '/api/batch-build'), json(200, null));
  assert.deepEqual(await call('POST', '/api/batch-build/cancel'), json(200, null));
  assert.deepEqual(await call('GET', '/api/aeroways?lat=x'), json(400, { error: 'lat and lon are needed' }));
});

test('a body that is not JSON is a 400, one over 8 MB a 413', async () => {
  assert.deepEqual(await call('POST', '/api/places', '{bad'), json(400, { error: 'bad json' }));
  assert.deepEqual(await call('POST', '/api/places', '{}'), json(400, { error: 'A new place needs a name or an airport code.' }));
  assert.deepEqual(await call('POST', '/api/places', JSON.stringify({ name: 'x'.repeat(8.1e6) })), json(413, { error: 'too big' }));
});

test('an address nobody answers: a 404 under /api/, whatever the method, HEAD included', async () => {
  for (const [method, path] of [['GET', '/api/nothing'], ['POST', '/api/nothing'], ['PUT', '/api/sources'], ['OPTIONS', '/api/places'],
    ['GET', '/api/places/NOPE'], ['GET', '/api/places/kxyz/a/b'], ['POST', '/api/jobs/nope/other'], ['POST', '/some/page']]) {
    assert.deepEqual(await call(method, path), json(404, { error: 'not found' }), `${method} ${path}`);
  }
  // HEAD reaches no route: a GET route does not answer it.
  const head = await fetch(`${base}/api/build-place`, { method: 'HEAD' });
  assert.equal(head.status, 404);
});

test('places and downloads come from their folders, never from outside them', async () => {
  assert.deepEqual(await call('GET', '/places/a%20b.txt'), { status: 200, type: 'text/plain', cache: 'no-store', body: 'hello\n' });
  assert.deepEqual(await call('GET', '/places/missing.txt'), json(404, { error: 'not found' }));
  assert.deepEqual(await call('GET', '/places/'), json(403, { error: 'forbidden' }));
  assert.deepEqual(await call('GET', '/dl/x/t.json'), { status: 200, type: 'application/json', cache: 'no-store', body: '{"a":1}' });
  assert.deepEqual(await call('GET', '/dl/'), json(403, { error: 'forbidden' }));
  // A malformed %-escape is the error it always was.
  assert.deepEqual(await call('GET', '/places/%E0%A4%A'), json(500, { error: 'URI malformed' }));
});

test('world tiles kept on disk, of the right kind and extension; the index lists only published places', async () => {
  assert.deepEqual(await call('GET', '/places/tiles/terrain/14/1/2.bin'), { status: 200, type: 'application/octet-stream', cache: 'public, max-age=600', body: 'BIN' });
  assert.deepEqual(await call('GET', '/places/tiles/terrain/14/1/2.jpg'), json(404, { error: 'not found' }));
  assert.deepEqual(await call('GET', '/places/tiles/terrain/14/1/3.bin'), json(404, { error: 'not found' }));
  // Not a kind of tile: a file under places/, which is not there.
  assert.deepEqual(await call('GET', '/places/tiles/foo/14/1/2.bin'), json(404, { error: 'not found' }));
  assert.deepEqual(await call('GET', '/places/index.json'), json(200, { places: [] }));
  // With ?drafts, the file as it is.
  const drafts = await call('GET', '/places/index.json?drafts');
  assert.deepEqual(JSON.parse(drafts.body), { places: [{ slug: 'kxyz' }] });
  assert.deepEqual(await call('GET', '/places/practice/a.json'), json(404, { error: 'not found' }));
});

test('a map\'s picture is found by the name of its contents alone', async () => {
  const { name } = previewOf(REPO, 'marshfield')!;
  const { status, type } = await call('GET', `/places/${name}`);
  assert.deepEqual([status, type], [200, 'image/webp']);
  assert.deepEqual(await call('GET', '/places/previews/marshfield-00000000.webp'), json(404, { error: 'not found' }));
});

test('the live reload stream opens with the server\'s boot id', async () => {
  const controller = new AbortController();
  const r = await fetch(`${base}/api/live`, { signal: controller.signal });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'text/event-stream');
  assert.equal(r.headers.get('cache-control'), 'no-cache');
  const first = await r.body!.getReader().read();
  assert.match(new TextDecoder().decode(first.value), /^retry: 500\ndata: [a-z0-9]+-[a-z0-9]+\n\n/);
  controller.abort();
});
