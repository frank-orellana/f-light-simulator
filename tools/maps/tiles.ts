// Web-map tiles for the map tools: Web Mercator (EPSG:3857) maths, and tiles fetched once
// (politely: one at a time) into tools/.cache, so running a tool again downloads nothing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const CACHE = join(dirname(fileURLToPath(import.meta.url)), '..', '.cache', 'tiles');
export const TILE = 256;
const EARTH = 6378137; // Web Mercator's sphere, metres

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One tile as raw RGB, from the cache or the source (politely: one at a time). */
export async function tile(source: string, url: string, z: number, x: number, y: number) {
  const file = join(CACHE, source, String(z), String(y), `${x}`);
  if (!existsSync(file)) {
    const address = url.replace('{z}', String(z)).replace('{y}', String(y)).replace('{x}', String(x));
    let response: Response | undefined;
    for (let attempt = 0; attempt < 4; attempt++) {
      response = await fetch(address, { headers: { 'User-Agent': 'f-light-simulator map tools' } });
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
