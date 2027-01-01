import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countDownloads, downloads } from '../src/platform/downloads.ts';
import type { FileNews } from '../src/platform/files.ts';

const PAGE = 'https://game.test/play/', task = (url: string) => ({ url, key: url, cache: 'tiles', away: false });
const answer = (kept: boolean) => ({ status: 200, type: 'image/jpeg', size: 5, body: new ArrayBuffer(8), kept, asked: !kept });

test('a worker fetches: what comes is counted as if the page had, and when it fails the page does it', async () => {
  let worker!: { onmessage(event: { data: FileNews }): void; onerror(): void };
  const posted: { id: number; url: string }[] = [];
  Object.assign(globalThis, {
    location: new URL(PAGE),
    PerformanceObserver: Object.assign(class { observe() {} takeRecords() { return []; } }, { supportedEntryTypes: ['resource'] }),
    Worker: class { constructor() { worker = this as never; } postMessage(data: { id: number; url: string }) { posted.push(data); } },
    caches: undefined, fetch: async () => new Response('page'),
  });
  countDownloads({ app: false, places: 'https://maps.test' });
  downloads.take();
  const { readFile } = await import('../src/platform/files.ts');
  let began = 0;
  const read = (url: string) => readFile(task(url), () => { began++; });
  const [fetched, kept, failed, left] = [read('tiles/a.jpg'), read('https://maps.test/b.jpg'), read('https://maps.test/c.jpg'), read('https://maps.test/d.jpg')];
  assert.equal(posted[0].url, PAGE + 'tiles/a.jpg', 'the worker has another folder');
  const at = performance.timeOrigin;
  const told = { name: PAGE + 'tiles/a.jpg', startTime: at + 100, requestStart: 1, responseStart: 31, responseEnd: at + 1100, responseStatus: 200, encodedBodySize: 700, transferSize: 1000, initiatorType: 'fetch' };
  worker.onmessage({ data: { id: posted[0].id, told: [] } });
  assert.equal(began, 1);
  worker.onmessage({ data: { id: posted[0].id, answer: answer(false), told: [told] } });
  worker.onmessage({ data: { id: posted[1].id, answer: answer(true), told: [] } });
  worker.onmessage({ data: { id: posted[2].id, failed: 'offline', told: [] } });
  assert.equal((await fetched).body.byteLength, 8);
  assert.ok((await kept).kept);
  await assert.rejects(failed, /offline/);
  const { kinds, cached, seconds, firstByte } = downloads.take()!;
  assert.deepEqual([kinds, cached, Math.round(seconds!), firstByte], [{ photo: { files: 1, bytes: 700 } }, { files: 1, bytes: 5 }, 1, 30]);
  worker.onerror();
  assert.equal(new TextDecoder().decode((await left).body), 'page');
});
