import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { r2Settings, r2Store } from '../src/place/r2Store.ts';
import { StoreConflict } from '../src/place/releaseStore.ts';

const KEY = { accessKeyId: 'the-id', secretAccessKey: 'the-secret' };
const hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const mac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest();

/** AWS Signature Version 4, written from its description, apart from the library the store uses. */
function signed(req: IncomingMessage, body: Buffer): boolean {
  const m = /^AWS4-HMAC-SHA256 Credential=the-id\/((\d{8})\/auto\/s3\/aws4_request), ?SignedHeaders=([^,]+), ?Signature=(\w+)$/.exec(req.headers.authorization ?? '');
  if (!m || req.headers['x-amz-content-sha256'] !== hex(body)) return false;
  const [, scope, day, names, signature] = m;
  const headers = names.split(';').map((n) => `${n}:${String(req.headers[n]).trim()}\n`).join('');
  const request = [req.method, req.url, '', headers, names, hex(body)].join('\n');
  const key = mac(mac(mac(mac(`AWS4${KEY.secretAccessKey}`, day), 'auto'), 's3'), 'aws4_request');
  return mac(key, ['AWS4-HMAC-SHA256', req.headers['x-amz-date'], scope, hex(request)].join('\n')).toString('hex') === signature;
}

/** A stand-in for R2 on this computer. before, after: answers given instead, before or after the
 *  request is done (0: the connection is cut). */
