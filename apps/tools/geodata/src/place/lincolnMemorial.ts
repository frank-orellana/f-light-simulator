// The Lincoln Memorial by hand: the plaza's low steps between hedges, the stairs, the terrace and its urns, the
// 38 columns, the hall behind them with the statue, and the attic with its garlands and skylights. The city's own model has two plain boxes for it. Its
// heights and its outline are measured from the laser scan of 2014 (as scans/washington-bridges.json)
// and the city's photo of 2025; the columns, the hall and the statue have their published sizes.
import type { CityPart } from './cityTiles.ts';
import { box, circle, joined, stack, type Level } from './rings.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';

/** What stands for it in the city's model. */
export const LINCOLN_LOT = 79494;
/**
 * Its corners are counted from the plaza in front of it, level and the lowest ground there is to it: the
 * game takes what is just below a building's own ground down to its foundation. Its middle is so far east of that, m, and
 * the lawn south of it, which the heights here are over, so far above.
 */
const PLACE: GeoPoint = { lat: 38.889276, lon: -77.04909, elevation: 0 }, EAST = -95, UP = 2.9;
/** Heights over the lawn, m: the terrace, the floor, the columns' tops, the colonnade's roof, the attic's. */
const TERRACE = 4.7, FLOOR = 6.8, COLUMNS = 20.2, ROOF = 24.6, ATTIC = 31.2;
/** The columns' middles, half as far apart as the outermost are, m, and how many each way. */
const LONG = { half: 27.5, count: 12 }, SHORT = { half: 16.9, count: 8 };
/** The hall's walls, and the room in it that is open to the east, half their sides, m. */
const HALL = { north: 22.9, east: 12.4 }, ROOM = 9.2;

/** The stairs, half as wide as they are, and where their two flights start and end, m to the east; the first ends on the plaza, this high. */
const STAIRS = 11.5, UPPER = { from: 19.6, to: 25.7 }, LOWER = { from: 28.3, to: 39.8 }, PLAZA = 0.9;
/** The plaza's levels, each down to its height as far as `to`, where the next steps start; as the photo has them, and just clear of the terrain. */
const LEVELS = [{ y: PLAZA, to: 50 }, { y: 0.25, to: 61 }, { y: -0.4, to: 73 }, { y: -1.1, to: 81 }, { y: -1.9, to: 84 }], PLAZA_HALF = 14.6;
/** The height of a step, about, and the depth of the plaza's, m. */
const STEP = 0.152, TREAD = 0.42;

/** A block: half its sides, and its middle. */
const block = (low: number, high: number, n: number, e: number, north = 0, east = 0) => stack([{ y: low, ring: box(n, e, north, east) }, { y: high, ring: box(n, e, north, east) }]);

/** Between these two places, not round a middle. */
const between = (low: number, high: number, n0: number, n1: number, e0: number, e1: number) => block(low, high, (n1 - n0) / 2, (e1 - e0) / 2, (n0 + n1) / 2, (e0 + e1) / 2);

/** Fluted: its outline goes in and out ten times. Each part ends a hair below the next: with that one's underside the first thing above, it would be hollow to fly through. */
function column(north: number, east: number): Solid[] {
  const fluted = (y: number, r: number): Level => ({ y, ring: circle(1, 20).map(([u, v], i) => { const s = i % 2 ? r * 0.9 : r; return [north + u * s, east + v * s]; }) });
  const round = (y: number, r: number): Level => ({ y, ring: circle(r, 10, north, east) });
  return [
    stack([fluted(FLOOR, 1.13), fluted(COLUMNS - 0.95, 0.94)], { floor: false }),
    stack([round(COLUMNS - 0.94, 0.96), round(COLUMNS - 0.41, 1.27)], { floor: false }),
    block(COLUMNS - 0.4, COLUMNS, 1.32, 1.32, north, east),
  ];
}

