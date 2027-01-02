// A made-up world for the benchmark's long flight (benchCross.ts): hills, photos, woods, houses and streets for any tile
// on Earth, the same each time, in the files the places server has (docs/GEODATA.md). Nothing of it is kept in git or
// fetched. No water, piers or airports of other towns: those are answered with a 404, as where there are none.
import sharp from 'sharp';
import { encodeStreetTile } from '@f-light/core/worldStreets';
import type { Street } from '@f-light/core/streetFile';
import { encodeTerrain } from '@f-light/core/terrain';
import { encodeWorldBuildings } from '@f-light/core/worldBuildings';
import { TILE_K, type TileKey } from '@f-light/core/worldTiles';
import { encodeWorldTrees } from '@f-light/core/worldTrees';

/** As in a leafy suburb near Boston; a tile of zoom 14 is some 1.8 km wide there. */
const TREES = 4000, HOUSES = 900, STREETS = 9;
/** Half a tile of zoom 14 at the latitude of Boston, m, a little less: what is outside is another tile's. */
const HALF = 890;

/** Numbers from 0 to 1 that look random, the same for the same tile. */
function numbers({ z, x, y }: TileKey) {
  let seed = (x * 73_856_093) ^ (y * 19_349_663) ^ (z * 83_492_791);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32;
  };
}
/** The ground's height, m, at a place on Mercator's map, its sides 0 to 1: so that tiles meet, whatever their zoom. */
export function heightOf(u: number, v: number) {
  const wave = (length: number, turn: number) => Math.sin((u * Math.cos(turn) + v * Math.sin(turn)) * 2 * Math.PI * 30_000_000 / length);
  return 40 + 18 * wave(5200, 0.4) + 12 * wave(2900, 2.1) + 5 * wave(830, 1.2) + 1.5 * wave(210, 2.8);
}
const SIDE = 2 ** TILE_K + 1;
function terrain({ z, x, y }: TileKey) {
  const heights = new Float32Array(SIDE ** 2), n = 2 ** z;
  for (let row = 0; row < SIDE; row++) for (let i = 0; i < SIDE; i++) heights[row * SIDE + i] = heightOf((x + i / (SIDE - 1)) / n, (y + 1 - row / (SIDE - 1)) / n);
  return encodeTerrain(1, 1000, [{ size: SIDE, heights }]);
}
function trees(tile: TileKey) {
  const next = numbers(tile);
  return encodeWorldTrees(Array.from({ length: TREES }, () => ({ u: next(), v: next(), height: 6 + 16 * next(), kind: next() < 0.3 ? 1 : 0 })));
}
function buildings(tile: TileKey) {
  const next = numbers(tile);
  return encodeWorldBuildings(Array.from({ length: HOUSES }, () => {
    const big = next() < 0.04, eave = big ? 6 + 12 * next() : 3 + 3 * next();
    return { u: next(), v: next(), width: big ? 30 : 9 + 3 * next(), length: big ? 50 : 11 + 5 * next(), heading: Math.PI * next(), eave, ridge: big ? 0 : eave + 3, kind: big ? 'building' as const : 'house' as const };
  }));
}
function streets(tile: TileKey) {
  const next = numbers(tile), out: Street[] = [];
  for (let i = 0; i < STREETS; i++) {
    const at = HALF * (2 * (i + 0.5) / STREETS - 1), bend = 30 * next(), main = i === 4;
    const line = Array.from({ length: 25 }, (_, n): [number, number] => [HALF * (n / 12 - 1), at + bend * Math.sin(n / 3)]);
    const how = { kind: main ? 'secondary' as const : 'minor' as const, width_m: main ? 10 : 7 };
    out.push({ ...how, points: line }, { ...how, points: line.map(([x, z]) => [z, x]) });
  }
  return encodeStreetTile(out);
}
const PX = 256, GRAIN = 64;
/** Fields and woods in patches, as detailed as a photo is: one of a single colour would be read in no time. */
function photo(tile: TileKey) {
  const next = numbers(tile), pixels = new Uint8Array(3 * PX ** 2), patch = Array.from({ length: GRAIN }, () => 0.6 + 0.6 * next());
  for (let i = 0; i < PX ** 2; i++) {
    const light = patch[(i >> 13) * 8 % GRAIN + ((i % PX) >> 5)] * (0.8 + 0.4 * next());
    pixels[3 * i] = 78 * light; pixels[3 * i + 1] = 96 * light; pixels[3 * i + 2] = 58 * light;
  }
  return sharp(pixels, { raw: { width: PX, height: PX, channels: 3 } }).jpeg({ quality: 75 }).toBuffer();
}

const LAYERS: Record<string, (tile: TileKey) => Uint8Array | Promise<Uint8Array>> = { terrain, trees, buildings, streets, imagery: photo };
/** A tile's file by its name (terrain/13/2466/3037.bin); undefined: this world has none. */
export async function madeTile(file: string): Promise<{ type: string; body: Uint8Array } | undefined> {
  const [, layer, z, x, y, ext] = /^(\w+)\/(\d+)\/(\d+)\/(\d+)\.(bin|jpg)$/.exec(file) ?? [], make = LAYERS[layer];
  if (!make || (ext === 'jpg') !== (layer === 'imagery')) return undefined;
  return { type: ext === 'jpg' ? 'image/jpeg' : 'application/octet-stream', body: await make({ z: Number(z), x: Number(x), y: Number(y) }) };
}
