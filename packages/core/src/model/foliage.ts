// The leaf cards of a foliage part, from its bunches. The file has the bunches alone, so every level
// of detail comes from the same list, and a tree looks the same in each but for how full it is.
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../math.ts';
import type { Detail } from '../levels.ts';
import type { FoliagePart, PictureCrop } from './model.ts';

/** A card's corner: its place, the way it faces for the light, its place in the picture (0 to 1 from its top left), and its linear crown AO tint. */
export interface LeafCorner { p: Vec3; n: Vec3; uv: [number, number]; c: Vec3 }
/** Left to right along the bottom, then back along the top. */
export type LeafQuad = [LeafCorner, LeafCorner, LeafCorner, LeafCorner];

/** How many cards a bunch has in each level, how much larger each is where there are fewer, and whether they are folded. */
const LEVELS: Record<Detail, { cards: 2 | 3; larger: number; folded?: true }> = {
  low: { cards: 2, larger: 0.92 }, medium: { cards: 2, larger: 1.05 }, high: { cards: 3, larger: 1 }, ultra: { cards: 3, larger: 1, folded: true },
};
/** Low has this share of the bunches, and at most so many; the fewer, the larger, so that the crown stays as full. */
const LOW_SHARE = 2 / 3, LOW_BUNCHES = 80;
/** How far each half of a folded card bends back, rad. */
const FOLD = (25 * Math.PI) / 180;
/** How much the light takes the leaves to face up, beside out of the crown. */
const UP = 0.25;
/** How far a card leans at most from square to its bunch's others, rad: two stay 50 degrees apart or more. */
const LEAN = (20 * Math.PI) / 180;
/** How far a card's middle is from the bunch's at most, before they are evened out, as a share of its reach. */
const OFF = 0.2;
/** How far an upright bunch's cards turn in their own plane at most, rad. */
const TURN = Math.PI / 4;
const WHOLE: PictureCrop = [0, 0, 1, 1];

/** A share from 0 to 1 for the nth of a list: even over many, and the same each time. step: another for each use. */
const share = (n: number, step: number) => ((n + 1) * step) % 1;
/** A direction for the nth, any way. */
function direction(n: number, a: number, b: number): Vec3 {
  const y = 2 * share(n, a) - 1, turn = 2 * Math.PI * share(n, b), flat = Math.sqrt(1 - y * y);
  return [flat * Math.cos(turn), y, flat * Math.sin(turn)];
}

/** Three directions square to each other, turned some way that is the bunch's own. */
function axesOf(i: number): [Vec3, Vec3, Vec3] {
  const u = share(i, 0.8191725134), v = share(i, 0.6710436067) * 2 * Math.PI, w = share(i, 0.5497004779) * 2 * Math.PI; // the R3 sequence
  const [x, y, z, q] = [Math.sqrt(1 - u) * Math.sin(v), Math.sqrt(1 - u) * Math.cos(v), Math.sqrt(u) * Math.sin(w), Math.sqrt(u) * Math.cos(w)];
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * q), 2 * (x * z - y * q)],
    [2 * (x * y - z * q), 1 - 2 * (x * x + z * z), 2 * (y * z + x * q)],
    [2 * (x * z + y * q), 2 * (y * z - x * q), 1 - 2 * (x * x + y * y)],
  ];
}

/**
 * The cards of a bunch: which way each faces, and its middle from the bunch's, for a reach of 1. Not quite square to each
 * other nor through one point, or every bunch would show the same star of three crossed cards. count: the first so many of
 * its three, each where it is among all three, so that none moves from one level to the next.
 */
function cardsOf(i: number, count: number, upright?: boolean, drape?: boolean): { out: Vec3; across: Vec3; up: Vec3; off: Vec3 }[] {
  const offs = [0, 1, 2].map((k) => scale(direction(i * 3 + k, 0.7548776662, 0.5698402910), OFF));
  const mean = scale(offs.reduce(add), 1 / 3);
  if (drape) {
    const baseYaw = 2 * Math.PI * share(i, 0.6180339887);
    return offs.slice(0, count).map((off, k) => {
      const n = i * 3 + k;
      // Fixed π/3 step keeps card positions identical from medium to high/ultra.
      const yaw = baseYaw + (k * Math.PI) / 3 + (share(n, 0.7320508076) - 0.5) * 0.28;
      const tilt = (share(n, 0.2360679775) - 0.5) * 0.16;
      const out = normalize([Math.cos(yaw) * Math.cos(tilt), Math.sin(tilt), Math.sin(yaw) * Math.cos(tilt)]);
      const across = normalize(cross([0, 1, 0], out));
      const centered = sub(off, mean);
      return { out, across, up: cross(out, across), off: [centered[0], centered[1] * 0.2, centered[2]] };
    });
  }
  const axes = axesOf(i);
  return offs.slice(0, count).map((off, k) => {
    const n = i * 3 + k, way = direction(n, 0.6180339887, 0.4142135624), side = sub(way, scale(axes[k], dot(way, axes[k])));
    const out = normalize(add(axes[k], scale(normalize(side), Math.tan(LEAN * share(n, 0.7320508076)))));
    // A card that lies flat has no way up.
    const top: Vec3 = upright && Math.abs(out[1]) < 0.9999 ? [0, 1, 0] : axes[(k + 2) % 3], turn = share(n, 0.2360679775);
    const flat = normalize(cross(top, out)), rise = cross(out, flat), roll = upright ? TURN * (2 * turn - 1) : 2 * Math.PI * turn;
    const across = add(scale(flat, Math.cos(roll)), scale(rise, Math.sin(roll)));
    return { out, across, up: cross(out, across), off: sub(off, mean) };
  });
}