/** Steps down to the east: what is stepped on and what is between, no more; its sides and foot are in what it stands beside and on. */
function flight(from: number, to: number, east: number, end: number, half: number): Solid {
  const steps = Math.round((from - to) / STEP), points: Solid['points'] = [], triangles: Solid['triangles'] = [];
  const quad = (a: [number, number], b: [number, number]) => {
    const n = points.length;
    points.push([a[0], a[1], -half], [b[0], b[1], -half], [b[0], b[1], half], [a[0], a[1], half]);
    triangles.push([n, n + 1, n + 2], [n, n + 2, n + 3]);
  };
  for (let i = 0; i < steps; i++) {
    const y = from - (from - to) * i / steps, down = from - (from - to) * (i + 1) / steps, e = east + (end - east) * i / steps, next = east + (end - east) * (i + 1) / steps;
    quad([e, y], [next, y]);
    quad([next, y], [next, down]);
  }
  return { points, triangles };
}

/** A tripod with a bowl on it. */
function urn(north: number, east: number, foot: number): Solid[] {
  const round = (y: number, r: number): Level => ({ y: foot + y, ring: circle(r, 8, north, east) });
  return [
    stack([round(0, 1), round(0.24, 1)], { floor: false }),
    ...[0, 1, 2].map((i) => { const a = i * 2 * Math.PI / 3; return block(foot + 0.2, foot + 2.09, 0.13, 0.13, north + 0.68 * Math.sin(a), east + 0.68 * Math.cos(a)); }),
    stack([round(0.2, 0.2), round(2.09, 0.2)], { floor: false }),
    stack([round(2.1, 0.8), round(2.3, 1), round(2.75, 1.05), round(2.75, 0.85), round(2.6, 0.3)]),
  ];
}

/** Once along each side of a rectangle, `each` so many times: at is along the side, from its middle; out turns (along, up, out of the wall) into a corner. */
function round(half: { north: number; east: number }, count: { north: number; east: number }, each: (place: (along: number, y: number, out: number) => [number, number, number], width: number) => Solid[]): Solid[] {
  return [0, 1, 2, 3].flatMap((side) => {
    const long = side % 2 === 0, s = side < 2 ? 1 : -1, n = long ? count.north : count.east, length = 2 * (long ? half.north : half.east);
    return Array.from({ length: n }, (_, i) => {
      const middle = length * ((i + 0.5) / n - 0.5);
      // Along: so that along, up and out keep one hand on every side.
      return each((along, y, out) => (long ? [s * (half.east + out), y, -s * (middle + along)] : [s * (middle + along), y, s * (half.north + out)]), length / n);
    }).flat();
  });
}

