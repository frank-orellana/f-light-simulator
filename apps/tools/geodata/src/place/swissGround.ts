// Switzerland's own measure of its bare ground (swisstopo swissALTI3D, free to use with credit), for
// elevation.ts: rivers lie between their banks, and no roof or bridge is taken for ground. It comes in
// sheets of 1 km², of which a 4 m grid is kept: as fine as our ground ever is.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { BUILD_CACHE } from '../paths.ts';
import { fromLv95, toLv95 } from './swissCoordinates.ts';
import { cached, network } from './tiles.ts';

const SHEETS = 'https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items';
/** Heights a side of a sheet, how far apart, m, and how many sheets a side are listed at once. */
const SIDE = 250, STEP = 4, LISTED = 10;
/** Sheets in memory (125 KB each), and downloads at once. */
const KEPT = 512, AT_ONCE = 8;

let free = AT_ONCE;
const waiting: (() => void)[] = [];
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (free > 0) free--; else await new Promise<void>((go) => waiting.push(go));
  try { return await work(); } finally { const next = waiting.shift(); if (next) next(); else free++; }
}

const lists = new Map<string, Promise<Map<string, string>>>(), sheets = new Map<string, Promise<Uint16Array | undefined>>();

/** The addresses of a block's sheets, each in its latest edition. */
function listOf(e: number, n: number): Promise<Map<string, string>> {
  const key = `${e}-${n}`;
  let list = lists.get(key);
  if (!list) lists.set(key, list = inTurn(async () => {
    const a = fromLv95(e * 1000, n * 1000), b = fromLv95((e + LISTED) * 1000, (n + LISTED) * 1000), latest = new Map<string, { year: number; url: string }>();
    let url: string | undefined = `${SHEETS}?bbox=${[a.lon, a.lat, b.lon, b.lat].map((v) => v.toFixed(5)).join()}&limit=100`;
    for (let page = 0; url; page++) {
      const { features, links } = JSON.parse((await cached(`swiss/ground/${key}-${page}.json`, url)).toString()) as {
        features: { id: string; assets: Record<string, { href: string }> }[]; links: { rel: string; href: string }[];
      };
      for (const { id, assets } of features) {
        const [, year, sheet] = /_(\d{4})_(\d+-\d+)$/.exec(id) ?? [], file = Object.values(assets).find((f) => f.href.endsWith('_2_2056_5728.tif'))?.href;
        if (file && +year > (latest.get(sheet)?.year ?? 0)) latest.set(sheet, { year: +year, url: file });
      }
      url = links.find((l) => l.rel === 'next')?.href;
    }
    return new Map([...latest].map(([sheet, s]) => [sheet, s.url]));
  }));
  return list;
}

/** Heights 2 m apart, from the north west, to dm 4 m apart; 0 where any is missing (beyond the border). */
export function shorter(heights: Float32Array): Uint16Array {
  const out = new Uint16Array(SIDE * SIDE);
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const at = (j * 2 * SIDE + i) * 2, four = [heights[at], heights[at + 1], heights[at + 2 * SIDE], heights[at + 2 * SIDE + 1]];
    if (four.every((h) => h > 0 && h < 6000)) out[j * SIDE + i] = Math.round((four[0] + four[1] + four[2] + four[3]) * 2.5);
  }
  return out;
}

async function read(e: number, n: number): Promise<Uint16Array | undefined> {
  const file = join(BUILD_CACHE, `swiss/ground/${e}-${n}.bin`);
  if (network.noCache || !existsSync(file)) {
    const url = (await listOf(Math.floor(e / LISTED) * LISTED, Math.floor(n / LISTED) * LISTED)).get(`${e}-${n}`);
    if (!url) return undefined;
    await inTurn(async () => {
      const whole = `swiss/ground/${e}-${n}.tif`, { data, info } = await sharp(await cached(whole, url)).raw({ depth: 'float' }).toBuffer({ resolveWithObject: true });
      if (info.width !== 2 * SIDE || info.height !== 2 * SIDE) throw new Error(`${url}: ${info.width} x ${info.height}, not ${2 * SIDE}`);
      const all = new Float32Array(new Uint8Array(data).buffer), heights = info.channels === 1 ? all : all.filter((_, i) => i % info.channels === 0);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, shorter(heights));
      rmSync(join(BUILD_CACHE, whole));
    });
  }
  return new Uint16Array(new Uint8Array(readFileSync(file)).buffer);
}

function sheet(e: number, n: number): Promise<Uint16Array | undefined> {
  const key = `${e}-${n}`;
  let heights = sheets.get(key);
  if (!heights) {
    sheets.set(key, heights = read(e, n));
    heights.catch(() => sheets.delete(key)); // tried again the next time
    if (sheets.size > KEPT) sheets.delete(sheets.keys().next().value!);
  }
  return heights;
}

/** Whether a place may be in Switzerland: its box, which has some of its neighbours in it. */
export const nearSwitzerland = (lat: number, lon: number) => lat > 45.8 && lat < 47.83 && lon > 5.94 && lon < 10.51;

/** The ground's height above the sea, m, or undefined where Switzerland has not measured it. */
export async function swissGround(lat: number, lon: number): Promise<number | undefined> {
  if (!nearSwitzerland(lat, lon)) return undefined;
  const [east, north] = toLv95(lat, lon), x = east / STEP - 0.5, y = north / STEP - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
  const at = async (i: number, j: number) => {
    const e = Math.floor(i / SIDE), n = Math.floor(j / SIDE);
    return (await sheet(e, n))?.[(SIDE - 1 - (j - n * SIDE)) * SIDE + i - e * SIDE] || undefined;
  };
  const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
  if (a === undefined || b === undefined || c === undefined || d === undefined) return undefined;
  return ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty) / 10;
}
