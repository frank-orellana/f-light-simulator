// How much of a forest is conifers, anywhere: Copernicus' global forest type map of 2019 (100 m a
// cell, CC BY 4.0, https://zenodo.org/records/3939050). ESA WorldCover (esaWorldCover.ts) knows
// where the trees are, to 10 m, but not which: this one says which.
//
// One GeoTIFF of 1 GB for the whole world, of which only the blocks asked for are read (256 x 256
// cells, some 28 km a side, 1-10 KB each) and kept in the build cache.
import { inflateSync } from 'node:zlib';
import { cachedRange } from './esaWorldCover.ts';

const URL = 'https://zenodo.org/api/records/3939050/files/PROBAV_LC100_global_v3.0.1_2019-nrt_Forest-Type-layer_EPSG-4326.tif/content';
export const FOREST_TYPE_SOURCE_ID = 'world-copernicus-forest-type';
/** From the file's own header; a published record does not change. North-west corner 80 N, 180 W. */
const CELL = 0.0009920634920634888, WIDE = 362880, HIGH = 141120, BLOCK = 256, ACROSS = Math.ceil(WIDE / BLOCK);
/** Where the file has each block's place and its length (8 bytes a block), and how many of those are read at a time. */
const PLACES = 1031625198, LENGTHS = 1025363310, AT_ONCE = 512, BLOCKS = ACROSS * Math.ceil(HIGH / BLOCK);

/** The share of conifers by the map's forest types; a type not here (0 unknown, 255 no forest) says nothing. */
const CONIFERS: Record<number, number> = {
  1: 0.95, // evergreen needleleaf
  2: 0.02, // evergreen broadleaf
  3: 0.95, // deciduous needleleaf
  4: 0.08, // deciduous broadleaf
  5: 0.5, // mixed
};
/** The share is the mean over this many cells each way; where none is known, over ever more. */
const ROUND = [2, 5, 12, 30];
const MARGIN = ROUND[ROUND.length - 1];

export type ForestCells = (column: number, row: number) => number;

/** The mean share of conifers round a cell; undefined where the map knows no forest near. */
export function coniferShare(typeAt: ForestCells, column: number, row: number): number | undefined {
  for (const reach of ROUND) {
    let sum = 0, n = 0;
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      const share = CONIFERS[typeAt(column + i, row + j)];
      if (share !== undefined) { sum += share; n++; }
    }
    if (n) return sum / n;
  }
  return undefined;
}

export class ForestTypes {
  private readonly blocks = new Map<number, Uint8Array | null>();
  private readonly shares = new Map<number, number | undefined>();

  private async entry(from: number, block: number): Promise<number> {
    const first = Math.floor(block / AT_ONCE) * AT_ONCE, last = Math.min(BLOCKS, first + AT_ONCE);
    const bytes = await cachedRange(`foresttype/${from === PLACES ? 'places' : 'lengths'}_${first}`, URL, from + 8 * first, from + 8 * last - 1);
    if (!bytes) throw new Error('forest type map: not found');
    return Number(bytes.readBigUInt64LE(8 * (block - first)));
  }

  /** Reads what conifersAt needs in a box of degrees. */
  async preloadBBox(south: number, west: number, north: number, east: number): Promise<void> {
    const block = (v: number, most: number) => Math.floor(Math.max(0, Math.min(most - 1, v)) / BLOCK);
    const x0 = block((west + 180) / CELL - MARGIN, WIDE), x1 = block((east + 180) / CELL + MARGIN, WIDE);
    const y0 = block((80 - north) / CELL - MARGIN, HIGH), y1 = block((80 - south) / CELL + MARGIN, HIGH);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const id = y * ACROSS + x;
      if (this.blocks.has(id)) continue;
      const [at, length] = [await this.entry(PLACES, id), await this.entry(LENGTHS, id)];
      const bytes = length ? await cachedRange(`foresttype/${id}.z`, URL, at, at + length - 1) : null;
      this.blocks.set(id, bytes && new Uint8Array(inflateSync(bytes)));
    }
  }

  private readonly typeAt: ForestCells = (column, row) => {
    if (column < 0 || row < 0 || column >= WIDE || row >= HIGH) return 255;
    return this.blocks.get(Math.floor(row / BLOCK) * ACROSS + Math.floor(column / BLOCK))?.[(row % BLOCK) * BLOCK + column % BLOCK] ?? 255;
  };

  /** The share of conifers in the forest there, 0..1; undefined where the map does not know. After preloadBBox. */
  conifersAt(lat: number, lon: number): number | undefined {
    const column = Math.floor((lon + 180) / CELL), row = Math.floor((80 - lat) / CELL), key = row * WIDE + column;
    if (!this.shares.has(key)) this.shares.set(key, coniferShare(this.typeAt, column, row));
    return this.shares.get(key);
  }
}