/** A garland that hangs along a wall between two places, its middle standing out. */
function garland(place: (along: number, y: number, out: number) => [number, number, number], width: number): Solid[] {
  const y = ROOF + 4.7, hang = (u: number) => y - 1.05 * (1 - u * u), points: Solid['points'] = [], triangles: Solid['triangles'] = [];
  const marks = [-1, -0.5, 0, 0.5, 1];
  marks.forEach((u, i) => {
    const x = u * width * 0.47, thick = 0.2 + 0.2 * (1 - u * u);
    points.push(place(x, hang(u) + thick, 0), place(x, hang(u), 0.3), place(x, hang(u) - thick, 0));
    if (!i) return;
    const a = 3 * (i - 1), b = 3 * i;
    triangles.push([a, b + 1, a + 1], [a, b, b + 1], [a + 1, b + 2, a + 2], [a + 1, b + 1, b + 2]);
  });
  return [{ points, triangles }];
}
/** A wreath on a wall: a flat ring's worth of a cone. */
function wreath(place: (along: number, y: number, out: number) => [number, number, number]): Solid[] {
  const points = [place(0, ROOF - 2.2, 0.2), ...circle(0.72, 8).map(([u, v]) => place(v, ROOF - 2.2 + u, 0))];
  return [{ points, triangles: Array.from({ length: 8 }, (_, i): [number, number, number] => [0, 1 + (i + 1) % 8, 1 + i]) }];
}
/** What stands on the edge of the cornice: a row of small points. */
const crest = (place: (along: number, y: number, out: number) => [number, number, number]): Solid[] => {
  const y = ROOF, points = [place(0, y + 0.5, -0.3), place(-0.95, y, 0), place(0.95, y, 0), place(0.95, y, -0.6), place(-0.95, y, -0.6)];
  return [{ points, triangles: [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4]] }];
};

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
    const placed = (list: readonly Solid[]): Solid => { const { points, triangles } = joined(list); return { points: points.map(([x, y, z]) => [x + EAST, y + UP, z]), triangles }; };
    return { solid: placed(solids), far: far && placed(far), centre: PLACE, lot, look: () => ({ facade: 'plain', wall, roof }), whole: true, foot: 5, clears: clears?.map(([x, z]) => [x + EAST, z]) };
  };
  const columns: Solid[] = [];
  for (let i = 0; i < LONG.count; i++) for (let j = 0; j < SHORT.count; j++) {
    if (i % (LONG.count - 1) && j % (SHORT.count - 1)) continue;
    columns.push(...column(LONG.half * (2 * i / (LONG.count - 1) - 1), SHORT.half * (2 * j / (SHORT.count - 1) - 1)));
  }
  const rim = (y: number, n: number, e: number): Level => ({ y, ring: box(n, e) }), solidEnd = (HALL.north - ROOM) / 2;
  const both = (make: (s: number) => Solid[]) => [-1, 1].flatMap(make), last = LEVELS.length - 1;
  // The wall round the terrace, its courses told apart by the joints between them.
  const joint = (y: number): Level[] => [[-0.05, 0], [0, -0.07], [0.05, 0]].map(([up, out]) => ({ y: y + up, ring: box(38.5 + out, 29 + out, -0.7, -0.7) }));
  const wall = [{ y: -8, ring: box(38.5, 29, -0.7, -0.7) }, ...[0.6, 1.3, 2, 2.7, 3.4].flatMap(joint), ...[[4.3, 0], [4.3, 0.14], [TERRACE, 0.14]].map(([y, out]) => ({ y, ring: box(38.5 + out, 29 + out, -0.7, -0.7) }))];
  const pier = LOWER.to - 2.8;
  // The lawn on the terrace rises to the building: round it, but for where the stairs are.
  const lawn = (n0: number, n1: number, m0: number, m1: number, e: number, m: number) => stack([
    { y: TERRACE + 0.02, ring: [[n0, -29], [n0, e], [n1, e], [n1, -29]] }, { y: 5.4, ring: [[m0, -22.5], [m0, m], [m1, m], [m1, -22.5]] }], { floor: false });
  return [
    // The stairs' lower half reaches the plaza; the map has blocks of flats where that is.
    part(1, [
      stack(wall, { floor: false }),
      ...both((s) => [
        block(-3, 0.95, 1.62, (pier - LOWER.from) / 2 + 0.12, s * 13.1, (pier + LOWER.from) / 2), block(-3, TERRACE + 0.75, 1.5, (pier - LOWER.from) / 2, s * 13.1, (pier + LOWER.from) / 2),
        block(TERRACE + 0.7, TERRACE + 1.05, 1.66, (pier - LOWER.from) / 2 + 0.16, s * 13.1, (pier + LOWER.from) / 2),
        between(-3, PLAZA + 1.25, s * 13.1 - 1.5, s * 13.1 + 1.5, pier, LOWER.to), ...urn(s * 13.1, pier - 2, TERRACE + 1.04),
      ]),
    ], [204, 198, 186], [214, 208, 196], { far: [block(-8, TERRACE, 38.5, 29, -0.7, -0.7), ...both((s) => [block(-3, TERRACE + 1, 1.5, 4.3, s * 13.1, 32.6)])], clears: [[26, -28], [86, -28], [86, 28], [26, 28]] }),
    part(2, [
      block(TERRACE - 0.5, 5.5, 33, 22.9), block(TERRACE - 0.5, 6.15, 31.6, 21.4), block(TERRACE - 0.5, FLOOR, 30, 19.6),
      flight(FLOOR, TERRACE + 0.02, UPPER.from, UPPER.to, STAIRS),
      ...both((s) => [between(TERRACE - 0.5, FLOOR, s * 12.7 - 1.2, s * 12.7 + 1.2, 19, 23.3), between(TERRACE - 0.5, FLOOR - 1.1, s * 12.7 - 1.2, s * 12.7 + 1.2, 23.3, 26.2)]),
      ...columns, ...both((s) => column(s * 3.2, HALL.east - 1.2)),
      stack([rim(COLUMNS, 28.6, 18), rim(COLUMNS + 1.25, 28.6, 18), rim(COLUMNS + 1.3, 28.8, 18.2), rim(COLUMNS + 1.5, 28.8, 18.2), rim(COLUMNS + 1.55, 28.6, 18), rim(ROOF - 1.3, 28.6, 18), rim(ROOF - 0.9, 29.3, 18.7), rim(ROOF - 0.7, 29.9, 19.3), rim(ROOF, 29.9, 19.3)]),
      stack([rim(ROOF - 0.5, 23.7, 13.3), rim(ATTIC - 1, 23.7, 13.3), rim(ATTIC - 0.8, 24.1, 13.7), rim(ATTIC, 24.1, 13.7), rim(ATTIC, 22.9, 12.4), rim(ATTIC - 2.6, 22.9, 12.4)]),
      ...round({ north: 28.6, east: 18 }, { north: 12, east: 8 }, wreath), ...round({ north: 29.9, east: 19.3 }, { north: 24, east: 16 }, crest), ...round({ north: 23.7, east: 13.3 }, { north: 12, east: 7 }, garland),
      ...statue(),
    ], [255, 254, 250], [240, 237, 230], { far: [block(TERRACE - 0.5, FLOOR, 30, 19.6), block(FLOOR, COLUMNS, 26.4, 15.8), block(COLUMNS, ROOF, 29.2, 18.6), block(ROOF - 0.5, ATTIC, 24.1, 13.7)] }),
    // Darker, as it is in the shade of the colonnade: the sun never shines on its front, and nothing would show there.
    part(3, [
      ...[-1, 1].map((s) => block(FLOOR, COLUMNS, solidEnd, HALL.east, s * (ROOM + solidEnd))),
      block(FLOOR, COLUMNS, ROOM, 0.7, 0, -HALL.east + 0.7),
    ], [158, 150, 136], [158, 150, 136]),
    // The lower stairs and the plaza's steps, of a yellower stone.
    part(5, [flight(TERRACE, PLAZA, LOWER.from, LOWER.to, STAIRS), ...LEVELS.slice(0, last).map(({ y, to }, i) => flight(y, LEVELS[i + 1].y, to, to + TREAD * Math.round((y - LEVELS[i + 1].y) / STEP), PLAZA_HALF)),
      between(-8, -7, -1, 1, 30, 32)], // its foot, in the ground: the lowest of a part is taken down that far
      [196, 176, 142], [232, 214, 182], { far: [flight(TERRACE, TERRACE - STEP, LOWER.from, LOWER.from + 6, STAIRS)] }),
    // The plaza, of cobbles.
    part(6, LEVELS.map(({ y, to }, i) => between(y - 3, y, -PLAZA_HALF, PLAZA_HALF, i ? LEVELS[i - 1].to : LOWER.from, to)), [196, 176, 142], [190, 178, 154]),
    part(7, [
      ...both((s) => [lawn(s < 0 ? -39 : 14.6, s < 0 ? -14.6 : 37.6, s < 0 ? -32.5 : 14.6, s < 0 ? -14.6 : 32.5, 28, 22.5)]), lawn(-14.6, 14.6, -14.6, 14.6, -15, -15),
      // The hedges beside the plaza.
      ...both((s) => LEVELS.slice(0, last).map(({ y, to }, i) => {
        const from = i ? LEVELS[i - 1].to : LOWER.to + 0.6, n = s * 15.7, e = (from + to) / 2, half = (to - from) / 2;
        return stack([{ y: y - 3, ring: box(0.95, half, n, e) }, { y: y + 0.55, ring: box(1.05, half, n, e) }, { y: y + 1, ring: box(0.6, half - 0.3, n, e) }], { floor: false });
      })),
    ], [70, 88, 50], [98, 112, 70], { far: [between(TERRACE - 0.5, 5.1, 14.6, 33, -22, 22), between(TERRACE - 0.5, 5.1, -33, -14.6, -22, 22)] }),
    part(4, [-14.6, 0, 14.6].map((north) => stack([{ y: ATTIC - 2.8, ring: box(6.4, 10.4, north) }, { y: ATTIC - 2, ring: box(6.4, 10.4, north) }, { y: ATTIC - 0.6, ring: box(0.3, 10.2, north) }])), [150, 164, 160], [124, 146, 142]),
  ];
}
