// The Lincoln Memorial by hand: the terrace and its stairs, the 38 columns, the hall behind them with
// the statue, and the attic with its skylights. The city's own model has two plain boxes for it. Its
// heights and its outline are measured from the laser scan of 2014 (as scans/washington-bridges.json)
// and the city's photo of 2025; the columns, the hall and the statue have their published sizes.
import type { CityPart } from './cityTiles.ts';
import { box, circle, joined, stack, type Level } from './rings.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';

/** What stands for it in the city's model. */
export const LINCOLN_LOT = 79494;
/**
 * A place on the lawn south of it, which its heights are counted from: the terrain has the terrace
 * under the building as a smooth mound. Its middle is so far north of that, m.
 */
const LAWN: GeoPoint = { lat: 38.888815, lon: -77.050187, elevation: 0 }, NORTH = 51.2;
/** Heights over the lawn, m: the terrace, the floor, the columns' tops, the colonnade's roof, the attic's. */
const TERRACE = 4.2, FLOOR = 6.8, COLUMNS = 20.2, ROOF = 24.6, ATTIC = 31.2;
/** The columns' middles, half as far apart as the outermost are, m, and how many each way. */
const LONG = { half: 27.5, count: 12 }, SHORT = { half: 16.9, count: 8 };
/** The hall's walls, and the room in it that is open to the east, half their sides, m. */
const HALL = { north: 22.9, east: 12.4 }, ROOM = 9.2;

/** A block: half its sides, and its middle. */
const block = (low: number, high: number, n: number, e: number, north = 0, east = 0) => stack([{ y: low, ring: box(n, e, north, east) }, { y: high, ring: box(n, e, north, east) }]);

function column(north: number, east: number): Solid[] {
  const at = (y: number, r: number): Level => ({ y, ring: circle(r, 10, north, east) });
  return [
    // It ends a hair below the slab on it: with that one's underside the first thing above, the column would be hollow to fly through.
    stack([at(FLOOR, 1.13), at(FLOOR + 6, 1.06), at(COLUMNS - 0.9, 0.93), at(COLUMNS - 0.36, 1.25)], { floor: false }),
    block(COLUMNS - 0.35, COLUMNS, 1.3, 1.3, north, east),
  ];
}

/** Steps down to the east, from a height at `east` to another `out` m farther. */
const stairs = (from: number, to: number, east: number, out: number, steps: number, half: number) => Array.from({ length: steps }, (_, i) => {
  const e = (out * (i + 1) / steps) / 2;
  return block(0, from - (from - to) * i / steps, half, e, 0, east + e);
});

/** Lincoln in his chair, on a pedestal, facing the door. */
function statue(): Solid[] {
  const foot = FLOOR + 3, east = -5, body = (y: number, n: number, e: number, at: number): Level => ({ y: foot + y, ring: circle(1, 8).map(([u, v]) => [u * n, east + at + v * e]) });
  const head = (y: number, r: number): Level => ({ y: foot + y, ring: circle(r, 8, 0, east) });
  const sides = [-1, 1].flatMap((s) => [
    block(foot, foot + 2.5, 0.42, 1.9, s * 1.75, east + 0.1), // the chair's arms
    stack([{ y: foot + 2.4, ring: box(0.36, 0.42, s * 1.45, east + 0.5) }, { y: foot + 4.1, ring: box(0.34, 0.36, s * 1.2, east - 0.4) }]), // his own
    block(foot + 2.5, foot + 2.95, 0.32, 0.8, s * 1.6, east + 0.95),
    block(foot + 1.7, foot + 2.6, 0.48, 1.1, s * 0.65, east + 0.9), // legs
    block(foot + 0.25, foot + 2.5, 0.4, 0.42, s * 0.65, east + 1.75),
    block(foot + 0.25, foot + 0.6, 0.36, 0.8, s * 0.65, east + 2.1),
  ]);
  return [
    block(FLOOR, foot, 2.45, 2.6, 0, east), block(foot, foot + 0.25, 2.3, 2.5, 0, east),
    block(foot, foot + 1.8, 1.4, 1.5, 0, east - 0.2), block(foot, foot + 3.7, 1.7, 0.3, 0, east - 1.6),
    stack([body(1.7, 1.15, 0.8, -0.3), body(3.1, 1, 0.75, -0.4), body(4.1, 1.2, 0.65, -0.4), body(4.55, 0.45, 0.4, -0.2)]),
    stack([head(4.4, 0.3), head(4.75, 0.42), head(5.3, 0.48), head(5.65, 0.4), head(5.8, 0.12)]),
    ...sides,
  ];
}

