// The Washington Monument by hand: its two stones, the windows at the top, the lodge at its foot and the ring of
// fifty flags. The city's own model has it in one colour; its sizes are the published ones, its place the city's.
import type { CityPart } from './cityTiles.ts';
import { between, block, partsAt } from './handmade.ts';
import { box, circle, stack } from './rings.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';

/** What stands for it in the city's model. */
export const MONUMENT_LOT = 79483;
const PLACE: GeoPoint = { lat: 38.889479, lon: -77.0352454, elevation: 0 };
/** Half its sides at the foot and under the point, m, and the heights where the stone changes, the point starts and it ends. */
const FOOT = 8.4, TOP = 5.25, SEAM = 45.7, SHAFT = 152.4, POINT = 169.1;
const FLAGS = { count: 50, radius: 36.8, height: 7.6, long: 1.9, high: 1.1 };
const half = (y: number) => FOOT + (TOP - FOOT) * y / SHAFT;

export function washingtonMonument(): CityPart[] {
  const part = partsAt(PLACE, 0, 0, 3), sides = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  const upright = (levels: [number, number][]) => stack(levels.map(([y, r]) => ({ y, ring: box(r, r) })), { floor: false });
  // Two windows on each side of the point, standing out of its slope.
  const windows = sides.flatMap(([n, e]) => [-1, 1].map((s) => block(SHAFT + 1.1, SHAFT + 1.75, n ? 0.45 : 0.42, e ? 0.45 : 0.42, n ? n * (TOP - 0.75) : s * 1.35, e ? e * (TOP - 0.75) : s * 1.35)));
  const poles = circle(FLAGS.radius, FLAGS.count);
  /** A band of each flag, from so far along it and up it: two sheets back to back. They all blow to the north-west. */
  const band = (from: number, to: number, low: number, high: number, thick: number): Solid[] => poles.map(([n, e]) => {
    const foot = FLAGS.height - 0.1 - FLAGS.high, at = (a: number, y: number, side: number): [number, number, number] => [e - 0.8 * a + 0.6 * side * thick, foot + y * FLAGS.high, n + 0.6 * a + 0.8 * side * thick];
    const [a, b] = [0.05 + from * FLAGS.long, 0.05 + to * FLAGS.long];
    return { points: [-1, 1].flatMap((s) => [at(a, low, s), at(b, low, s), at(b, high, s), at(a, high, s)]), triangles: [[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6]] };
  });
  // Far away a flag is less than a pixel: one speck stands for them all.
  const speck = [block(0, 1.5, 0.1, 0.1)];
  return [
    part(1, [upright([[-3, FOOT], [SEAM, half(SEAM)]])], [240, 236, 226], [240, 236, 226]),
    part(2, [upright([[SEAM - 0.02, half(SEAM)], [SHAFT, TOP], [POINT, 0.06]])], [226, 217, 200], [232, 224, 208], { far: [upright([[SEAM, half(SEAM)], [SHAFT, TOP], [POINT, 0.06]])] }),
    part(3, windows, [40, 42, 48], [40, 42, 48], { far: speck }),
    part(4, [between(-3, 4, -2.6, 2.6, FOOT - 0.3, 17.1)], [120, 126, 132], [92, 98, 106]),
    part(5, poles.map(([n, e]) => stack([{ y: -0.5, ring: circle(0.07, 3, n, e) }, { y: FLAGS.height, ring: circle(0.05, 3, n, e) }], { floor: false })), [206, 208, 212], [206, 208, 212], { far: speck }),
    part(6, [...band(0, 1, 0, 0.28, 0.03), ...band(0.4, 1, 0.56, 1, 0.03)], [184, 44, 56], [184, 44, 56], { far: speck }),
    part(7, band(0, 1, 0.28, 0.56, 0.03), [240, 240, 240], [240, 240, 240], { far: speck }),
    part(8, band(0, 0.4, 0.56, 1, 0.03), [44, 58, 110], [44, 58, 110], { far: speck }),
  ];
}
