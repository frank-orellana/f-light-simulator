// All that a laser scan says of a square piece of ground, on a coarse grid, to hold our tiles against (scanCompare.ts). Reading the
// points is what takes long, so the grid is kept, and the points are not.
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { keepFile, keptFile } from '../keepFile.ts';
import { BUILD_CACHE } from '../paths.ts';
import { overlaps } from './cityScans.ts';
import { BRIDGE_DECK, BUILDING, eachPoint, GROUND, NOISE, projectOf, WATER } from './lidar.ts';
import type { Ours } from './ourGround.ts';
import { geoToLocal, localToGeo, type GeoPoint } from './simCore.ts';

/** Cells east and north from a corner x0, z0, in metres from a place; cell: their side, m. */
export interface Frame { origin: GeoPoint; x0: number; z0: number; width: number; height: number; cell: number }
export interface Seen extends Frame {
  /** In each cell the highest of all, and of what stands there the highest that light did not pass; m from the sea, NaN: none. */
  high: Float32Array; top: Float32Array;
  /** The heights of ground and water added up, and how many they are. */
  sum: Float32Array; hits: Uint16Array;
  /** How many points are not ground, and how many of them let light through to something below. */
  above: Uint8Array; through: Uint8Array;
  /** What the scan itself marks: MARK. */
  marks: Uint8Array;
  /** The highest of what it marks as a deck, NaN: none; a roof or another road can be over it. Only where asked for. */
  deck?: Float32Array;
}
export const MARK = { building: 1, deck: 2, water: 4 };

/**
 * Where a scan saw the land of its frame and what we have over water, in blocks of 20 m: outlines of scans go round gaps too, and one
 * can end in the middle of a river. `all`: it has no gaps; `at`: whether it saw what is round a cell.
 */
export function sawOf({ width: W, height: H, high, hits }: Seen, { wet, roof, deck }: Pick<Ours, 'wet' | 'roof' | 'deck'>): { all: boolean; at: (i: number, j: number) => boolean } {
  const BLOCK = 20, BUILT = 20, across = Math.floor(W / BLOCK), up = Math.floor(H / BLOCK), blind = new Uint8Array(across * up);
  let all = 0, seen = 0, lost = 0;
  for (let v = 0; v < up; v++) for (let u = 0; u < across; u++) {
    let dry = 0, points = 0, built = 0, met = 0;
    for (let j = v * BLOCK; j < (v + 1) * BLOCK; j++) for (let o = j * W + u * BLOCK, end = o + BLOCK; o < end; o++) {
      const has = hits[o] > 0 || high[o] === high[o];
      if (has) points++;
      if (!wet[o]) dry++; else if (roof[o] === roof[o] || deck[o] === deck[o]) { built++; if (has) met++; }
    }
    // Water itself often gives no points.
    if (built >= BUILT && met < built / 4) { lost++; blind[v * across + u] = 1; }
    if (dry < BLOCK * BLOCK / 2) continue;
    all++;
    if (points) seen++; else blind[v * across + u] = 1;
  }
  const near = (i: number, most: number) => Math.min(most - 1, Math.max(0, i));
  return {
    all: all > 0 && seen > 0.98 * all && !lost,
    at: (i, j) => {
      const u = Math.floor(i / BLOCK), v = Math.floor(j / BLOCK);
      for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) if (blind[near(v + q, up) * across + near(u + p, across)]) return false;
      return true;
    },
  };
}

/** Raised when what is kept changes. */
const VERSION = 2, NONE = -32768;
/** How near to each other the points are that are read, for cells of 1 m: in metres of web Mercator, as the scans count, so 1 m on the ground here. */
const SPACING = 1.3;