export function lincolnMemorial(): CityPart[] {
  const part = (lot: number, solids: readonly Solid[], wall: [number, number, number], roof: [number, number, number], { far, clears }: { far?: readonly Solid[]; clears?: [number, number][] } = {}): CityPart => {
    const placed = (list: readonly Solid[]): Solid => { const { points, triangles } = joined(list); return { points: points.map(([x, y, z]) => [x, y, z + NORTH]), triangles }; };
    return { solid: placed(solids), far: far && placed(far), centre: LAWN, lot, look: () => ({ facade: 'plain', wall, roof }), whole: true, clears: clears?.map(([x, z]) => [x, z + NORTH]) };
  };
  const columns: Solid[] = [];
  for (let i = 0; i < LONG.count; i++) for (let j = 0; j < SHORT.count; j++) {
    if (i % (LONG.count - 1) && j % (SHORT.count - 1)) continue;
    columns.push(...column(LONG.half * (2 * i / (LONG.count - 1) - 1), SHORT.half * (2 * j / (SHORT.count - 1) - 1)));
  }
  const rim = (y: number, n: number, e: number): Level => ({ y, ring: box(n, e) }), solidEnd = (HALL.north - ROOM) / 2;
  return [
    // The stairs' lower half reaches the plaza; the map has blocks of flats where that is.
    part(1, [block(0, TERRACE, 38.5, 29, -0.7, -0.7)], [196, 188, 172], [104, 112, 78], { clears: [[26, -28], [86, -28], [86, 28], [26, 28]] }),
    part(2, [
      block(TERRACE - 0.5, 5.2, 33, 22.9), block(TERRACE - 0.5, 6, 31.6, 21.4), block(TERRACE - 0.5, FLOOR, 30, 19.6),
      ...stairs(FLOOR, TERRACE, 19.6, 8.6, 6, 11.5), ...stairs(TERRACE, 0.2, 28.3, 11.5, 9, 11.5),
      ...[-1, 1].flatMap((s) => [block(TERRACE - 0.5, FLOOR, 1.2, 1.7, s * 12.7, 21.3), block(0, TERRACE + 0.6, 1.2, 3, s * 12.7, 29.6)]),
      ...columns, ...[-1, 1].flatMap((s) => column(s * 3.2, HALL.east - 1.2)),
      stack([rim(COLUMNS, 28.6, 18), rim(ROOF - 1.4, 28.6, 18), rim(ROOF - 1.1, 29.9, 19.3), rim(ROOF, 29.9, 19.3)]),
      stack([rim(ROOF - 0.5, 23.7, 13.3), rim(ATTIC - 1, 23.7, 13.3), rim(ATTIC - 0.8, 24.1, 13.7), rim(ATTIC, 24.1, 13.7), rim(ATTIC, 22.9, 12.4), rim(ATTIC - 2.6, 22.9, 12.4)]),
      ...statue(),
    ], [254, 250, 240], [226, 222, 212], { far: [block(TERRACE - 0.5, FLOOR, 30, 19.6), block(FLOOR, COLUMNS, 26.4, 15.8), block(COLUMNS, ROOF, 29.2, 18.6), block(ROOF - 0.5, ATTIC, 24.1, 13.7)] }),
    // Darker, as it is in the shade of the colonnade: the sun never shines on its front, and nothing would show there.
    part(3, [
      ...[-1, 1].map((s) => block(FLOOR, COLUMNS, solidEnd, HALL.east, s * (ROOM + solidEnd))),
      block(FLOOR, COLUMNS, ROOM, 0.7, 0, -HALL.east + 0.7),
    ], [158, 150, 136], [158, 150, 136]),
    part(4, [-14.6, 0, 14.6].map((north) => stack([{ y: ATTIC - 2.8, ring: box(6.4, 10.4, north) }, { y: ATTIC - 2, ring: box(6.4, 10.4, north) }, { y: ATTIC - 0.6, ring: box(0.3, 10.2, north) }])), [150, 164, 160], [124, 146, 142]),
  ];
}
