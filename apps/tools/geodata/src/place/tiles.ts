// Web-map tiles for the place builder: Web Mercator (EPSG:3857) maths, and tiles fetched once
// (politely: one at a time) into the build cache, so building a place again downloads nothing.
// Offline (--offline), a tile missing from the cache is an error, never a download.
// Moved here from the simulator's old tools/maps (see git history).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { BUILD_CACHE } from '../paths.ts';

export const TILE = 256;
const EARTH = 6378137; // Web Mercator's sphere, metres
const UA = 'geodata place builder';

/** Network policy: offline refuses fetches; noCache bypasses cached files and re-fetches fresh. */
export const network = { offline: false, noCache: false };

/** Web Mercator pixel coordinates at zoom z (whole world 256·2^z pixels wide). */
export function mercatorPixel(lat: number, lon: number, z: number): [number, number] {
  const size = TILE * 2 ** z;
  const x = (lon + 180) / 360 * size;
  const phi = lat * Math.PI / 180;
  const y = (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2 * size;
  return [x, y];
}

/** The zoom whose ground resolution is at least as sharp as wanted (metres a pixel). */
export function zoomFor(lat: number, wanted: number, maxZoom: number) {
  for (let z = 0; z <= maxZoom; z++) {
    const metres = 2 * Math.PI * EARTH * Math.cos(lat * Math.PI / 180) / (TILE * 2 ** z);
    if (metres <= wanted) return z;
  }
  return maxZoom;
}

/** Whether an address is of tiles: by number, or by the ground they cover. */
export const isTileAddress = (url?: string | null): url is string => !!url && (url.includes('{bbox}') || ['{z}', '{x}', '{y}'].every((t) => url.includes(t)));
/** One tile's address. {bbox}: a server that is asked for any piece of ground (ArcGIS exportImage), in Web Mercator metres. */
export function tileAddress(url: string, z: number, x: number, y: number): string {
  const side = 2 * Math.PI * EARTH / 2 ** z, west = x * side - Math.PI * EARTH, north = Math.PI * EARTH - y * side;
  return url.replace('{z}', String(z)).replace('{y}', String(y)).replace('{x}', String(x))
    .replace('{bbox}', [west, north - side, west + side, north].map((v) => v.toFixed(3)).join());
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One tile as raw RGB, from the cache or the source (politely: one at a time). */
export async function tile(cacheKey: string, url: string, z: number, x: number, y: number) {
  const file = join(BUILD_CACHE, 'tiles', cacheKey, String(z), String(y), `${x}`);
  if (network.noCache || !existsSync(file)) {
    const address = tileAddress(url, z, x, y);
    if (network.offline) throw new Error(`offline, and not cached: ${cacheKey} ${z}/${x}/${y}`);
    let response: Response | undefined;
    for (let attempt = 0; attempt < 4; attempt++) {
      response = await fetch(address, { headers: { 'User-Agent': UA } });
      if (response.ok || response.status === 404) break;
      await sleep(2000 * (attempt + 1));
    }
    if (!response?.ok) throw new Error(`${response?.status} for ${address}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    await sleep(50);
  }
  const { data } = await sharp(readFileSync(file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return data;
}

/** A GET with retries, cached on disk under key (relative to the build cache). keep false: only asked for, where it is much and used once. */
export async function cached(key: string, url: string, part?: [from: number, bytes: number], keep = true): Promise<Buffer> {
  const file = join(BUILD_CACHE, key);
  if (!network.noCache && existsSync(file)) return readFileSync(file);
  if (network.offline) throw new Error(`offline, and not cached: ${key}`);
  for (let attempt = 0; ; attempt++) {
    // A line that drops is tried again as a refusal is: one of a scan's thousand pieces must not end it.
    const body = await fetch(url, { headers: { 'User-Agent': UA, ...(part && { Range: `bytes=${part[0]}-${part[0] + part[1] - 1}` }) } })
      .then(async (response) => ((part ? response.status === 206 : response.ok) ? Buffer.from(await response.arrayBuffer()) : undefined)).catch(() => undefined);
    if (body) {
      if (!body.subarray(0, 200).toString().includes('"error"')) {
        if (!keep) return body;
        mkdirSync(dirname(file), { recursive: true });
        // Whole at once: another build may be reading it.
        const mine = `${file}.${process.pid}.part`;
        writeFileSync(mine, body);
        renameSync(mine, file);
        await sleep(100);
        return body;
      }
    }
    if (attempt >= 3) throw new Error(`Failed: ${url}`);
    await sleep(2000 * (attempt + 1));
  }
}
