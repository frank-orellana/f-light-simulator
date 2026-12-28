// The Jefferson Memorial by hand: the round steps, the ring of columns, the portico and its gable, the dome's steps, the
// room open on four sides with the statue in it, the broad front steps and the wall round the lawn. The city's own model has a
// closed drum for it. Measured from the laser scan of 2014 (as scans/washington-bridges.json) and the city's photo of 2025.
import type { CityPart } from './cityTiles.ts';
import { between, block, flight, partsAt } from './handmade.ts';
import { box, circle, stack, type Level } from './rings.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';
import type { Levelled } from './terrain.ts';

/** What stands for it in the city's model. */
export const JEFFERSON_LOT = 85122;
/** Its corners are counted from the path north of it, level, so far from the dome's middle, m; the heights here are over the lowest ground round it, and the path so far above that. */
const NORTH = 57, PATH = 1.2, PLACE: GeoPoint = { lat: 38.8813801 + NORTH / 110990, lon: -77.0365474, elevation: 0 };
/** The path in front is level up to the steps, all along them: the terrain's own grid smears the lawn's height out over them. From the sea, m, as the scan has it. */
export const JEFFERSON_GROUND: readonly Levelled[] = [-22, 0, 22].map((east) => ({ lat: PLACE.lat - 4 / 110990, lon: PLACE.lon + east / 86640, height: 3.15, radius: 12, blend: 6 }));
/** Heights, m: the lawn, the floor, the columns' tops, the colonnade's roof. */
const LAWN = 4.3, FLOOR = 7, COLUMNS = 19.5, ROOF = 22.9;
/** From the middle, m: the ring of columns, the room's wall, and how wide its four openings are to each side. */
const RING = 21, WALL = { inner: 13.1, outer: 16.4 }, OPEN = 24 * Math.PI / 180;
const SIDES = 28;

/** A smooth one, with a square capital. Each part ends a hair below the next, or it would be hollow (lincolnMemorial.ts). */
const column = (north: number, east: number): Solid[] => [
  stack([[FLOOR, 0.86], [FLOOR + 0.35, 0.68], [COLUMNS - 0.92, 0.58]].map(([y, r]) => ({ y, ring: circle(r, 10, north, east) })), { floor: false }),
  block(COLUMNS - 0.91, COLUMNS - 0.01, 0.82, 0.82, north, east),
];
/** Round the middle: each a height and how far out. */
const rounds = (levels: readonly [number, number][], n = SIDES) => levels.map(([y, r]): Level => ({ y, ring: circle(r, n) }));
/** A round wall from one angle to another, in so many pieces but with nothing between them: a face inside a wall is a way out of it. */
function curved(low: number, high: number, inner: number, outer: number, from: number, to: number, pieces: number): Solid {
  const points: Solid['points'] = [], triangles: Solid['triangles'] = [], quad = (a: number, b: number, c: number, d: number) => triangles.push([a, b, c], [a, c, d]);
  for (let i = 0; i <= pieces; i++) {
    const t = from + (to - from) * i / pieces, n = 4 * i, m = n + 4;
    for (const [r, y] of [[outer, low], [outer, high], [inner, high], [inner, low]]) points.push([r * Math.cos(t), y, r * Math.sin(t)]);
    if (i < pieces) for (const k of [0, 1, 2, 3]) quad(n + k, m + k, m + (k + 1) % 4, n + (k + 1) % 4);
  }
  const end = 4 * pieces;
  quad(3, 0, 1, 2);
  quad(end, end + 3, end + 2, end + 1);
  return { points, triangles };
}

