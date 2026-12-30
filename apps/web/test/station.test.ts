import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { createStation, type Job } from '../e2e/station.ts';
import type { Beat } from '../src/dev/stationMessages.ts';

const open: Server[] = [];
after(() => { for (const server of open) server.close(); });
async function listen(server: Server) {
  open.push(server);
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  return (server.address() as AddressInfo).port;
}
const job = (more: Partial<Job> = {}): Job => ({ id: 'one', device: 'satellite', port: 1, presets: ['high'], query: {}, from: { copy: 'x' }, ...more });
const page = (more: Partial<Beat> = {}): Beat => ({ page: 'p', name: 'Satellite', browser: 'Firefox', ready: true, ...more });
function withClock() {
  const clock = { now: 0 }, logged: string[] = [];
  return { clock, logged, station: createStation('v', () => clock.now, (line) => logged.push(line)) };
}

test('a job goes to the device it is for, once it is in full screen, and one at a time', () => {
  const { station } = withClock();
  station.add(job());
  station.add(job({ id: 'two' }));
  assert.equal(station.beat(page({ page: 'q', name: 'HP' })).job, undefined);
  assert.equal(station.beat(page({ ready: false })).job, undefined);
  const given = station.beat(page()).job;
  assert.equal(given?.id, 'one');
  assert.ok(!('port' in given!));
  assert.equal(station.beat(page({ page: 'other browser' })).job, undefined, 'the same laptop measures one thing at a time');
  assert.equal(station.beat(page()).job?.id, 'one', 'the answer was lost: given again');
  station.beat(page({ job: 'one', text: 'half way' }));
  assert.deepEqual(station.look('one'), { state: 'running', page: 'Firefox', text: 'half way', failed: undefined });
  station.beat(page({ job: 'one', done: true, failed: [] }));
  assert.equal(station.look('one')?.state, 'done');
  assert.equal(station.beat(page()).job?.id, 'two');
});

test('a page that went away leaves its job to the next, and a job nobody waits for stops', () => {
  const { clock, station } = withClock();
  station.add(job());
  station.beat(page());
  clock.now = 50_000;
  station.look('one');
  clock.now = 70_000;
  assert.equal(station.look('one')?.state, 'waiting');
  assert.equal(station.beat(page({ page: 'again' })).job?.id, 'one');
  clock.now = 140_000;
  assert.deepEqual(station.beat(page({ page: 'again', job: 'one' })), { version: 'v', stop: true });
});

test('a job whose page is lost twice fails, with what was last heard; a finished one is not counted', () => {
  const { clock, logged, station } = withClock();
  station.add(job());
  station.beat(page());
  station.beat(page({ job: 'one', text: 'flight (2 of 10)' }));
  const later = () => {
    clock.now += 50_000;
    station.look('one');
    clock.now += 20_000;
    return station.look('one');
  };
  assert.deepEqual(later(), { state: 'waiting', page: undefined, text: 'flight (2 of 10)', failed: undefined });
  assert.equal(station.beat(page({ page: 'again' })).job?.id, 'one');
  const lost = later();
  assert.equal(lost?.state, 'done');
  assert.deepEqual(lost?.failed, ['the browser was lost twice during this job (Satellite, Firefox; last heard: flight (2 of 10))']);
  assert.equal(station.beat(page({ page: 'third' })).job, undefined, 'not given again');
  assert.equal(logged.length, 2);

  station.add(job({ id: 'two' }));
  assert.equal(station.beat(page({ page: 'third' })).job?.id, 'two');
  station.beat(page({ page: 'third', job: 'two', done: true, failed: [] }));
  clock.now += 50_000;
  station.look('two');
  clock.now += 20_000;
  assert.deepEqual(station.look('two')?.failed, []);
  assert.equal(logged.length, 2, 'its page going away afterwards is no loss');
});

test('a station started again lets the job under way go on', () => {
  const { clock, station } = withClock();
  assert.deepEqual(station.beat(page({ job: 'one' })), { version: 'v' });
  station.add(job());
  assert.deepEqual(station.beat(page({ job: 'one', text: 'half way' })), { version: 'v' });
  assert.equal(station.look('one')?.state, 'running');
  clock.now = 20_000;
  assert.equal(station.beat(page({ page: 'q', job: 'unknown' })).stop, true);
});

test('a browser with its graphics off gets no job, and is listed so', () => {
  const { station } = withClock();
  station.add(job());
  assert.equal(station.beat(page({ ready: false, noGraphics: true })).job, undefined);
  assert.deepEqual(station.waiting(), [{ name: 'Satellite', browser: 'Firefox', ready: false, noGraphics: true, busy: false }]);
  assert.equal(station.beat(page()).job?.id, 'one', 'started again');
});

test('a job\'s build comes through the station, and web pages can\'t give jobs', async () => {
  const build = await listen(createServer((req, res) => res.end(`${req.method} ${req.url} ${req.headers.origin ?? '-'}`)));
  const { handle } = createStation('v');
  const port = await listen(createServer((req, res) => handle(req, res, () => res.end('its own'))));
  const at = `http://127.0.0.1:${port}`, give = (headers = {}) => fetch(`${at}/station/job`, { method: 'POST', headers, body: JSON.stringify(job({ port: build })) });
  assert.equal((await fetch(`${at}/job/one/`)).status, 404);
  assert.equal((await give({ origin: 'http://elsewhere' })).status, 403);
  assert.equal((await give()).status, 200);
  const passed = await fetch(`${at}/job/one/dev-perf?a=1`, { method: 'POST', headers: { origin: at }, body: 'x' });
  assert.equal(await passed.text(), 'POST /dev-perf?a=1 -');
  assert.equal(await (await fetch(`${at}/assets/a.js`)).text(), 'its own');
  assert.equal((await fetch(`${at}/station/job/none`)).status, 404);
});
