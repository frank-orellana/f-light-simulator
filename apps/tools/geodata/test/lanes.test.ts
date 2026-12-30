// The server's long work in processes of their own (lanes.ts, laneWork.ts): how many run, what a stopped one leaves,
// and that the API answers as if it did the work itself.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { lanes, type Work } from '../src/lanes.ts';
import { PLACE_SCHEMA } from '../src/place/manifest.ts';

const work = (slug: string): Work => ({ change: 'undo', store: 'practice', slug });
const src = (file: string) => JSON.stringify(pathToFileURL(join(import.meta.dirname, '../src', file)).href);

function scratchFolder(t: { after: (f: () => void) => void }) {
  const folder = mkdtempSync(join(tmpdir(), 'f-light-lanes-'));
  // A lane that is ending may hold its files a moment more.
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return folder;
}

test('no more lanes than allowed; one that stops fails its own work alone, and the next starts another', async (t) => {
  const program = join(scratchFolder(t), 'lane.mjs');
  writeFileSync(program, `
    process.on('message', ({ id, work }) => work.slug === 'stop' ? process.exit(1) : setTimeout(() => process.send({ id, result: process.pid }), 200));
    process.on('disconnect', () => process.exit());`);
  const ask = lanes(2, program);
  const pids = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((slug) => ask(work(slug))));
  assert.equal(new Set(pids).size, 2);
  const [stopped, other] = await Promise.allSettled([ask(work('stop')), ask(work('f'))]);
  assert.equal(stopped.status === 'rejected' && stopped.reason.code, 500);
  assert.equal(other.status, 'fulfilled');
  const after = await Promise.all([ask(work('g')), ask(work('h'))]);
  assert.equal(new Set([...pids, ...after]).size, 3);
});

test('through the API: a tile from a lane, the refusals of a store with their codes, and no lane keeps the server alive', async (t) => {
  const data = scratchFolder(t), tiles = join(data, 'places', 'tiles', 'terrain', '14', '1');
  mkdirSync(tiles, { recursive: true });
  writeFileSync(join(tiles, '2.bin'), 'BIN');
  mkdirSync(join(data, 'places', 'closed'));
  writeFileSync(join(data, 'places', 'closed', 'place.json'), JSON.stringify({ schema: PLACE_SCHEMA, slug: 'closed', version: 1, files: [], release: { shippable: false, reasons: ['no licence'] } }));
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module-typescript', '-e', `
    import { createServer } from 'node:http';
    const { onRequest } = await import(${src('server.ts')}), { tileFromLane } = await import(${src('lanes.ts')});
    const server = createServer(onRequest);
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    const change = async (slug, change) => {
      const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/places/' + slug + '/players', { method: 'POST', body: JSON.stringify({ store: 'practice', change }) });
      return [r.status, (await r.json()).error];
    };
    const tile = { z: 14, x: 1, y: 2 }, first = tileFromLane('terrain', tile);
    const out = {
      once: first === tileFromLane('terrain', { ...tile }), tile: String(await first), nowhere: await tileFromLane('terrain', { z: 14, x: -1, y: 2 }),
      draft: await change('closed', 'draft'), undo: await change('closed', 'undo'), unknown: await change('closed', 'x'),
    };
    server.close();
    server.closeAllConnections();
    console.log('ANSWERS' + JSON.stringify(out));
  `], { env: { ...process.env, F_LIGHT_DATA: data, F_LIGHT_PLACES: join(data, 'places'), F_LIGHT_PLACE_SETTINGS: join(data, 'place-settings'), GEODATA_ON_DEMAND_TILES: '1' }, timeout: 60_000 });
  assert.deepEqual(JSON.parse(stdout.split('ANSWERS')[1]!), {
    once: true, tile: 'BIN', nowhere: null,
    draft: [403, 'Licence gate blocked bundling closed: no licence'], undo: [409, 'There is no earlier version to go back to.'], unknown: [400, 'no such change'],
  });
});
