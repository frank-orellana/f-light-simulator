// How high the open map's buildings are that it knows no height of, by the city's laser scan: for openFreeMapBuildings.ts. The scan may be
// older than a building, so it only ever makes one higher: none is made lower, and none goes.
import { frameOf, groundAt, OVER, seenOf } from './cityDecks.ts';
import { CITY_SCANS } from './cityScans.ts';
import { rise, type Box, type Footprint, type Part } from './footprints.ts';
import { standsIn } from './scanCompare.ts';
import { MARK } from './scanSeen.ts';
import { cityOf, type TileKey } from './simCore.ts';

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
