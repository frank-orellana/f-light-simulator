import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answered, countArrived, countDownloads, countKept, downloads, fetching } from '../src/platform/downloads.ts';

// What Chrome tells of a file. Of another origin's only its status and when it came, without Timing-Allow-Origin.
interface Told { name: string; encodedBodySize?: number; transferSize?: number; responseStatus?: number; initiatorType?: string }
let news: object[] = [];
Object.assign(globalThis, {
  PerformanceObserver: Object.assign(class { observe() {} takeRecords() { return news.splice(0); } }, { supportedEntryTypes: ['resource'] }),
});
const own = (file: Told) => ({ startTime: 100, requestStart: 110, responseStart: 150, responseEnd: 1100, responseStatus: 200, initiatorType: 'fetch', transferSize: (file.encodedBodySize ?? 0) + 300, ...file });
const foreign = (file: Told) => ({ ...own(file), requestStart: 0, responseStart: 0, transferSize: 0, encodedBodySize: 0 });
const sized = (url: string, size: number) => { answered(url, new Response('', { headers: { 'content-length': String(size) } }), 0); };
const open = (href: string, page: Parameters<typeof countDownloads>[0]) => {
  Object.assign(globalThis, { location: { href } });
  countDownloads(page);
};
const told = (...files: object[]) => { news = files; countArrived(); return downloads.take(); };

test('the web: from the network, from the browser\'s cache, missing, failed and tried again', () => {
  open('https://game.test/play/', { app: false, api: 'https://api.test', places: 'https://maps.test' });
  sized('https://maps.test/kbos/near.jpg', 5000);
  sized('https://maps.test/kbos/terrain.bin', 2000);
  assert.deepEqual(told(
    own({ name: 'https://game.test/play/a.js', encodedBodySize: 1000 }),
    own({ name: 'https://game.test/play/b.js', encodedBodySize: 700, transferSize: 0 }),
    own({ name: 'https://game.test/play/c.js', encodedBodySize: 500, transferSize: 300 }), // it still holds (304)
    foreign({ name: 'https://maps.test/kbos/near.jpg' }),
    foreign({ name: 'https://maps.test/previews/kbos-1.webp', responseStatus: 0, initiatorType: 'img' }), // the page is told nothing
    foreign({ name: 'https://maps.test/kbos/x.bin', responseStatus: 404 }),
    foreign({ name: 'https://maps.test/kbos/none.bin', responseStatus: 0 }),
    foreign({ name: 'https://maps.test/kbos/none.bin', responseStatus: 503 }),
    foreign({ name: 'https://maps.test/kbos/terrain.bin' }),
    own({ name: 'https://api.test/v1/events', encodedBodySize: 1 }),
    own({ name: 'blob:https://game.test/1', encodedBodySize: 1 }),
  ), {
    seconds: 1, firstByte: 40, cached: { files: 2, bytes: 1200 }, unsized: 1, missing: 1, failed: 2, retried: 1,
    kinds: { code: { files: 1, bytes: 1000 }, photo: { files: 1, bytes: 5000 }, pictures: { files: 1, bytes: 0 }, ground: { files: 1, bytes: 2000 } },
  });
});

test('a worker\'s script, which Chrome says came before it was asked for, takes no time', () => {
  open('https://game.test/play/', { app: false });
  assert.equal(told({ ...own({ name: 'https://game.test/play/worker.js', encodedBodySize: 9 }), startTime: 2000 })!.seconds, 0);
});

test('an app: its own files are no downloads; the maps under its own address are, read or only kept', async () => {
  open('flight://game/index.html', { app: true, api: '/api', places: 'places-dev' });
  const keep = async (path: string, status = 200) => {
    const answer = answered(path, new Response('12345', { status, headers: { 'content-length': '5' } }), performance.now());
    assert.equal(answer.status, status);
    assert.equal(await answer.clone().text(), '12345'); // as the cache does, the answer itself unread
  };
  for (const [path, status] of [['kbos/near.jpg', 200], ['kbos/near.jpg', 200], ['kbos/x.bin', 404], ['kbos/y.bin', 502]] as const) await keep('places-dev/' + path, status);
  const { seconds: _, firstByte: __, ...sums } = told(
    own({ name: 'flight://game/assets/a.js', encodedBodySize: 1000 }), own({ name: 'flight://game/api/v1/me', encodedBodySize: 10 }),
    own({ name: 'flight://game/places-dev/kbos/near.jpg', encodedBodySize: 5 }),
  );
  assert.deepEqual(sums, { app: 1, cached: { files: 1, bytes: 5 }, missing: 1, failed: 1, kinds: { photo: { files: 1, bytes: 5 } } });
});

test('what the game keeps counts once a page, and not when the page itself fetched it; the rest of a map is for later', () => {
  open('https://game.test/play/', { app: false });
  const file = () => new Response('', { headers: { 'content-length': '40' } });
  countKept('https://maps.test/k/a.bin', file());
  countKept('https://maps.test/k/a.bin', file());
  fetching('https://maps.test/k/b.bin');
  countKept('https://maps.test/k/b.bin', file());
  fetching('https://maps.test/k/far.jpg', true);
  sized('https://maps.test/k/far.jpg', 7);
  const far = foreign({ name: 'https://maps.test/k/far.jpg' });
  assert.deepEqual(told(far, own({ name: far.name, encodedBodySize: 7 })), { seconds: 1, firstByte: 40, cached: { files: 1, bytes: 40 }, kinds: { later: { files: 1, bytes: 7 }, photo: { files: 1, bytes: 7 } } });
});

test('asked for twice before it was kept, together or in turn: downloaded once, then from the browser, which does not tell of the store', () => {
  open('https://game.test/play/', { app: false });
  const url = 'https://maps.test/k/terrain.bin', file = foreign({ name: url });
  const ask = () => { fetching(url); sized(url, 30); };
  ask(); ask();
  const { cached, kinds } = told(file, file)!;
  assert.deepEqual({ cached, kinds }, { cached: { files: 1, bytes: 30 }, kinds: { ground: { files: 1, bytes: 30 } } });
  ask();
  assert.deepEqual(told(file)?.cached, { files: 1, bytes: 30 });
});
