// How high the open map's buildings are that it knows no height of, and what of its buildings a city's own model leaves out, by the city's
// laser scan: for openFreeMapBuildings.ts. The scan may be older than a building, so it only ever makes one higher that the map has no
// height for, and adds what stood when it was flown and the map still has: nothing is made lower, and nothing goes.
import { standsAt } from '@f-light/core/citySolids';
import { frameOf, groundAt, OVER, seenOf } from './cityDecks.ts';
import { CITY_SCANS } from './cityScans.ts';
import { rise, type Box, type Footprint, type Part } from './footprints.ts';
import { standsIn } from './scanCompare.ts';
import { MARK } from './scanSeen.ts';
import { cityOf, covered, setCover, type TileKey } from './simCore.ts';

/** What the laser scan has standing on a tile, in cells of 1 m from its south-west corner: m from the sea, NaN: nothing, or a bridge. ground: ours, in the same metres. */
export interface Standing { width: number; height: number; top: Float32Array; ground: (x: number, z: number) => Promise<number> }

const RULE = {
  /** As much of a box stands in the scan, or it says nothing of it: the building may be newer. */
  share: 0.6,
  /** Nothing is looked at nearer to its walls than this, m: outlines and eaves differ. */
  edge: 1,
  /** Less than this, m, is not worth a change. */
  least: 1,
  /** A roof that differs by more than this from its low tenth to its high one, m, is pitched, if its building is small (m²) and no higher than this, m. */
  pitched: 1.5, small: 340, highest: 13,
};
/** The height that OpenFreeMap gives a building which the open map has neither height nor storeys of, m. */
export const UNKNOWN = 5;

/** Of a city with a laser scan. */
export async function standingOn(tile: TileKey): Promise<Standing | undefined> {
  const city = cityOf(tile);
  if (!city || !CITY_SCANS[city]) return undefined;
  const frame = frameOf(tile), seen = await seenOf(tile, city, frame);
  if (!seen) return undefined;
  const all = standsIn(seen), ground = groundAt(frame.origin), west = Math.round(-frame.x0) - OVER, south = Math.round(-frame.z0) - OVER;
  const width = 2 * west, height = 2 * south, top = new Float32Array(width * height);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) { const o = (j + OVER) * frame.width + i + OVER; top[j * width + i] = seen.marks[o] & MARK.deck ? NaN : all[o]; }
  return { width, height, top, ground: (x, z) => ground(x - west, z - south) };
}

/** The heights that stand in a box, sorted, and the share of it that they are. */
function inBox({ width: W, height: H, top }: Standing, { x, z, width, length, heading }: Box): { tops: number[]; share: number } {
  const sin = Math.sin(heading), cos = Math.cos(heading), far = Math.hypot(width, length) / 2, tops: number[] = [];
  const across = Math.max(width / 2 - RULE.edge, 0.7), along = Math.max(length / 2 - RULE.edge, 0.7);
  let all = 0;
  for (let j = Math.max(0, Math.floor(z - far)); j < Math.min(H, z + far); j++) for (let i = Math.max(0, Math.floor(x - far)); i < Math.min(W, x + far); i++) {
    const dx = i + 0.5 - x, dz = j + 0.5 - z;
    if (Math.abs(dx * cos - dz * sin) > across || Math.abs(dx * sin + dz * cos) > along) continue;
    all++;
    const y = top[j * W + i];
    if (y === y) tops.push(y);
  }
  return { tops: tops.sort((a, b) => a - b), share: all ? tops.length / all : 0 };
}
const at = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
/** The height of a part as it is seen from above: of a pitched roof its middle. */
const middle = (p: Part) => p.eave + rise(p) / 2;

/** Makes the parts of a building that the map has no height of as high as the scan has them, if that is higher. */
export async function raise(building: Footprint, scan: Standing): Promise<void> {
  for (const part of building.parts) {
    const { tops, share } = inBox(scan, part);
    if (share < RULE.share || !tops.length) continue;
    const high = at(tops, 0.5) - await scan.ground(part.x, part.z);
    if (high < middle(part) + RULE.least) continue;
    if (part.width * part.length >= RULE.small || high > RULE.highest || at(tops, 0.9) - at(tops, 0.1) < RULE.pitched) delete part.roof;
    part.eave = Math.max(part.eave, high - rise(part) / 2);
  }
}

