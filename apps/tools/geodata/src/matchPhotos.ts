// The numbers that give one flight's photo the colours of another's (place/photoFlights.ts), measured where both show the same ground.
//   pnpm places match-photos us-naip-az-2023 us-naip-nv-2022 --box 35.93,36.1,-114.85,-114.63
// --box: south,north,west,east, where to look. Write what it prints in FOLLOWED there, and raise its VERSION.
import { parseArgs } from 'node:util';
import { DEFAULT_SOURCES } from './defaultSources.ts';
import { ensureSourcesSeeded, openIndex } from './db.ts';
import { tintOf, wetness, type Pair } from './place/photoFlights.ts';
import { tileOf } from './place/simCore.ts';
import { TILE } from './place/tiles.ts';
import { imageryPixels, resolveSourcesById } from './place/worldImagery.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

/** Some 15 m a pixel: a few dozen tiles for a place. And the squares compared, pixels: the flights lie some metres apart. */
const ZOOM = 13, SQUARE = 8;
/** Where a photo is darker than this, red, green and blue together, it has none. */
const NONE = 24;

const { values: { box = '' }, positionals: [first, second] } = parseArgs({ allowPositionals: true, options: { box: { type: 'string' } } });
const [south, north, west, east] = box.split(',').map(Number);
if (!second || !Number.isFinite(east)) throw new Error('usage: pnpm places match-photos FIRST SECOND --box south,north,west,east');
const db = openIndex();
ensureSourcesSeeded(db, DEFAULT_SOURCES);
// Each by itself: the first brings its follower along.
const [a, b] = [first, second].map((id) => resolveSourcesById(db, [id])[0]);
if (!a || !b) throw new Error(`No tile source for ${a ? second : first}`);

/** The mean colour of a square; none where a part of it has no photo. */
function meanOf(rgb: Buffer, x: number, y: number): number[] | undefined {
  const sum = [0, 0, 0];
  for (let j = y; j < y + SQUARE; j++) for (let i = x; i < x + SQUARE; i++) {
    const at = (j * TILE + i) * 3;
    if (rgb[at] + rgb[at + 1] + rgb[at + 2] < NONE) return undefined;
    for (let k = 0; k < 3; k++) sum[k] += rgb[at + k] / SQUARE ** 2;
  }
  return sum;
}

const land: Pair[] = [], water: Pair[] = [], low = tileOf(north, west, ZOOM), high = tileOf(south, east, ZOOM);
for (let y = low.y; y <= high.y; y++) for (let x = low.x; x <= high.x; x++) {
  const one = await imageryPixels(a, ZOOM, x, y), other = one && await imageryPixels({ ...b, colours: undefined }, ZOOM, x, y);
  if (!one || !other) continue;
  for (let v = 0; v < TILE; v += SQUARE) for (let u = 0; u < TILE; u += SQUARE) {
    const first = meanOf(one, u, v), second = meanOf(other, u, v);
    if (!first || !second) continue;
    const wet = [first, second].map(([r, g, b]) => wetness(r, g, b));
    if (wet.every((w) => w === 0)) land.push({ first, second }); else if (wet.every((w) => w === 1)) water.push({ first, second });
  }
}
for (const [name, pairs] of Object.entries({ land, water })) {
  const { gain, offset, agree } = tintOf(pairs), text = (v: readonly number[], digits: number) => `[${v.map((n) => +n.toFixed(digits)).join(', ')}]`;
  console.log(`${name}: { gain: ${text(gain, 3)}, offset: ${text(offset, 1)} },  // ${pairs.length} squares, agreeing ${text(agree, 2)}`);
}