export async function readSeen(scans: readonly string[], frame: Frame, { spacing = SPACING * frame.cell, keep = true, decks = false, points: each }: { spacing?: number; keep?: boolean; /** With `deck`. */ decks?: boolean; /** Gets every point that is no noise, in metres from the origin. */ points?: (x: number, y: number, z: number) => void } = {}): Promise<Seen> {
  const { origin, x0, z0, width: W, height: H, cell } = frame, n = W * H;
  const file = join(BUILD_CACHE, 'scan-seen', scans.map(projectOf).join('+'), `${origin.lat.toFixed(6)}_${origin.lon.toFixed(6)}_${W}x${H}_${cell}-v${VERSION}.gz`);
  // By itself, as few ask for it.
  const deckFile = file.replace(/\.gz$/, '-decks.gz'), keptDecks = decks && keep && !each ? keptFile(deckFile) : undefined, deck = new Float32Array(n).fill(NaN);
  const metres = (to: Float32Array, from: Int16Array) => from.forEach((v, o) => { to[o] = v === NONE ? NaN : v / 10; });
  const seen: Seen = { ...frame, high: new Float32Array(n).fill(NaN), top: new Float32Array(n).fill(NaN), sum: new Float32Array(n), hits: new Uint16Array(n), above: new Uint8Array(n), through: new Uint8Array(n), marks: new Uint8Array(n), ...decks && { deck } };
  const { high, top, sum, hits, above, through, marks } = seen, kept = keep && !each && (!decks || keptDecks) ? keptFile(file) : undefined;
  if (kept) {
    const all = gunzipSync(kept), short = (k: number) => new Int16Array(all.buffer, all.byteOffset + 2 * k * n, n), byte = (k: number) => all.subarray(6 * n + k * n, 6 * n + (k + 1) * n);
    metres(high, short(0)); metres(top, short(1));
    const ground = short(2);
    byte(0).forEach((v, o) => { hits[o] = v; if (v) sum[o] = v * ground[o] / 10; });
    if (keptDecks) { const all = gunzipSync(keptDecks); metres(deck, new Int16Array(all.buffer, all.byteOffset, n)); }
    above.set(byte(1)); through.set(byte(2)); marks.set(byte(3));
    return seen;
  }
  const [south, west] = localToGeo(origin, x0, z0), [north, east] = localToGeo(origin, x0 + W * cell, z0 + H * cell);
  const twice = scans.some(overlaps);
  await eachPoint(scans, [{ south, west, north, east }], { spacing, keep: !keep }, ({ x: mapX, y: mapY, height: y, kind: marked, last }, at) => {
    const kind = twice && marked === BRIDGE_DECK ? 1 : twice && marked === BRIDGE_DECK + 1 ? GROUND : marked;
    if (NOISE.includes(kind)) return;
    const [x, z] = geoToLocal(origin, ...at(mapX, mapY)), i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    if (i < 0 || j < 0 || i >= W || j >= H) return;
    const o = j * W + i;
    each?.(x, y, z);
    if (!(high[o] >= y)) high[o] = y;
    if (kind === BUILDING) marks[o] |= MARK.building; else if (kind === BRIDGE_DECK) { marks[o] |= MARK.deck; if (!(deck[o] >= y)) deck[o] = y; } else if (kind === WATER) marks[o] |= MARK.water;
    if (kind === GROUND || kind === WATER) { if (hits[o] < 255) { sum[o] += y; hits[o]++; } return; }
    if (above[o] < 255) { above[o]++; if (!last) through[o]++; }
    if (last && !(top[o] >= y)) top[o] = y;
  });
  if (keep && !each) {
    const tenths = (from: Float32Array) => Int16Array.from(from, (v) => (v === v ? Math.max(-32767, Math.min(32767, Math.round(10 * v))) : NONE));
    keepFile(deckFile, gzipSync(Buffer.from(tenths(deck).buffer)));
    keepFile(file, gzipSync(Buffer.concat([tenths(high), tenths(top), tenths(sum.map((v, o) => (hits[o] ? v / hits[o] : NaN))), Uint8Array.from(hits), above, through, marks].map((a) => Buffer.from(a.buffer))), { level: 4 }));
  }
  return seen;
}