async function standIn(t: TestContext) {
  const files = new Map<string, { data: Buffer; type?: string; cache?: string; encoding?: string }>();
  const s = { files, requests: 0, before: [] as number[], after: [] as number[] };
  const tagOf = (data: Buffer) => `"${createHash('md5').update(data).digest('hex')}"`;
  const answer = (req: IncomingMessage, body: Buffer): [number, string | Buffer, Record<string, string>?] => {
    const error = (status: number, code: string): [number, string] => [status, `<Error><Code>${code}</Code></Error>`];
    if (!signed(req, body)) return error(403, 'SignatureDoesNotMatch');
    const [, bucket, ...rest] = decodeURIComponent(req.url!).split('/'), key = rest.join('/');
    if (bucket !== 'maps') return error(404, 'NoSuchBucket');
    const there = files.get(key);
    if (req.method === 'GET') return there ? [200, there.data, { etag: tagOf(there.data), ...(there.encoding ? { 'content-encoding': there.encoding } : {}) }] : error(404, 'NoSuchKey');
    const from = req.headers['x-amz-copy-source'] as string | undefined;
    if (from) {
      const source = files.get(decodeURIComponent(from).replace('/maps/', ''));
      if (!source) return error(404, 'NoSuchKey');
      files.set(key, source);
      return [200, '<CopyObjectResult/>'];
    }
    const match = req.headers['if-match'];
    if ((req.headers['if-none-match'] === '*' && there) || (match && (!there || tagOf(there.data) !== match))) return error(412, 'PreconditionFailed');
    files.set(key, { data: body, type: req.headers['content-type'], cache: req.headers['cache-control'], encoding: req.headers['content-encoding'] });
    return [200, '', { etag: tagOf(body) }];
  };
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      s.requests++;
      const early = s.before.shift();
      const [status, body, headers] = early ? [early, ''] as const : answer(req, Buffer.concat(parts));
      const late = early ? undefined : s.after.shift();
      if (late === 0) { res.destroy(); return; }
      res.writeHead(late ?? status, headers).end(body);
    });
  });
  await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const settings = { endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}/maps`, bucket: 'maps', ...KEY, address: 'https://maps.example' };
  return { s, settings, store: r2Store(() => settings, { takesDrafts: true }, 1) };
}

test('Files go to R2 signed, with their type and caching, and come back whole', async (t) => {
  const { s, store } = await standIn(t);
  const data = Buffer.from([0, 255, 1, 2]);
  await store.put('field/v1/photo a+b (1).jpg', data);
  await store.put('index.json', Buffer.from('{}'));
  assert.deepEqual((await store.get('field/v1/photo a+b (1).jpg'))?.data, data);
  assert.deepEqual([...s.files.values()].map((f) => [f.type, f.cache]), [
    ['image/jpeg', 'public, max-age=31536000, immutable'], ['application/json', 'public, max-age=60']]);
  await store.copy('field/v1/photo a+b (1).jpg', 'field/v2/b.jpg');
  assert.deepEqual((await store.get('field/v2/b.jpg'))?.data, data);
  assert.equal(await store.get('none.json'), undefined);
  await assert.rejects(store.copy('none.json', 'b.json'), /refused none\.json/);
});

test('Scenery is kept compressed, and comes back as it was, also copied', async (t) => {
  const { s, store } = await standIn(t);
  const data = Buffer.from('wall '.repeat(1000));
  await store.put('tiles/1/city/a.bin', data);
  await store.copy('tiles/1/city/a.bin', 'tiles/2/city/a.bin');
  const kept = s.files.get('tiles/2/city/a.bin')!;
  assert.equal(kept.encoding, 'br');
  assert.ok(kept.data.length < 100);
  assert.deepEqual(brotliDecompressSync(kept.data), data);
  assert.deepEqual((await store.get('tiles/2/city/a.bin'))?.data, data);
  // An answer that was lost: the second try finds its own file, though it is kept in another form.
  s.after = [0];
  await store.put('tiles/2/city/b.bin', data, null);
  await store.put('tiles/1/imagery/a.jpg', data);
  assert.equal(s.files.get('tiles/1/imagery/a.jpg')!.encoding, undefined);
});

test('A file is replaced only while it is the one that was read', async (t) => {
  const { store } = await standIn(t);
  await store.put('index.json', Buffer.from('1'), null);
  await assert.rejects(store.put('index.json', Buffer.from('2'), null), StoreConflict);
  const { tag } = (await store.get('index.json'))!;
  await store.put('index.json', Buffer.from('2'), tag);
  await assert.rejects(store.put('index.json', Buffer.from('3'), tag), StoreConflict);
  assert.equal(String((await store.get('index.json'))!.data), '2');
});

test('A busy store or a lost connection is tried again, and gives up in the end', async (t) => {
  const { s, store } = await standIn(t);
  s.before = [429, 503];
  await store.put('a.bin', Buffer.from('a'));
  assert.equal(s.requests, 3);
  // Written, but the answer is lost: the second try finds its own file there.
  s.after = [0];
  await store.put('index.json', Buffer.from('mine'), null);
  assert.equal(String(s.files.get('index.json')!.data), 'mine');
  s.before = Array<number>(6).fill(500);
  await assert.rejects(store.get('a.bin'), /does not answer \(status 500\)/);
});

test('A store for players refuses the list of drafts, written or copied, before anything is sent', async (t) => {
  const { s, settings } = await standIn(t);
  const production = r2Store(() => settings, { takesDrafts: false }, 1);
  await assert.rejects(production.put('drafts.json', Buffer.from('{}')), { code: 403 });
  await assert.rejects(production.copy('index.json', 'drafts.json'), { code: 403 });
  assert.equal(s.requests, 0);
  await production.put('index.json', Buffer.from('{}'));
  assert.deepEqual([...s.files.keys()], ['index.json']);
});

test('A wrong key or bucket is an error, never an empty store', async (t) => {
  const { settings } = await standIn(t);
  await assert.rejects(r2Store(() => ({ ...settings, secretAccessKey: 'wrong' }), { takesDrafts: true }, 1).get('index.json'), (e: Error) => /refused the key/.test(e.message) && !e.message.includes('wrong'));
  await assert.rejects(r2Store(() => ({ ...settings, bucket: 'other' }), { takesDrafts: true }, 1).get('index.json'), /NoSuchBucket/);
  await assert.rejects(r2Store(() => undefined, { takesDrafts: true }).get('index.json'), /Fill in/);
});

test('The settings count once every field is filled in; a broken file does not show its key', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'r2-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'r2.json');
  const all = { endpoint: 'https://x', bucket: 'b', ...KEY, address: 'https://y' };
  assert.equal(r2Settings('test', file), undefined);
  writeFileSync(file, JSON.stringify({ test: { ...all, secretAccessKey: ' ' } }));
  assert.equal(r2Settings('test', file), undefined);
  writeFileSync(file, `\uFEFF${JSON.stringify({ test: { ...all, bucket: ' b ' } })}`);
  assert.deepEqual(r2Settings('test', file), all);
  writeFileSync(file, '{"test": {"secretAccessKey": the-secret}}');
  assert.throws(() => r2Settings('test', file), (e: Error) => !e.message.includes('the-secret'));
});
