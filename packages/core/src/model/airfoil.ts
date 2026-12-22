// Airfoil outlines, for the triangles of a wing part (mesh.ts). They are for the looks: the
// physics knows an airfoil by its name (aero.ts).
import type { AirfoilName } from '../aero.ts';
import type { Vec2 } from './model.ts';

/** Thickest part, as a share of the chord, when a wing part does not say. */
export const THICKNESS_RATIO = 0.12;

/** Half the thickness of a NACA four-digit section, with its slightly blunt trailing edge. */
const half = (x: number, ratio: number) =>
  5 * ratio * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x ** 2 + 0.2843 * x ** 3 - 0.1015 * x ** 4);
/** The middle line of a NACA 24xx: 2% of camber at 40% of the chord. */
const camber = (x: number) => (x < 0.4 ? 0.125 * (0.8 * x - x * x) : (0.02 / 0.36) * (0.2 + 0.8 * x - x * x));

/** The upper and lower surface's height at x (0 leading to 1 trailing edge), in chords. */
const SURFACES: Record<AirfoilName, (x: number, ratio: number) => [upper: number, lower: number]> = {
  flat: (x, r) => { const h = (r / 2) * Math.min(1, Math.sqrt(x / 0.03)); return [h, -h]; },
  symmetric: (x, r) => [half(x, r), -half(x, r)],
  semiSymmetric: (x, r) => [half(x, r) * 1.25, -half(x, r) * 0.75],
  // Clark Y-like: flat from 30% of the chord back.
  flatBottom: (x, r) => [half(x, r) * 1.7, -half(x, r) * 0.3 * Math.max(0, 1 - x / 0.3)],
  naca2412: (x, r) => [camber(x) + half(x, r), camber(x) - half(x, r)],
};

/**
 * The outline between two places along the chord, in chords: the upper surface from `from` back
 * to `to`, then the lower one forward again, with as many points on each. points: how finely the
 * whole chord is cut, closer together near the edges.
 */
export function airfoilOutline(name: AirfoilName, ratio: number, points: number, from = 0, to = 1): Vec2[] {
  const inside = Array.from({ length: points + 1 }, (_, i) => (1 - Math.cos((Math.PI * i) / points)) / 2).filter((x) => x > from + 1e-3 && x < to - 1e-3);
  const xs = [from, ...inside, to], at = xs.map((x) => SURFACES[name](x, ratio));
  return [...xs.map((x, i): Vec2 => [x, at[i][0]]), ...xs.map((x, i): Vec2 => [x, at[i][1]]).reverse()];
}
