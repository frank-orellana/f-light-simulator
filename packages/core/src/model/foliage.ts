// The leaf cards of a foliage part, from its bunches. The file has the bunches alone, so every level
// of detail comes from the same list, and a tree looks the same in each but for how full it is.
import { normalize, type Vec3 } from '../math.ts';
import type { Detail } from '../levels.ts';
import type { FoliagePart, PictureCrop } from './model.ts';

/** A card's corner: its place, the way it faces for the light, and its place in the picture, 0 to 1 from its top left. */
export interface LeafCorner { p: Vec3; n: Vec3; uv: [number, number] }
/** Left to right along the bottom, then back along the top. */
export type LeafQuad = [LeafCorner, LeafCorner, LeafCorner, LeafCorner];

/**
 * The cards of a bunch in each level; one bunch in how many has them; how much larger each is where there are fewer, so
 * that the crown covers as much of the view as in high (tried on the oak); whether they are folded.
 */
const LEVELS: Record<Detail, { cards: 2 | 3; every: number; larger: number; folded?: true }> = {
  low: { cards: 2, every: 2, larger: 1.28 }, medium: { cards: 2, every: 1, larger: 1.05 },
  high: { cards: 3, every: 1, larger: 1 }, ultra: { cards: 3, every: 1, larger: 1, folded: true },
};
/** How far each half of a folded card bends back, rad. */
const FOLD = (25 * Math.PI) / 180;
/** How much the light takes the leaves to face up, beside out of the crown. */
const UP = 0.25;
const WHOLE: PictureCrop = [0, 0, 1, 1];

/** Three directions square to each other, turned some way that is the bunch's own: even over many, and the same each time. */
function axesOf(i: number): [Vec3, Vec3, Vec3] {
  const share = (step: number) => ((i + 1) * step) % 1; // spread evenly in three at once (the R3 sequence)
  const u = share(0.8191725134), v = share(0.6710436067) * 2 * Math.PI, w = share(0.5497004779) * 2 * Math.PI;
  const [x, y, z, q] = [Math.sqrt(1 - u) * Math.sin(v), Math.sqrt(1 - u) * Math.cos(v), Math.sqrt(u) * Math.sin(w), Math.sqrt(u) * Math.cos(w)];
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * q), 2 * (x * z - y * q)],
    [2 * (x * y - z * q), 1 - 2 * (x * x + z * z), 2 * (y * z + x * q)],
    [2 * (x * z + y * q), 2 * (y * z - x * q), 1 - 2 * (x * x + y * y)],
  ];
}

export function leafQuads({ clumps, crops = [WHOLE] }: Pick<FoliagePart, 'clumps' | 'crops'>, detail: Detail): LeafQuad[] {
  const { cards, every, larger, folded } = LEVELS[detail];
  const ends = (k: number) => [Math.min(...clumps.map((c) => c[k] - c[3])), Math.max(...clumps.map((c) => c[k] + c[3]))];
  const box = [0, 1, 2].map(ends);
  /** Out of the crown and a little up, so it is lit as one round mass and not card by card. */
  const outwards = (p: Vec3) => normalize(p.map((v, k) => (v - (box[k][0] + box[k][1]) / 2) / (box[k][1] - box[k][0]) + (k === 1 ? UP : 0)) as Vec3);
  return clumps.flatMap(([x, y, z, r], i) => {
    if (i % every) return [];
    const [left, top, right, bottom] = crops[i % crops.length], long = Math.max(right - left, bottom - top);
    const wide = (r * larger * (right - left)) / long, high = (r * larger * (bottom - top)) / long, axes = axesOf(i);
    return Array.from({ length: cards }, (_, k) => [axes[k], axes[(k + 1) % 3], axes[(k + 2) % 3]]).flatMap(([out, across, up]) => {
      /** s: -1 its left edge, 1 its right; t: -1 its bottom, 1 its top. */
      const corner = (s: number, t: number): LeafCorner => {
        const a = s * wide * (folded ? Math.cos(FOLD) : 1), b = t * high, back = folded ? -Math.abs(s) * wide * Math.sin(FOLD) : 0;
        const p: Vec3 = [x + across[0] * a + up[0] * b + out[0] * back, y + across[1] * a + up[1] * b + out[1] * back, z + across[2] * a + up[2] * b + out[2] * back];
        return { p, n: outwards(p), uv: [left + ((s + 1) / 2) * (right - left), top + ((1 - t) / 2) * (bottom - top)] };
      };
      const quad = (s0: number, s1: number): LeafQuad => [corner(s0, -1), corner(s1, -1), corner(s1, 1), corner(s0, 1)];
      return folded ? [quad(-1, 0), quad(0, 1)] : [quad(-1, 1)];
    });
  });
}
