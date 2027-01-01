// One photo from two flights. Where a state's flight ends, its neighbour's of another year goes on, under other light and another
// haze: an edge across the land, bluer on one side. So the second takes the colours of the first, by a gain and an offset for
// red, green and blue, measured where both show the same ground (pnpm places match-photos). Water differs in its own way (glare, depth) and has its own.
// The numbers go for the whole flight, so no edge shows between tiles.
import { tileBounds, type TileKey } from './simCore.ts';

/** For red, green and blue: how much of it, and then how much more. */
export interface Tint { gain: readonly [number, number, number]; offset: readonly [number, number, number] }
export interface FlightColours { land: Tint; water: Tint }
interface Followed extends FlightColours {
  /** The source that goes on where this one ends. */
  then: string;
  /** Where photos are made of the two, for the tiles of before to be made again. */
  box: { south: number; north: number; west: number; east: number };
}

/** By the first flight's source. */
export const FOLLOWED: Readonly<Record<string, Followed>> = {
  // The Hoover Dam.
  'us-naip-az-2023': {
    then: 'us-naip-nv-2022', box: { south: 35.93, north: 36.1, west: -114.85, east: -114.63 },
    land: { gain: [1.118, 1.087, 1.292], offset: [-4.3, -13.9, -65.1] }, water: { gain: [1, 1, 1], offset: [-8, 6.1, -19.2] },
  },
};

/** Raise it when the rules or the numbers here change: the photo tiles of two flights are made again, and no others. */
const VERSION = 1;
/** What a tile's photo says when it may be of two flights. */
export const FLIGHTS_NOTE = ` flights ${VERSION}`;
/** Whether a photo tile is where two flights are made one. */
export async function hasFlights(tile: TileKey): Promise<boolean> {
  const a = tileBounds(tile);
  return Object.values(FOLLOWED).some(({ box: b }) => a.west <= b.east && a.east >= b.west && a.south <= b.north && a.north >= b.south);
}

/** Water, by its colour: this much less red than blue, as a share of the blue, from and wholly. Shadows are bluer than the sunlit ground, but never so much. */
const WET = [0.35, 0.6] as const;
/** How much of a colour is water, 0..1. */
export const wetness = (r: number, _g: number, b: number) => { const t = Math.min(1, Math.max(0, ((b - r) / Math.max(b, 1) - WET[0]) / (WET[1] - WET[0]))); return t * t * (3 - 2 * t); };

/** Gives an RGB photo the other flight's colours, in place. What is black, no photo, stays. */
export function recolour(rgb: Buffer, { land, water }: FlightColours) {
  for (let i = 0; i < rgb.length; i += 3) {
    const wet = wetness(rgb[i], rgb[i + 1], rgb[i + 2]);
    if (rgb[i] + rgb[i + 1] + rgb[i + 2] < 24) continue;
    for (let k = 0; k < 3; k++) {
      const v = rgb[i + k], dry = v * land.gain[k] + land.offset[k];
      rgb[i + k] = Math.min(255, Math.max(0, Math.round(dry + (v * water.gain[k] + water.offset[k] - dry) * wet)));
    }
  }
}

/** The mean colours of the same squares of ground in both photos. */
export interface Pair { first: readonly number[]; second: readonly number[] }
/** Photos that agree less than this on what is lighter and darker, as of water, are only made as light on average. */
const AGREE = 0.8;
/** What makes the second photo's colours those of the first: as light on average, and as far from light to dark. agree: how well they do, 1 wholly. */
export function tintOf(pairs: readonly Pair[]): Tint & { agree: number[] } {
  const gain = [1, 1, 1] as [number, number, number], offset = [0, 0, 0] as [number, number, number], agree = [0, 0, 0], n = Math.max(1, pairs.length);
  for (let k = 0; k < 3; k++) {
    let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
    for (const { first, second } of pairs) { a += first[k]; b += second[k]; }
    a /= n; b /= n;
    for (const { first, second } of pairs) { aa += (first[k] - a) ** 2; bb += (second[k] - b) ** 2; ab += (first[k] - a) * (second[k] - b); }
    agree[k] = aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
    gain[k] = agree[k] < AGREE ? 1 : Math.sqrt(aa / bb);
    offset[k] = a - b * gain[k];
  }
  return { gain, offset, agree };
}
