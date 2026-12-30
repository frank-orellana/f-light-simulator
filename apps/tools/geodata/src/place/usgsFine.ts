// The United States' finest measure of bare ground (USGS 3DEP by lidar, 1 m; public domain), for elevation.ts: only
// where the ground is steep, as walls are what 10 m rounds off and what a photo from above cannot show. It comes by
// project, in squares of 10 km by UTM zone, up to 330 MB each, of which only the pieces that are needed are read.
// Not every wall has been measured. How much of it counts is worked out every second of arc (some 30 m) and evens
// out between, so where it starts and ends there is no step.
import { kept, nearUnitedStates, piece, readHead, usgsGround, type Sheet, HEAD, NOTHING } from './usgsGround.ts';
import { cached } from './tiles.ts';
import { toUtm } from './utm.ts';

const INDEX = 'https://tnmaccess.nationalmap.gov/api/v1/products?datasets=Digital%20Elevation%20Model%20(DEM)%201%20meter&max=200&outputFormat=JSON&bbox=';
/** The index is asked for squares of this many a degree. */
const LISTED = 10;
/** Spots a degree where it is worked out how much the finest counts, and how many a side are kept together. */
const SPOTS = 3600, SIDE = 32;
/** Blocks in memory: a place's width of them. */
const KEPT = 64;
/** By the ground's rise over run in the 10 m heights: from the first on the finest counts, from the second wholly (19 and 31 degrees). */
const STEEP = [0.35, 0.6] as const;

interface Product { downloadURL: string; publicationDate: string; boundingBox: { minX: number; maxX: number; minY: number; maxY: number } }
const lists = new Map<string, Promise<Product[]>>(), heads = new Map<string, Promise<Sheet>>(), blocks = new Map<string, Promise<Block | undefined>>();

/** The files with some of a square of the index, the newest first. */
const listed = (y: number, x: number) => kept(lists, `${y},${x}`, async () => {
  const box = [x / LISTED, y / LISTED, (x + 1) / LISTED, (y + 1) / LISTED].map((v) => v.toFixed(1)).join();
  const { items } = JSON.parse((await cached(`usgs/fine/list/${box}.json`, INDEX + box)).toString()) as { items: Product[] };
  return items.filter((p) => /_1M_\d+_x\d+y\d+_\w+\.tif$/.test(p.downloadURL)).sort((a, b) => b.publicationDate.localeCompare(a.publicationDate) || a.downloadURL.localeCompare(b.downloadURL));
});
const headOf = (url: string) => kept(heads, url, async () => {
  const name = url.slice(url.lastIndexOf('/') + 1, -4);
  return readHead(await cached(`usgs/fine/${name}/head`, url, [0, HEAD]), `fine/${name}`, url);
});

/** share: how much the finest counts at each spot; sheets: what it is read from; pieces: all of theirs that the block needs. */
interface Block { share: Float32Array; zone: number; sheets: { sheet: Sheet; pieces: Map<number, Float32Array> }[] }

const smooth = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
const ACROSS = SIDE + 1;

/** A height of the finest between its four numbers, undefined where the block has none. e, n: m east and north in its zone. */
function fine({ sheets }: Pick<Block, 'sheets'>, e: number, n: number): number | undefined {
  for (const { sheet: s, pieces } of sheets) {
    const x = e - s.west - 0.5, y = s.north - n - 0.5, i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i + 1 >= s.width || j + 1 >= s.width) continue;
    const at = (u: number, v: number) => pieces.get(Math.floor(v / s.side) * s.across + Math.floor(u / s.side))?.[(v % s.side) * s.side + u % s.side] ?? NaN;
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1), tx = x - i, ty = y - j;
    if (Math.min(a, b, c, d) > NOTHING) return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
  return undefined;
}

/** The mean of the heights a metre apart in a square of `cell` m about a spot, of those that are known; undefined where the spot's own is not. */
export function cellMean(height: (e: number, n: number) => number | undefined, e: number, n: number, cell: number): number | undefined {
  const own = height(e, n), side = Math.round(cell);
  if (own === undefined || side <= 1) return own;
  let sum = 0, count = 0;
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const h = height(e + i + (1 - side) / 2, n + j + (1 - side) / 2);
    if (h !== undefined) { sum += h; count++; }
  }
  return count ? sum / count : own;
}

/**
 * How much the finest counts at `across` x `across` spots, by the 10 m heights there and at two more each way (rows from
 * the south): by the steepest at the spot and those round it. None where nothing is steep. east, north: m between spots.
 */
