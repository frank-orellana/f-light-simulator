// The world's lakes, rivers and seas beyond a map's own water grid: tiles on the shared Web Mercator
// z12 grid (tiles/water/12/x/y.bin), each a square of WATER_SIDE x WATER_SIDE cells (6 to 7 m at our
// latitudes), wet or dry. Geodata bakes them from OpenStreetMap, apart from the rest as its licence asks.
//
// Format FLWW v1 (little-endian): 'FLWW', uint16 version, uint16 cells a side, then a row at a time
// from the south, all varints: 0 when it is as the row before (the first: dry), else 1 + its stretches
// of water, and for each how many cells after the last one's end it starts and how many it is long.

import { localToGeo, type GeoPoint } from './map.ts';
import { tileOf, type TileKey } from './worldTiles.ts';

export const WORLD_WATER_ZOOM = 12;
export const WATER_SIDE = 1024;
export const WORLD_WATER_VERSION = 1;
const MAGIC = [0x46, 0x4c, 0x57, 0x57], HEADER = 8;

/** The tiles of a square round x, z in the frame of the map at origin; reach: half its side, m. */
export function waterTilesAround(origin: GeoPoint, x: number, z: number, reach: number): TileKey[] {
  const corner = (dx: number, dz: number) => tileOf(...localToGeo(origin, x + dx, z + dz), WORLD_WATER_ZOOM);
  const a = corner(-reach, reach), b = corner(reach, -reach), n = 2 ** WORLD_WATER_ZOOM, tiles: TileKey[] = [];
  for (let y = a.y; y <= b.y; y++) for (let tx = a.x; tx <= b.x; tx++) tiles.push({ z: WORLD_WATER_ZOOM, x: (tx + n) % n, y });
  return tiles;
}

/** Where a tile is wet: row j's stretches are runs[rows[j]] to runs[rows[j + 1]], as from, to, from, to... */
export interface WaterTile { rows: Uint32Array; runs: Uint16Array }

export function encodeWorldWater(wet: Uint8Array): Uint8Array {
  if (wet.length !== WATER_SIDE ** 2) throw new Error(`water tile: ${wet.length} cells`);
  const out: number[] = [...MAGIC, WORLD_WATER_VERSION, 0, WATER_SIDE & 255, WATER_SIDE >> 8];
  const put = (v: number) => { for (; v > 127; v >>>= 7) out.push(v & 127 | 128); out.push(v); };
  let before = '';
  for (let j = 0; j < WATER_SIDE; j++) {
    const row: number[] = [];
    let end = 0;
    for (let i = 0; i < WATER_SIDE; i++) {
      if (!wet[j * WATER_SIDE + i]) continue;
      const from = i;
      while (i < WATER_SIDE && wet[j * WATER_SIDE + i]) i++;
      row.push(from - end, i - from);
      end = i;
    }
    const now = row.join();
    if (now === before) put(0);
    else { put(1 + row.length / 2); row.forEach(put); }
    before = now;
  }
  return Uint8Array.from(out);
}

/** Whether these bytes are a water tile of today's version. */
export const isWorldWater = (bytes: Uint8Array) =>
  bytes.length > HEADER && MAGIC.every((b, i) => bytes[i] === b) && bytes[4] === WORLD_WATER_VERSION && bytes[5] === 0;

/** Reads a water tile; throws on another format, or one cut off. */
export function decodeWorldWater(buffer: ArrayBuffer): WaterTile {
  const bytes = new Uint8Array(buffer), rows = new Uint32Array(WATER_SIDE + 1), runs: number[] = [];
  if (!isWorldWater(bytes) || (bytes[6] | bytes[7] << 8) !== WATER_SIDE) throw new Error('water tile: not one of today');
  let at = HEADER, before = 0;
  const take = () => {
    let v = 0;
    for (let shift = 0; ; shift += 7) {
      if (at >= bytes.length || shift > 14) throw new Error('water tile: cut off');
      const b = bytes[at++];
      v |= (b & 127) << shift;
      if (b < 128) return v;
    }
  };
  for (let j = 0; j < WATER_SIDE; j++) {
    const start = runs.length, n = take();
    if (n === 0) runs.push(...runs.slice(before, start));
    for (let k = 1, end = 0; k < n; k++) {
      const from = end + take();
      end = from + take();
      if (end > WATER_SIDE || end === from) throw new Error('water tile: a run past its side, or of nothing');
      runs.push(from, end);
    }
    before = start;
    rows[j + 1] = runs.length;
  }
  return { rows, runs: Uint16Array.from(runs) };
}

/** How much of a tile is water, 0 to 1. */
export function wetShare({ runs }: WaterTile): number {
  let wet = 0;
  for (let k = 0; k < runs.length; k += 2) wet += runs[k + 1] - runs[k];
  return wet / WATER_SIDE ** 2;
}

/** Whether a cell of a tile (column from the west, row from the south) is water. */
export function wetCell({ rows, runs }: WaterTile, i: number, j: number): boolean {
  for (let k = rows[j]; k < rows[j + 1] && runs[k] <= i; k += 2) if (i < runs[k + 1]) return true;
  return false;
}

