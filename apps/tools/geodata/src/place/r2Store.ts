// A store on Cloudflare R2, over its S3 API (docs/CONTENT_RELEASES.md, Maps for players).
// Its keys are in a private file outside Git, read on every use, so no restart is needed.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';
import { AwsClient } from 'aws4fetch';
import { cacheControlOf, checkKey, StoreConflict, StoreError, type ReleaseStore, type StoreRules } from './releaseStore.ts';

export interface R2Settings {
  /** https://<account>.r2.cloudflarestorage.com, as Cloudflare shows it beside the key. */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Where players download from: the bucket's own domain. */
  address: string;
}

export const R2_FILE = path.resolve(process.env.F_LIGHT_R2 ?? path.join(homedir(), '.f-light', 'r2.json'));
const FIELDS = ['endpoint', 'bucket', 'accessKeyId', 'secretAccessKey', 'address'] as const;

/** A store's settings; undefined while any of them is still empty. */
export function r2Settings(name: string, file = R2_FILE): R2Settings | undefined {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
  let all: Record<string, Partial<R2Settings> | undefined>;
  // JSON.parse quotes the text around the mistake, which may be the key.
  try { all = JSON.parse(text.replace(/^\uFEFF/, '')) as typeof all; } catch { throw new StoreError(`${file} is not valid JSON.`); }
  const s = all[name];
  return s && FIELDS.every((f) => typeof s[f] === 'string' && s[f].trim()) ? Object.fromEntries(FIELDS.map((f) => [f, s[f]!.trim()])) as unknown as R2Settings : undefined;
}

const pack = promisify(brotliCompress);
/** Kept in Brotli, a third of the size for a city; browsers unpack it themselves. Photos are small already, and Cloudflare packs JSON on the way. */
const packed = (key: string) => key.endsWith('.bin') || (key.endsWith('.pack') && !key.includes('/photo/'));

const TYPES: Record<string, string> = {
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
};
/** As the signature has it: everything but letters, digits and -_.~ in %XX. */
const encodeKey = (key: string) => key.split('/').map((part) =>
  encodeURIComponent(part).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');
const TRIES = 6;
/** Cloudflare also shows the endpoint with the bucket's name behind it. */
const originOf = (endpoint: string) => {
  try { return new URL(endpoint).origin; } catch { throw new StoreError(`The endpoint in ${R2_FILE} is not an address (https://…).`); }
};

/** firstWait: ms before the second try, doubled each time. R2 takes one write a second to the same key. */
export function r2Store(settings: () => R2Settings | undefined, rules: StoreRules, firstWait = 300): ReleaseStore {
  async function send(method: 'GET' | 'PUT', key: string, headers: Record<string, string> = {}, data?: Buffer) {
    const s = settings();
    if (!s) throw new StoreError(`Fill in the store's settings first: ${R2_FILE}`);
    const client = new AwsClient({ accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey, service: 's3', region: 'auto' });
    const url = `${originOf(s.endpoint)}/${s.bucket}/${encodeKey(key)}`;
    let trouble = '';
    for (let n = 0; n < TRIES; n++) {
      if (n) await sleep(firstWait * 2 ** (n - 1));
      const request = await client.sign(url, {
        method, body: data && new Uint8Array(data),
        headers: { ...headers, 'x-amz-content-sha256': createHash('sha256').update(data ?? '').digest('hex') },
      });
      // Not signed: Cloudflare may change it on the way. Compressed on the way, a file's tag would be a weak one.
      // What is kept compressed comes so all the same, and fetch unpacks it.
      request.headers.set('accept-encoding', 'identity');
      try {
        const res = await fetch(request, { signal: AbortSignal.timeout(120_000) });
        const body = Buffer.from(await res.arrayBuffer());
        if (res.status < 500 && res.status !== 429) return { status: res.status, body, tag: res.headers.get('etag') ?? '', again: n > 0 };
        trouble = `status ${res.status}`;
      } catch (e) {
        trouble = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
      }
    }
    throw new StoreError(`The online store does not answer (${trouble}): try again.`);
  }
  const refused = (key: string, { status, body }: { status: number; body: Buffer }) => {
    const code = /<Code>(\w+)<\/Code>/.exec(body.toString('utf8'))?.[1] ?? '';
    return new StoreError(status === 401 || status === 403
      ? `The online store refused the key (${code || status}): check ${R2_FILE}`
      : `The online store refused ${key} (${status} ${code}).`);
  };

  const get: ReleaseStore['get'] = async (key) => {
    const r = await send('GET', key);
    if (r.status === 200) return { data: r.body, tag: r.tag };
    // A missing bucket is a 404 too, and must not read as an empty store.
    if (r.status === 404 && r.body.includes('NoSuchKey')) return undefined;
    throw refused(key, r);
  };
  return {
    takesDrafts: rules.takesDrafts, get,
    put: async (key, data, replaces) => {
      checkKey(key, rules);
      const r = await send('PUT', key, {
        'content-type': TYPES[path.extname(key)] ?? 'application/octet-stream', 'cache-control': cacheControlOf(key),
        ...(packed(key) ? { 'content-encoding': 'br' } : {}),
        ...(replaces === null ? { 'if-none-match': '*' } : replaces === undefined ? {} : { 'if-match': replaces }),
      }, packed(key) ? await pack(data) : data);
      if (r.status === 200) return;
      if (r.status !== 412) throw refused(key, r);
      // An earlier try may have arrived although its answer did not.
      if (r.again && (await get(key))?.data.equals(data)) return;
      throw new StoreConflict(key);
    },
    copy: async (from, to) => {
      checkKey(to, rules);
      const s = settings();
      const r = await send('PUT', to, { 'x-amz-copy-source': `/${s?.bucket}/${encodeKey(from)}` });
      // S3 may answer 200 and tell of the failure in the body.
      if (r.status !== 200 || r.body.includes('<Error>')) throw refused(from, r);
    },
  };
}
