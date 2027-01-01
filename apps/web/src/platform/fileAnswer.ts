// A file as the game keeps it: out of the browser's Cache, or fetched and put there, and read to the end. On the page or by
// a worker (fileWorker.ts), so nothing of either here.
import { firstAnswer, readWhole } from './flowing.ts';

export interface FileTask {
  url: string;
  /** Its name among those kept, and the cache they are in; none: only fetched. */
  key: string;
  cache?: string;
  /** Not fetched: only one that is kept will do. */
  away: boolean;
}
export interface FileAnswer {
  status: number;
  type: string;
  /** What the answer said its size is: on its way, if that was compressed. */
  size?: number;
  body: ArrayBuffer;
  /** It was kept; was it asked for too, in vain. */
  kept: boolean;
  asked: boolean;
}

/** The cache of the distant scenery's tiles. */
export const TILE_CACHE = 'f-light-world-tiles-v1';
/** Files on their way into a cache ahead of their use (aheadFiles.ts), by name: waited for, not fetched twice. */
export const coming = new Map<string, Promise<unknown>>();

/** Files kept at most, about 200 MB of the world's packs; past it the oldest go, KEEP staying. Counted once every CHECK new ones. */
const MOST = 1500, KEEP = 1000, CHECK = 50;
let added = 0;
/** Puts a file there. */
export async function keep(cache: Cache, key: string, res: Response) {
  await cache.put(key, res);
  if (++added % CHECK === 0) await trim(cache);
}
async function trim(cache: Cache) {
  const keys = await cache.keys();
  if (keys.length > MOST) for (const key of keys.slice(0, keys.length - KEEP)) await cache.delete(key);
}

/** Good for less than an hour: from Geodata on a developer's computer, which makes its tiles again. A store's never change. */
export const remade = (res: Response) => Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? Infinity) < 3600;

/** began: as the answer's first bytes are in, its body still to come: what to read it from. Rejected: the server did not say, and none is kept. */
export async function getFile({ url, key, cache: name, away }: FileTask, began: (answer: Response) => Response = (answer) => answer): Promise<FileAnswer> {
  const cache = name && typeof caches !== 'undefined' ? await caches.open(name).catch(() => undefined) : undefined;
  await coming.get(key);
  const found = await cache?.match(key).catch(() => undefined), hit = found?.ok ? found : undefined;
  const given = async (from: Response, kept: boolean, asked: boolean, body = from.arrayBuffer()) => ({
    status: from.status, type: from.headers.get('content-type') ?? '', size: Number(from.headers.get('content-length')) || undefined, body: await body, kept, asked,
  });
  if (hit && !remade(hit)) return given(hit, true, false);
  try {
    if (away) throw new Error('No connection: ' + url);
    const res = began(await firstAnswer(url));
    if (res.status >= 500) throw new Error(`${res.status} ${url}`); // a proxy, or the desktop app, that reaches no server
    const body = await readWhole(url, res);
    if (cache && res.ok) void keep(cache, key, new Response(body, { status: res.status, headers: res.headers })).catch(() => {});
    return await given(res, false, true, Promise.resolve(body));
  } catch (err) {
    if (hit) return given(hit, true, !away);
    throw err;
  }
}
