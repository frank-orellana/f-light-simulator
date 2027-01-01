// Web Mercator tile math, HTTP tile fetching with magic-byte sniffing & blank-tile detection,
// footprint selection helpers, coverage probing, and size estimation.
import { deflateRawSync } from 'node:zlib';
import { UA } from './paths.ts';
import { boxesIntersect, pointInBBoxes } from './sources.ts';
import { fetchPhotoTile } from './place/savedSearch.ts';
import { tileAddress } from './place/tiles.ts';
import type { BBox, TileSource } from './sources.ts';

export const TINY = 1200; // bytes: tiles smaller than this are probably blank

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export const httpErr = (code: number, msg: string): HttpError => new HttpError(code, msg);

// ---------- tile math (EPSG:3857 / OSM slippy tiles) ----------
const O = 20037508.342789244;

export function tileBBox(z: number, x: number, y: number): BBox {
  const sz = (2 * O) / 2 ** z;
  return [-O + x * sz, O - (y + 1) * sz, -O + (x + 1) * sz, O - y * sz];
}

export const x2lon = (x: number, z: number): number => (x / 2 ** z) * 360 - 180;
export const y2lat = (y: number, z: number): number =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
export const lon2x = (lon: number, z: number): number => Math.floor(((lon + 180) / 360) * 2 ** z);
export function lat2y(lat: number, z: number): number {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}
export const tileWgsBBox = (z: number, x: number, y: number): BBox => [
  x2lon(x, z),
  y2lat(y + 1, z),
  x2lon(x + 1, z),
  y2lat(y, z),
];

export function tileUrl(s: TileSource, z: number, x: number, y: number): string {
  if (s.type === 'xyz') {
    return tileAddress(s.url, z, x, y);
  }
  const [a, b, c, d] = tileBBox(z, x, y);
  const sep = s.url.includes('?') ? '&' : '?';
  return (
    `${s.url}${sep}SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=${encodeURIComponent(s.layers)}` +
    `&STYLES=&SRS=EPSG:3857&BBOX=${a},${b},${c},${d}&WIDTH=256&HEIGHT=256` +
    `&FORMAT=${encodeURIComponent(s.format || 'image/jpeg')}&TRANSPARENT=FALSE`
  );
}

const EXT_MAP: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/tiff': 'tif',
  'image/gif': 'gif',
};
export const extFor = (ct: string): string => EXT_MAP[ct] || 'bin';