/** So many of the bunches, each the farthest from those before it, so that the crown keeps its outline; by their place in the list. */
function sparse(clumps: FoliagePart['clumps'], count: number, middle: Vec3): Set<number> {
  const far = (i: number, [x, y, z]: readonly number[]) => Math.hypot(clumps[i][0] - x, clumps[i][1] - y, clumps[i][2] - z);
  const gaps = clumps.map((_, i) => far(i, middle)), taken = new Set<number>();
  while (taken.size < count) {
    const next = gaps.indexOf(Math.max(...gaps)), first = !taken.size;
    taken.add(next);
    gaps.forEach((gap, i) => { gaps[i] = taken.has(i) ? -1 : first ? far(i, clumps[next]) : Math.min(gap, far(i, clumps[next])); });
  }
  return taken;
}

export function leafQuads({ clumps, crops = [WHOLE], upright, drape }: Pick<FoliagePart, 'clumps' | 'crops' | 'upright' | 'drape'>, detail: Detail): LeafQuad[] {
  const { cards, folded } = LEVELS[detail], all = clumps.length;
  const count = detail === 'low' ? Math.min(LOW_BUNCHES, Math.ceil(all * LOW_SHARE)) : all, larger = LEVELS[detail].larger * Math.sqrt(all / count);
  const ends = (k: number) => [Math.min(...clumps.map((c) => c[k] - c[3])), Math.max(...clumps.map((c) => c[k] + c[3]))];
  const box = [0, 1, 2].map(ends), middle = box.map(([from, to]) => (from + to) / 2) as Vec3;
  const half = box.map(([from, to]) => Math.max(1e-3, (to - from) / 2)) as Vec3;
  const drawn = count < all ? sparse(clumps, count, middle) : undefined;
  /** Out of the crown and a little up, so it is lit as one round mass and not card by card. */
  const outwards = (p: Vec3) => normalize(p.map((v, k) => (v - middle[k]) / (box[k][1] - box[k][0]) + (k === 1 ? UP : 0)) as Vec3);
  /** Soft volumetric crown ambient occlusion: cooler and dimmer deep/low inside, warm-bright on the sunlit outer crest. */
  const crownColor = (p: Vec3, cardIndex: number): Vec3 => {
    const dx = (p[0] - middle[0]) / half[0], dy = (p[1] - middle[1]) / half[1], dz = (p[2] - middle[2]) / half[2];
    const rad = Math.min(1.2, Math.hypot(dx, dy * 0.85, dz)), height = Math.max(0, Math.min(1, (dy + 1) * 0.5));
    const jitter = (share(cardIndex, 0.3819660113) - 0.5) * 0.08;
    const open = Math.max(0, Math.min(1, 0.48 * rad + 0.54 * height - 0.04 + jitter));
    return [0.61 + 0.39 * open, 0.65 + 0.34 * open, 0.69 + 0.24 * open].map((v) => +v.toFixed(4)) as Vec3;
  };
  return clumps.flatMap(([x, y, z, r], i) => {
    if (drawn && !drawn.has(i)) return [];
    // A larger one moves in by what it grew, not to stick out of the crown.
    const inwards = sub(middle, [x, y, z]), way = Math.hypot(...inwards), grown = drawn && way ? Math.min(1, (r * (larger - 1)) / way) : 0;
    const at = add([x, y, z], scale(inwards, grown));
    return cardsOf(i, cards, upright, drape).flatMap(({ out, across, up, off }, k) => {
      const [left, top, right, bottom] = crops[(i + k) % crops.length], long = Math.max(right - left, bottom - top);
      const wide = (r * larger * (right - left)) / long, high = (r * larger * (bottom - top)) / long;
      const [mx, my, mz] = add(at, scale(off, r)), cardIndex = i * 3 + k;
      /** s: -1 its left edge, 1 its right; t: -1 its bottom, 1 its top. */
      const corner = (s: number, t: number): LeafCorner => {
        const a = s * wide * (folded ? Math.cos(FOLD) : 1), b = t * high, back = folded ? (0.5 - Math.abs(s)) * wide * Math.sin(FOLD) : 0; // as far before the flat card as behind it
        const p: Vec3 = [mx + across[0] * a + up[0] * b + out[0] * back, my + across[1] * a + up[1] * b + out[1] * back, mz + across[2] * a + up[2] * b + out[2] * back];
        return { p, n: outwards(p), uv: [left + ((s + 1) / 2) * (right - left), top + ((1 - t) / 2) * (bottom - top)], c: crownColor(p, cardIndex) };
      };
      const quad = (s0: number, s1: number): LeafQuad => [corner(s0, -1), corner(s1, -1), corner(s1, 1), corner(s0, 1)];
      return folded ? [quad(-1, 0), quad(0, 1)] : [quad(-1, 1)];
    });
  });
}
