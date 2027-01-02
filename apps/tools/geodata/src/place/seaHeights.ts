// A city's own model knows how high above the sea its roofs are. Counted from its lowest corner and stood on the ground at its middle, a
// building on a slope came out too high by what the ground rises from the one to the other: 20 m and more in Washington. So its roofs go
// where the model has them, over our ground, and its walls down to the lowest ground round it. For cities.ts.
import { groundAt } from './cityDecks.ts';
import type { CityPart, CityReader } from './cityTiles.ts';
import { geoToLocal, tileBounds } from './simCore.ts';
import { FOOT, lowest, type Solid } from './solid.ts';

const RULE = {
  /** A foot no higher over our ground than this is brought down to it, m; what is higher hangs in the model or is in the wrong place, and stands as it did. */
  hover: 6,
  /** What would stand out of the ground less than this, m, stands as it did: the model's height is wrong there, or the ground is. */
  least: 2.5,
  /** Corners this near to the lowest one are its foot, m. */
  same: 0.5,
  /** Its walls go down no further than this, m, and so many corners of its foot are asked for their ground. */
  deepest: 30, asked: 60,
};

/** The ground at places east and north of a part's centre, m from the sea: the centre's first. */
export type GroundUnder = (part: CityPart, places: readonly (readonly [number, number])[]) => Promise<readonly number[]>;

/** The part with its heights as the model has them from the sea (CityPart.zero). */
export async function atSeaHeight(part: CityPart, groundUnder: GroundUnder): Promise<CityPart> {
  const { zero, solid } = part;
  if (zero === undefined) return part;
  const low = lowest(solid), foot = [...new Map(solid.points.filter(([, y]) => y <= low + RULE.same).map(([x, , z]) => [`${Math.round(x)},${Math.round(z)}`, [x, z] as const])).values()];
  const step = Math.max(1, Math.ceil(foot.length / RULE.asked)), [ground, ...round] = await groundUnder(part, [[0, 0], ...foot.filter((_, i) => i % step === 0)]);
  const up = zero - ground, top = solid.points.reduce((m, [, y]) => Math.max(m, y), -Infinity) + up, over = low + up;
  if (over > RULE.hover || top < RULE.least || (over > 0 && top < 2 * over)) return part;
  const points = solid.points.map(([x, y, z]): Solid['points'][number] => [x, over > 0 && y <= low + RULE.same ? Math.min(0, y + up) : y + up, z]);
  const deep = round.reduce((m, y) => Math.max(m, ground - y), 0);
  return { ...part, zero: undefined, solid: { ...solid, points }, foot: Math.max(part.foot ?? 0, FOOT + Math.min(RULE.deepest, deep)) };
}

/** A reader whose buildings stand at the heights from the sea that they have. */
export const atSeaHeights = (read: CityReader): CityReader => async function* (tile) {
  const b = tileBounds(tile), origin = { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2, elevation: 0 }, ground = groundAt(origin);
  for await (const part of read(tile)) yield atSeaHeight(part, ({ centre }, places) => {
    const [x, z] = geoToLocal(origin, centre.lat, centre.lon);
    return Promise.all(places.map(([a, c]) => ground(x + a, z + c)));
  });
};
