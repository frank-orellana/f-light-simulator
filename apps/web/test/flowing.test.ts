// A server that takes a request and then says nothing, or stops in the middle of a file.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test, type TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { writePack } from '@f-light/core/tilePacks';

// Without Vite: what it puts in the sources is given here, and a report goes nowhere.
registerHooks({
  resolve: (id, context, next) => (/platform\/(places|errors)$/.test(id) ? { url: 'data:text/javascript,export const reportMissing = (file) => { missed.push(file); }, remoteTileAt = async (file) => ({ url: `${maps}/${file}`, packed: false });', shortCircuit: true }
    : next(id === '../platform/placeFiles' ? '../platform/placeFiles.ts' : id, context)),
  load: (url, context, next) => {
    const file = next(url, context);
    return url.endsWith('/worldFiles.ts') ? { ...file, source: `import.meta.env = {};${file.source}` } : file;
  },
});

/** One request as the server has it: it may answer, send, end, or break the connection off. */
class Request {
  closed = false;
  private body!: ReadableStreamDefaultController<Uint8Array>;
  private readonly answer: (res: Response) => void;
  constructor(answer: (res: Response) => void) { this.answer = answer; }
  send(data: string | Uint8Array) {
    if (!this.body) this.answer(new Response(new ReadableStream({ start: (body) => { this.body = body; }, cancel: () => { this.closed = true; } })));
    this.body.enqueue(typeof data === 'string' ? new TextEncoder().encode(data) : data);
  }
  end(data: string | Uint8Array) { this.send(data); this.body.close(); }
  status(status: number) { this.answer(new Response('', { status })); }
  breakOff() { this.body.error(new TypeError('terminated')); }
}
const missed: string[] = [], maps = 'https://maps.test';
/** What the server does with the next requests, in order; the last for all that follow. */
let does: ((req: Request) => void)[] = [], requests: Request[] = [];
const fetch = (_: string, { signal }: RequestInit = {}) => new Promise<Response>((answer, lose) => {
  const req = new Request(answer);
  requests.push(req);
  signal?.addEventListener('abort', () => { req.closed = true; lose(signal.reason as Error); });
  (does.length > 1 ? does.shift()! : does[0])(req);
});
Object.assign(globalThis, { fetch, maps, missed, __OWN_TILES__: {}, caches: undefined, localStorage: undefined });
const silent = () => {}, starts = (req: Request) => { req.send('some'); };

/** Lets all that waits for nothing but its turn happen. */
const arrive = async () => { for (let i = 0; i < 20; i++) await new Promise((next) => { setImmediate(next); }); };
/** Lets that many seconds pass on the game's clock. */
async function pass(t: TestContext, seconds: number) {
  for (let s = 0; s < seconds; s++) {
    await arrive();
    t.mock.timers.tick(1000);
  }
  await arrive();
}
const clock = (t: TestContext) => { t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] }); requests = []; };
/** How it ended, once it has. */
function ending(what: Promise<unknown>) {
  const end: { how?: string } = {};
  what.then((came) => { end.how = `came: ${String(came)}`; }, (err: Error) => { end.how = err.message; });
  return end;
}

test('a file of which nothing comes is given up after 30 s, before its answer or in the middle, and its connection is closed', async (t) => {
  clock(t);
  const { firstAnswer, NoAnswer, readWhole } = await import('../src/platform/flowing.ts');
  for (const how of [silent, starts]) {
    does = [how];
    const reading = firstAnswer(maps).then((res) => readWhole(maps, res)), end = ending(reading);
    await pass(t, 29);
    assert.equal(end.how, undefined, 'too soon');
    await pass(t, 6);
    assert.match(end.how!, /^No more data/);
    await assert.rejects(reading, NoAnswer);
    assert.ok(requests.at(-1)!.closed, 'the connection is left open');
  }
});

test('one that comes slowly is waited for, and one whose turn is long in coming while others get theirs', async (t) => {
  clock(t);
  const { firstAnswer, readWhole } = await import('../src/platform/flowing.ts');
  let slow!: Request, late!: Request;
  does = [(req) => { slow = req; req.send('0'); }, (req) => { late = req; }, silent];
  const open = async () => { const end = ending(firstAnswer(maps).then(async (res) => new TextDecoder().decode(await readWhole(maps, res)))); await arrive(); return end; };
  const [slowly, turn, never] = [await open(), await open(), await open()];
  // A piece every 20 s, for a minute and a half.
  for (let i = 1; i < 5; i++) { await pass(t, 20); slow.send(String(i)); }
  late.end('at last');
  await pass(t, 20);
  assert.equal(turn.how, 'came: at last');
  assert.equal(never.how, undefined);
  for (let i = 5; i < 7; i++) { slow.send(String(i)); await pass(t, 20); }
  assert.match(never.how!, /^No more data/, 'after 2 min others do not count for it');
  slow.end('!');
  await pass(t, 1);
  assert.equal(slowly.how, 'came: 0123456!');
});

test('a tile and a place\'s file that hang fail, and the layer asks for them again', async (t) => {
  clock(t);
  const { fetchTileFile, isDue, later, tilesOnTheWay } = await import('../src/render/worldFiles.ts'), { askPlace, NoAnswer } = await import('../src/platform/placeFiles.ts');
  for (const get of [() => fetchTileFile('trees', '14/2/2'), async () => (await askPlace(`${maps}/place.json`)).arrayBuffer()]) {
    does = [starts, (req) => { req.end('whole'); }];
    const reading = get(), end = ending(reading);
    await pass(t, 35);
    assert.ok(end.how, 'still waited for');
    await assert.rejects(reading, NoAnswer);
    assert.equal(tilesOnTheWay(), 0, 'the loading screen waits no longer');
    assert.ok(isDue({ again: later(0) }, 16));
    assert.equal(new TextDecoder().decode(await get()), 'whole');
  }
});

test('a skyline is asked for again: after no answer, one that stops in the middle and a lost connection; not when there is none', async (t) => {
  clock(t);
  const { fetchSkyline, tilesOnTheWay } = await import('../src/render/worldFiles.ts'), name = 'city/14/4957/6058.bin';
  const pack = gzipSync(writePack(new Map([[name, new Uint8Array([1, 2, 3])]])));
  const fails = [(req: Request) => { req.status(503); }, (req: Request) => { req.send(pack.subarray(0, 20)); }, (req: Request) => { req.send(pack.subarray(0, 20)); req.breakOff(); }, silent];
  for (const fail of fails) {
    requests = [];
    does = [fail, (req) => { req.end(pack); }];
    const coming = fetchSkyline(`${maps}/skyline`);
    await pass(t, 40);
    assert.deepEqual([...(await coming)!.get(name)!], [1, 2, 3]);
    assert.equal(requests.length, 2);
  }
  // Gone for good: three tries, and then the city's tiles are on their own. One the server does not have: one.
  for (const [how, tries] of [[fails[0], 3], [(req: Request) => { req.status(404); }, 1]] as const) {
    does = [how];
    requests = [];
    missed.length = 0;
    const end = ending(fetchSkyline(`${maps}/skyline`));
    await pass(t, 10);
    assert.deepEqual([end.how, requests.length, missed.length, tilesOnTheWay()], ['came: undefined', tries, 1, 0]);
  }
});