/** What is left bare is filled with boxes: cells of this side, m; no box narrower, m, smaller, m², or lower, m; so many of a building. */
const REST = { cell: 2, width: 8, area: 150, low: 3, most: 8 };

/**
 * What the city's own model leaves bare of the map's buildings that it has a part of, where the scan has it standing: the game shows none of such a building
 * (core standsAt). As boxes along the building's, the largest first, each as high as the scan has it. cover: the city tile's.
 */
export async function restsOfMap(parts: readonly Part[], cover: Uint8Array, scan: Standing, east: number, north: number): Promise<Part[]> {
  const hidden = (p: Part) => standsAt(cover, p.x / east, p.z / north, p.width, p.length, p.heading, east, north), out: Part[] = [], taken = cover.slice();
  for (const part of parts) if (!hidden(part)) take(taken, part, east, north);
  for (const part of parts) {
    if (part.width * part.length < REST.area || !hidden(part)) continue;
    const W = Math.round(part.width / REST.cell), L = Math.round(part.length / REST.cell), dx = part.width / W, dz = part.length / L, sin = Math.sin(part.heading), cos = Math.cos(part.heading);
    /** The place of a cell of the building, in cells from its corner. */
    const at = (i: number, j: number): [number, number] => { const p = i * dx - part.width / 2, q = j * dz - part.length / 2; return [part.x + p * cos + q * sin, part.z + q * cos - p * sin]; };
    const stands = Array.from({ length: W * L }, (_, o) => {
      const [x, z] = at(o % W + 0.5, Math.floor(o / W) + 0.5);
      return x >= 0 && z >= 0 && x < scan.width && z < scan.height && !covered(taken, x / east, z / north) && scan.top[Math.floor(z) * scan.width + Math.floor(x)] > -Infinity;
    });
    // A shaft or a gap in the scan of a cell or two parts no roof.
    const open = stands.map((is, o) => {
      let on = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const x = o % W + i, z = Math.floor(o / W) + j; if (x >= 0 && z >= 0 && x < W && z < L && stands[z * W + x]) on++; }
      return is ? on >= 3 : on >= 6;
    });
    for (let n = 0; n < REST.most; n++) {
      const { i, j, w, l } = largest(open, W), [x, z] = at(i + w / 2, j + l / 2), box = { x, z, width: w * dx, length: l * dz, heading: part.heading };
      if (Math.min(box.width, box.length) < REST.width || box.width * box.length < REST.area) break;
      for (let b = j; b < j + l; b++) open.fill(false, b * W + i, b * W + i + w);
      const { tops } = inBox(scan, box), eave = median(tops) - await scan.ground(x, z);
      if (!(eave > REST.low)) continue;
      out.push({ ...box, eave });
      take(taken, box, east, north);
    }
  }
  return out;
}
const median = (tops: number[]) => tops.length ? at(tops, 0.5) : NaN;

/** Marks where a box stands. */
function take(cover: Uint8Array, { x, z, width, length, heading }: Box, east: number, north: number): void {
  const sin = Math.sin(heading), cos = Math.cos(heading), W = Math.ceil(width), L = Math.ceil(length);
  for (let j = 0; j < L; j++) for (let i = 0; i < W; i++) { const p = ((i + 0.5) / W - 0.5) * width, q = ((j + 0.5) / L - 0.5) * length; setCover(cover, (x + p * cos + q * sin) / east, (z + q * cos - p * sin) / north); }
}

/** The largest rectangle of cells that are all open, in a grid of rows of W: its first cell and its size. */
export function largest(open: readonly boolean[], W: number): { i: number; j: number; w: number; l: number } {
  const high = new Array<number>(W).fill(0);
  let best = { i: 0, j: 0, w: 0, l: 0 };
  for (let j = 0; j * W < open.length; j++) for (let i = 0; i < W; i++) {
    high[i] = open[j * W + i] ? high[i] + 1 : 0;
    // Those that end in this cell.
    for (let k = i, l = high[i]; k >= 0 && (l = Math.min(l, high[k])) > 0; k--) if ((i - k + 1) * l > best.w * best.l) best = { i: k, j: j - l + 1, w: i - k + 1, l };
  }
  return best;
}