export function jeffersonMemorial(): CityPart[] {
  const part = (...[lot, solids, wall, roof, { far, clears } = {}]: Parameters<ReturnType<typeof partsAt>>) => {
    const south = (list: readonly Solid[]) => list.map(({ points, triangles }): Solid => ({ points: points.map(([x, y, z]) => [x, y, z - NORTH]), triangles }));
    return partsAt(PLACE, 0, -PATH, 5)(lot, south(solids), wall, roof, { far: far && south(far), clears: clears?.map(([x, z]) => [x, z - NORTH]) });
  };
  const quarter = Math.PI / 2, both = (make: (s: number) => Solid[]) => [-1, 1].flatMap(make);
  // The colonnade's columns, but for where the portico is.
  const gap = 46 * Math.PI / 180, ring = Array.from({ length: 26 }, (_, i) => quarter + gap + (2 * Math.PI - 2 * gap) * i / 25);
  const columns = [
    ...ring.flatMap((a) => column(RING * Math.sin(a), RING * Math.cos(a))),
    ...Array.from({ length: 8 }, (_, i) => column(29.2, 3.68 * (i - 3.5))).flat(), ...[-3.5, -2.5, 2.5, 3.5].flatMap((i) => column(25.4, 3.68 * i)),
    ...[0, 1, 2, 3].flatMap((k) => [-1.5, -0.5, 0.5, 1.5].flatMap((i) => { const a = k * quarter, along = i * 2.9, out = 15.2; return column(out * Math.sin(a) + along * Math.cos(a), out * Math.cos(a) - along * Math.sin(a)); })),
  ];
  const porch = (y: number, out: number): Level => ({ y, ring: box(7.2 + out, 13.7 + out, 23.2) });
  /** The front steps go down to the north. */
  const north = ({ points, triangles }: Solid): Solid => ({ points: points.map(([x, y, z]) => [-z, y, x]), triangles });
  return [
    part(1, [
      stack(rounds([[-3, 28], [5.1, 28]], 40), { floor: false }), ...[[5.8, 26], [6.35, 24.5], [FLOOR, 22.8]].map(([y, r]) => stack(rounds([[5, r], [y, r]], 40), { floor: false })),
      ...[[5.1, 19.9, 37.2], [5.5, 18.2, 33.6], [6.05, 17, 32.4], [6.55, 15.8, 31.4], [FLOOR, 14.8, 30.5]].map(([y, e, to]) => between(LAWN - 0.5, y, 14, to, -e, e)),
      ...columns,
      // Over the columns: what they bear, the parapet, the steps up to the dome, and the dome.
      stack(rounds([[COLUMNS, 21.9], [20.5, 21.9], [20.6, 22.1], [20.85, 22.1], [20.9, 21.9], [21.9, 21.9], [22.3, 23.3], [22.7, 23.7], [22.75, 22.4], [23.7, 22.4], [23.7, 21.7], [ROOF, 21.7],
        [ROOF, 17], [26.9, 17], [26.9, 16.1], [26.3, 16.1], [26.3, 15], [27.6, 15], [27.6, 14.4], [28.9, 14.4], [28.9, 13.5], [30.1, 12.3], [31.9, 10.4], [33.8, 8.3], [35, 6.2], [36, 4], [36.6, 0.8]])),
      stack([porch(COLUMNS, 0), porch(20.5, 0), porch(20.6, 0.2), porch(20.85, 0.2), porch(20.9, 0), porch(21.9, 0), porch(22.3, 1.3), porch(22.7, 1.7), porch(22.9, 1.7), { y: 25.9, ring: box(8.9, 0.02, 23.2) }]),
    ], [250, 248, 242], [240, 238, 232], {
      far: [stack(rounds([[4, 27], [FLOOR, 23]], 8), { floor: false }), stack(rounds([[FLOOR, 21], [ROOF, 22.5], [ROOF, 17], [27, 16.5], [33, 9], [36.6, 1]], 8), { floor: false }), stack([porch(FLOOR, 0), porch(22.9, 0.8), { y: 25.9, ring: box(8, 0.02, 23.2) }], { floor: false })],
      clears: [[-46, -46], [46, -46], [46, 54], [-46, 54]],
    }),
    // The room's walls, darker, as they are in the shade.
    part(2, [0, 1, 2, 3].map((k) => curved(FLOOR, COLUMNS - 0.01, WALL.inner, WALL.outer, k * quarter + OPEN, (k + 1) * quarter - OPEN, 4)), [206, 200, 188], [206, 200, 188], { far: [block(FLOOR, FLOOR + 1, 1, 1)] }),
    // Jefferson, of bronze, on a pedestal, looking out of the front.
    part(3, [block(FLOOR, FLOOR + 1.9, 1.3, 1.3), ...[[1.91, 0.95, 0.8], [2.12, 0.75, 0.6]].map(([y, n, e]) => block(FLOOR + y, FLOOR + y + 0.2, n, e)),
      stack([[2.2, 0.62, 0.66], [4.4, 0.6, 0.72], [5.6, 0.55, 0.85], [6.65, 0.42, 0.82], [6.85, 0.2, 0.24], [7.05, 0.28, 0.24], [7.5, 0.32, 0.27], [7.75, 0.12, 0.1]].map(([y, n, e]) => ({ y: FLOOR + y, ring: circle(1, 8).map(([u, v]): [number, number] => [u * n, v * e]) })), { floor: false }),
    ], [66, 60, 52], [66, 60, 52], { far: [block(FLOOR, FLOOR + 7, 0.6, 0.6)] }),
    // The front steps, wide and low further down, and the blocks at their ends; the wall round the lawn.
    part(4, [
      between(-3, 4.36, 28, 42.3, -31, 31), north(flight(4.36, 2.45, 42.3, 46.3, 28.2)), north(flight(2.45, PATH + 0.1, 46.3, 52, 28.2)),
      ...both((s) => [block(-3, 4.75, 2.4, 1.6, 45.2, s * 29.8), block(-3, 2.5, 2.4, 1.2, 50, s * 29.4)]),
      curved(-3, 4.5, 43.7, 44.2, quarter + 0.83, 5 * quarter - 0.83, 30),
    ], [232, 228, 218], [226, 222, 210], { far: [between(-3, LAWN, 28, 44, -31, 31)] }),
  ];
}