export function sniffImageType(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (
    (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
    (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)
  ) {
    return 'image/tiff';
  }
  if (buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return null;
}

export function isBlankTile(buf: Buffer | undefined, ct: string | undefined): boolean {
  if (!buf || buf.length < TINY) return true;
  if (ct === 'image/jpeg' || ct === 'image/jpg') {
    let i = 2;
    while (i + 3 < buf.length) {
      if (buf[i] !== 0xff) break;
      while (i < buf.length && buf[i] === 0xff) i++;
      if (i >= buf.length) break;
      const m = buf[i++];
      if (m === 0xd9) break;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) continue;
      if (i + 2 > buf.length) break;
      const len = buf.readUInt16BE(i);
      if (m === 0xda) {
        const scan = buf.subarray(i + len, buf.length - 2);
        return scan.length < 128 || deflateRawSync(scan).length < 128;
      }
      i += len;
    }
  }
  return false;
}

export type TileFetchResult =
  | { status: 'ok'; buf: Buffer; ct: string }
  | { status: 'missing'; code: number }
  | { status: 'failed'; error: string };

export async function getTile(
  s: TileSource,
  z: number,
  x: number,
  y: number,
  tries = 3,
): Promise<TileFetchResult> {
  let last: unknown;
  for (let a = 0; a < tries; a++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetchPhotoTile(s.id, s.url, (url) => tileUrl({ ...s, url }, z, x, y), {
        headers: { 'User-Agent': UA, Accept: 'image/*' },
        signal: ctl.signal,
      });
      const ct = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (r.status === 404 || r.status === 204) return { status: 'missing', code: r.status };
      if (r.status === 429 || r.status >= 500) {
        last = new Error('HTTP ' + r.status);
        await sleep(1000 * (a + 1) * (r.status === 429 ? 3 : 1));
        continue;
      }
      if (!r.ok) return { status: 'failed', error: 'HTTP ' + r.status };
      const buf = Buffer.from(await r.arrayBuffer());
      const mime = ct.startsWith('image/') ? ct : sniffImageType(buf);
      if (!mime) {
        return {
          status: 'failed',
          error: 'content-type ' + ct + ': ' + buf.subarray(0, 120).toString('utf8').replace(/\s+/g, ' '),
        };
      }
      return { status: 'ok', buf, ct: mime };
    } catch (e) {
      last = e;
      await sleep(500 * (a + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: 'failed', error: String((last instanceof Error ? last.message : last) || 'fetch failed') };
}

// ---------- selection helpers ----------
export interface TileSelection {
  z: number;
  tiles: [number, number][];
}

export function validateSel(sel: unknown): TileSelection {
  const s = sel as Partial<TileSelection> | null | undefined;
  if (!s || !Number.isInteger(s.z) || !Array.isArray(s.tiles) || !s.tiles.length) {
    throw httpErr(400, 'empty selection');
  }
  const z = s.z as number;
  if (z < 0 || z > 16 || s.tiles.length > 20000) throw httpErr(400, 'bad selection');
  const n = 2 ** z;
  const tiles = s.tiles
    .map((t): [number, number] => [t[0] | 0, t[1] | 0])
    .filter((t) => t[0] >= 0 && t[1] >= 0 && t[0] < n && t[1] < n);
  if (!tiles.length) throw httpErr(400, 'empty selection');
  return { z, tiles };
}

export function levelRange(sel: TileSelection, zminIn: unknown, zmaxIn: unknown, s: TileSource): [number, number] {
  const zmax = Math.min(Math.max(Number(zmaxIn) | 0, 0), s.maxZoom, 22);
  const zmin = Math.min(Math.max(Number(zminIn) | 0, 0), zmax);
  return [zmin, zmax];
}

export function* levelTiles(sel: TileSelection, z: number): Generator<[number, number, number]> {
  if (z >= sel.z) {
    const n = 2 ** (z - sel.z);
    for (const [x, y] of sel.tiles) {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) yield [z, x * n + i, y * n + j];
      }
    }
  } else {
    const d = 2 ** (sel.z - z);
    const seen = new Set<string>();
    for (const [x, y] of sel.tiles) {
      const px = Math.floor(x / d);
      const py = Math.floor(y / d);
      const k = px + ',' + py;
      if (!seen.has(k)) {
        seen.add(k);
        yield [z, px, py];
      }
    }
  }
}

export function countLevels(sel: TileSelection, zmin: number, zmax: number): Record<number, number> {
  const out: Record<number, number> = {};
  for (let z = zmin; z <= zmax; z++) {
    if (z >= sel.z) {
      out[z] = sel.tiles.length * 4 ** (z - sel.z);
    } else {
      const d = 2 ** (sel.z - z);
      out[z] = new Set(sel.tiles.map(([x, y]) => Math.floor(x / d) + ',' + Math.floor(y / d))).size;
    }
  }
  return out;
}

export function randomTile(sel: TileSelection, z: number): [number, number, number] {
  const [x, y] = sel.tiles[Math.floor(Math.random() * sel.tiles.length)];
  if (z >= sel.z) {
    const n = 2 ** (z - sel.z);
    return [z, x * n + Math.floor(Math.random() * n), y * n + Math.floor(Math.random() * n)];
  }
  const d = 2 ** (sel.z - z);
  return [z, Math.floor(x / d), Math.floor(y / d)];
}

export function selBBox(sel: TileSelection): BBox {
  const xs = sel.tiles.map((t) => t[0]);
  const ys = sel.tiles.map((t) => t[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs) + 1;
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys) + 1;
  return [x2lon(x0, sel.z), y2lat(y1, sel.z), x2lon(x1, sel.z), y2lat(y0, sel.z)].map((v) =>
    Number(v.toFixed(6)),
  ) as BBox;
}

// ---------- concurrency pool / probe / estimate ----------
export async function pool<T, R>(items: T[], n: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

export interface ProbeResult {
  id: string;
  status: string;
  bytes: number;
  ms: number;
  covered: boolean;
  error?: string;
}

export async function probeAll(sources: TileSource[], lat: number, lon: number): Promise<ProbeResult[]> {
  return pool(sources, 6, async (s) => {
    if (!pointInBBoxes(s.bboxes, lat, lon)) {
      return { id: s.id, status: 'out_of_area', bytes: 0, ms: 0, covered: false };
    }
    const z = Math.min(15, s.maxZoom);
    const t0 = Date.now();
    const r = await getTile(s, z, lon2x(lon, z), lat2y(lat, z), 1);
    const bytes = r.status === 'ok' ? r.buf.length : 0;
    return {
      id: s.id,
      status: r.status,
      bytes,
      ms: Date.now() - t0,
      covered: r.status === 'ok' && !isBlankTile(r.buf, r.ct),
      error: r.status === 'failed' ? r.error : undefined,
    };
  });
}

export interface EstimateRequest {
  sourceId: string;
  sel: TileSelection;
  zmin: number;
  zmax: number;
}

export async function estimateSelection(sources: TileSource[], b: EstimateRequest) {
  const s = sources.find((x) => x.id === b.sourceId);
  if (!s) throw httpErr(400, 'unknown source');
  const sel = validateSel(b.sel);
  const [zmin, zmax] = levelRange(sel, b.zmin, b.zmax, s);
  const levels = countLevels(sel, zmin, zmax);
  const total = Object.values(levels).reduce((a, c) => a + c, 0);
  const pol = { level: s.policy.level, msg: s.policy.msg, cap: s.policy.cap, over_cap: total > s.policy.cap };
  if (!boxesIntersect(s.bboxes, selBBox(sel))) {
    return {
      zmin,
      zmax,
      levels,
      total,
      sampled: 0,
      sample_ok: 0,
      sample_with_imagery: 0,
      avg_bytes: 0,
      est_bytes: 0,
      est_bytes_full: 0,
      coverage_fraction: 0,
      out_of_area: true,
      errors: [] as string[],
      policy: pol,
    };
  }
  const picks = Array.from({ length: Math.min(10, total) }, () => randomTile(sel, zmax));
  const res = await pool(picks, 3, async ([z, x, y]) => {
    const r = await getTile(s, z, x, y, 1);
    await sleep(150);
    return r;
  });
  const ok = res.filter((r): r is Extract<TileFetchResult, { status: 'ok' }> => r.status === 'ok');
  const good = ok.filter((r) => !isBlankTile(r.buf, r.ct));
  const avg = good.length ? good.reduce((a, r) => a + r.buf.length, 0) / good.length : 0;
  const coverage = res.length ? good.length / res.length : 0;
  return {
    zmin,
    zmax,
    levels,
    total,
    sampled: res.length,
    sample_ok: ok.length,
    sample_with_imagery: good.length,
    avg_bytes: Math.round(avg),
    est_bytes: Math.round(total * avg * (coverage || 0)),
    est_bytes_full: Math.round(total * avg),
    coverage_fraction: coverage,
    errors: res
      .filter((r): r is Extract<TileFetchResult, { status: 'failed' }> => r.status === 'failed')
      .map((r) => r.error)
      .slice(0, 3),
    policy: pol,
  };
}
