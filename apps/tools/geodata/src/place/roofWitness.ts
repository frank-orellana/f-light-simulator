// A second witness for the roofs of an unmarked scan that only the looser rules let in (unmarkedRoofs.ts: `late`) and no map of outlines
// knows: a close wood and a ship have a roof's shape. The aerial's near infrared tells leaves from roofs, as leaves throw it back; the scan
// itself tells water, which gives no light back. Not the open map: it stays out of the city models (docs/DECISIONS.md).
import type { ScanGrid } from './lidar.ts';
import { mercatorPixel, TILE } from './tiles.ts';
import { within } from './unmarkedRoofs.ts';
import { compositeSubTile } from './worldImagery.ts';

/** How much more near infrared than red, (n - r) / (n + r), a place throws back. */
export type GreenAt = (lat: number, lon: number) => Promise<number | undefined>;

/** The middle of what is found has more of it than this: leaves. Measured at 61 places in San Francisco: of 31 woods 27 have more, of 16 roofs none. */
const LEAVES = 0.1;
/** What has this share of water and quays round it, as far as `ROUND` m, is a ship. */
const AFLOAT = 0.5, ROUND = 8;
/** In an outline it takes more: a pier's shed is a building, a crane on a quay none, though San Francisco's outlines have one. Sheds there have at most 0.57, it 0.77. */
const AFLOAT_KNOWN = 0.65;
/** How many places of one are looked at. */
const LOOKS = 200;
/** Photos asked for at once, about. */
const LANES = 6;

/** Takes what is no roof out of `top`. late: what the looser rules let in; known: in an outline, which settles all but what stands in water. */
export async function keepRoofs({ top, width: W, height: H, cell, hits, latAt, lonAt }: Pick<ScanGrid, 'top' | 'width' | 'height' | 'cell' | 'hits' | 'latAt' | 'lonAt'>, late: Uint8Array, known: Uint8Array | undefined, south: number, west: number, greenAt?: GreenAt): Promise<void> {
  const open = (o: number) => late[o] && top[o] === top[o], seen = new Uint8Array(W * H);
  // Water gives no light back: nothing is seen of the ground within 2 m.
  let dry: Uint8Array | undefined;
  const ashore: number[][] = [], drop = (cells: readonly number[]) => { for (const o of cells) top[o] = NaN; };
  for (let first = 0; first < seen.length; first++) {
    if (seen[first] || !open(first)) continue;
    const cells = [first], marked = !!known?.[first];
    seen[first] = 1;
    for (let n = 0; n < cells.length; n++) for (const q of [cells[n] - 1, cells[n] + 1, cells[n] - W, cells[n] + W]) if (q >= 0 && q < seen.length && !seen[q] && open(q) && !!known?.[q] === marked) { seen[q] = 1; cells.push(q); }
    dry ??= within(Uint8Array.from(hits, (v) => (v ? 1 : 0)), 1, W, H, 2 / cell);
    if (afloat(cells, top, dry, W, H, ROUND / cell, marked ? AFLOAT_KNOWN : AFLOAT)) drop(cells); else if (!marked) ashore.push(cells);
  }
  const look = async () => {
    for (let cells = ashore.pop(); cells && greenAt; cells = ashore.pop()) {
      const step = Math.max(1, Math.floor(cells.length / LOOKS)), some = cells.filter((_, n) => n % step === 0);
      const looked = await Promise.all(some.map((o) => greenAt(latAt(south + Math.floor(o / W) * cell), lonAt(west + (o % W) * cell))));
      const green = looked.filter((v) => v !== undefined).sort((a, b) => a - b);
      if (green.length && green[green.length >> 1] > LEAVES) drop(cells);
    }
  };
  await Promise.all(Array.from({ length: LANES }, look));
}

/** Whether what is round some cells and no roof is mostly water. */
function afloat(cells: readonly number[], top: Float32Array, dry: Uint8Array, W: number, H: number, far: number, share: number): boolean {
  const own = new Set(cells), r = Math.round(far);
  let round = 0, water = 0;
  for (const o of cells) for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
    const i = o % W + a, j = Math.floor(o / W) + b, q = j * W + i;
    if (i < 0 || j < 0 || i >= W || j >= H || own.has(q) || top[q] === top[q]) continue;
    round++;
    if (!dry[q]) water++;
  }
  return water > share * round;
}

/** NAIP as Microsoft's Planetary Computer serves it (savedSearch.ts), with its near infrared, red and green for red, green and blue. flight: state and year. */
export function naipGreen(flight: string): GreenAt {
  const source = { id: `us-naip-${flight}-infrared`, url: `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/{naip:${flight}}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.jpg?collection=naip&assets=image&asset_bidx=image%7C4,1,2`, maxZoom: 18 };
  const ZOOM = 17, tiles = new Map<string, Promise<Buffer | undefined>>();
  return async (lat, lon) => {
    const [x, y] = mercatorPixel(lat, lon, ZOOM).map(Math.floor), tx = Math.floor(x / TILE), ty = Math.floor(y / TILE), key = `${tx}/${ty}`;
    let one = tiles.get(key);
    if (!one) {
      const lacking = new Set<string>();
      // Without it the tile would be built with the trees: better not at all.
      tiles.set(key, one = compositeSubTile([source], ZOOM, tx, ty, undefined, lacking).then((rgb) => { if (lacking.size) throw new Error(`${source.id} does not answer: ${key}`); return rgb; }));
    }
    const rgb = await one, at = ((y % TILE) * TILE + x % TILE) * 3;
    return rgb && (rgb[at] - rgb[at + 1]) / Math.max(1, rgb[at] + rgb[at + 1]);
  };
}