export function steepShare(heights: readonly (number | undefined)[], across: number, east: number, north: number): Float32Array | undefined {
  const n = across + 2, wide = n + 2, slope = new Float32Array(n * n), share = new Float32Array(across * across);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = (j + 1) * wide + i + 1, h = heights[k];
    if (h === undefined) continue;
    // Each way by itself: a wall between two spots is steep on one side only.
    const rise = (d: number) => Math.max(Math.abs((heights[k + d] ?? h) - h), Math.abs((heights[k - d] ?? h) - h));
    slope[j * n + i] = Math.hypot(rise(1) / east, rise(wide) / north);
  }
  for (let j = 0; j < across; j++) for (let i = 0; i < across; i++) {
    let most = 0;
    for (let v = 0; v <= 2; v++) for (let u = 0; u <= 2; u++) most = Math.max(most, slope[(j + v) * n + i + u]);
    share[j * across + i] = smooth(...STEEP, most);
  }
  return share.some((s) => s > 0) ? share : undefined;
}

/** The block from spot (y, x) on, by SIDE; none where no ground is steep or nobody measured it. */
async function read(y0: number, x0: number): Promise<Block | undefined> {
  const n = ACROSS + 2, wide = n + 2, step = 111320 / SPOTS;
  const heights = await Promise.all(Array.from({ length: wide * wide }, (_, k) => usgsGround((y0 + Math.floor(k / wide) - 2) / SPOTS, (x0 + k % wide - 2) / SPOTS)));
  const share = steepShare(heights, ACROSS, step * Math.cos(y0 / SPOTS * Math.PI / 180), step);
  if (!share) return undefined;

  const south = (y0 - 1) / SPOTS, north = (y0 + SIDE + 1) / SPOTS, west = (x0 - 1) / SPOTS, east = (x0 + SIDE + 1) / SPOTS, urls = new Set<string>();
  for (let y = Math.floor(south * LISTED); y <= Math.floor(north * LISTED); y++) for (let x = Math.floor(west * LISTED); x <= Math.floor(east * LISTED); x++) {
    for (const { downloadURL, boundingBox: b } of await listed(y, x)) if (b.minX < east && b.maxX > west && b.minY < north && b.maxY > south) urls.add(downloadURL);
  }
  // One UTM zone to a block: beside the line between two both have files. An older file is read only where the newer have holes.
  const zones = [...urls].map((url) => +/_1M_(\d+)_/.exec(url)![1]), zone = zones[0], out: Block = { share, zone, sheets: [] };
  let there: boolean[] = [];
  const look = () => there = Array.from({ length: n * n }, (_, k) => fine(out, ...toUtm((y0 + Math.floor(k / n) - 1) / SPOTS, (x0 + k % n - 1) / SPOTS, zone)) !== undefined);
  for (const [k, url] of [...urls].entries()) {
    if (zones[k] !== zone) continue;
    const sheet = await headOf(url), corners = [[south, west], [south, east], [north, west], [north, east]].map(([lat, lon]) => toUtm(lat, lon, zone));
    const at = (v: number) => Math.min(sheet.across - 1, Math.max(0, Math.floor(v / sheet.side))), es = corners.map((c) => c[0] - sheet.west), ns = corners.map((c) => sheet.north - c[1]);
    if (Math.min(...es) >= sheet.width || Math.max(...es) <= 0 || Math.min(...ns) >= sheet.width || Math.max(...ns) <= 0) continue;
    const pieces = new Map<number, Float32Array>();
    for (let j = at(Math.min(...ns)); j <= at(Math.max(...ns)); j++) for (let i = at(Math.min(...es)); i <= at(Math.max(...es)); i++) {
      const p = j * sheet.across + i;
      if (sheet.sizes[p]) pieces.set(p, await piece(sheet, p));
    }
    out.sheets.push({ sheet, pieces });
    if (!look().includes(false)) break;
  }
  if (!there.includes(true)) return undefined;
  // None of it at a spot that has a neighbour without.
  for (let j = 0; j < ACROSS; j++) for (let i = 0; i < ACROSS; i++) {
    for (let v = 0; v <= 2; v++) for (let u = 0; u <= 2; u++) if (!there[(j + v) * n + i + u]) share[j * ACROSS + i] = 0;
  }
  return share.some((s) => s > 0) ? out : undefined;
}

/** The ground's mean height over `cell` m, and how much it counts beside the 10 m one, 0 to 1; undefined where that is all there is. */
export async function usgsFine(lat: number, lon: number, cell: number): Promise<{ height: number; share: number } | undefined> {
  if (!nearUnitedStates(lat, lon)) return undefined;
  const y = lat * SPOTS, x = lon * SPOTS, y0 = Math.floor(y / SIDE) * SIDE, x0 = Math.floor(x / SIDE) * SIDE;
  const block = await kept(blocks, `${y0},${x0}`, () => read(y0, x0), KEPT);
  if (!block) return undefined;
  const i = Math.floor(x - x0), j = Math.floor(y - y0), tx = x - x0 - i, ty = y - y0 - j, at = j * ACROSS + i, s = block.share;
  const share = (s[at] * (1 - tx) + s[at + 1] * tx) * (1 - ty) + (s[at + ACROSS] * (1 - tx) + s[at + ACROSS + 1] * tx) * ty;
  const height = share > 0 ? cellMean((e, n) => fine(block, e, n), ...toUtm(lat, lon, block.zone), cell) : undefined;
  return height === undefined ? undefined : { height, share };
}
