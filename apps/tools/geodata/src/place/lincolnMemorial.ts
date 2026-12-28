// The Lincoln Memorial by hand: the plaza's low steps between hedges, the stairs, the terrace and its urns, the
// 38 columns, the hall behind them with its three chambers and the statue, and the attic with its garlands and skylights. The city's own model has two plain boxes for it. Its
// heights and its outline are measured from the laser scan of 2014 (as scans/washington-bridges.json)
// and the city's photo of 2025; the columns, the hall and the statue have their published sizes.
import type { CityPart } from './cityTiles.ts';
import { between, block, flight, partsAt, STEP } from './handmade.ts';
import { box, circle, stack, type Level } from './rings.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';
import type { Levelled } from './terrain.ts';

/** What stands for it in the city's model. */
export const LINCOLN_LOT = 79494;
/**
 * Its corners are counted from the plaza in front of it, level and the lowest ground there is to it: the
 * game takes what is just below a building's own ground down to its foundation. Its middle is so far east of that, m, and
 * the lawn south of it, which the heights here are over, so far above.
 */
const PLACE: GeoPoint = { lat: 38.889276, lon: -77.04909, elevation: 0 }, EAST = -93.6, UP = 2.9;
/** Level ground under it and round it: the terrain's own grid smears the terrace out over the plaza. Its height is from the sea, m, as the scan has the lawn. */
export const LINCOLN_GROUND: Levelled = { lat: PLACE.lat, lon: PLACE.lon + EAST / 86640, height: 9.9, radius: 43, blend: 12 };
/** Heights over the lawn, m: the terrace's edge, the landing between the two stairs, the floor, the columns' tops, the colonnade's roof, the attic's. */
const TERRACE = 4.45, LANDING = 4.65, FLOOR = 7.7, COLUMNS = 21.1, ROOF = 24.6, ATTIC = 31.2;
/** The columns' middles, half as far apart as the outermost are, m, and how many each way. */
const LONG = { half: 27.5, count: 12 }, SHORT = { half: 16.9, count: 8 };
/** The hall's walls, and the chamber in its middle, open to the east, half their sides, m. */
const HALL = { north: 22.9, east: 12.4 }, ROOM = 9.2;
/**
 * In the hall, as published (nps.gov/linc, building statistics): two rows of four Ionic columns, 15.24 m high and 1.68 m thick at the foot,
 * part it into three chambers, the outer ones 11.6 m wide and 19.2 m deep; 18.3 m from the floor to the ceiling.
 */
const IONIC = { count: 4, top: FLOOR + 15.24, r: 0.84 }, CEILING = FLOOR + 18.3, CHAMBER = { north: 20.8, west: -11, east: 8.2 };

/** The stairs, half as wide as they are, and where their two flights start and end, m to the east, a landing nearly 5 m deep between them; the lower ends on the plaza, this high. */
const STAIRS = 12.1, UPPER = { from: 17.9, to: 23.6 }, LOWER = { from: 28.4, to: 35.5 }, PLAZA = 0.9;
/** The terrace, half its sides, and the walls beside the lower stairs, their middle and half their width, m. */
const SIDE = { north: 39.4, east: 28.7 }, CHEEK = { at: 13.15, half: 0.98 };
/** The plaza's levels, each down to its height as far as `to`, where the next steps start; as the photo has them, and just clear of the terrain. */
const LEVELS = [{ y: PLAZA, to: 45.8 }, { y: 0.25, to: 57.3 }, { y: -0.4, to: 69 }, { y: -1.1, to: 80.7 }, { y: -2.3, to: 86 }], PLAZA_HALF = 14.6;
/** The depth of the plaza's steps, m. */
const TREAD = 0.42;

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

/**
 * One of the hall's: a round foot, a fluted shaft, and two scrolls whose ends look into the chambers on both sides. In the
 * shade every upright face is as dark as the next, so one side of each flute and the scrolls' hollows are of the darker stone.
 */
function ionic(north: number, east: number): { light: Solid[]; dark: Solid[] } {
  const { top, r } = IONIC, sides = 24, round = (y: number, out: number): Level => ({ y, ring: circle(out, 10, north, east) });
  const fluted = (y: number, out: number): Level => ({ y, ring: circle(1, sides).map(([u, v], i) => { const s = i % 2 ? out * 0.9 : out; return [north + u * s, east + v * s]; }) });
  const { points, triangles } = stack([fluted(FLOOR + 0.5, r), fluted(top - 1.05, r * 0.86)], { floor: false }), dark = (_: unknown, i: number) => i < 2 * sides && (i >> 1) % 2 === 1;
  const scrolls = [-1, 1].map((s) => scroll(north, east + s * 0.72, top - 0.85, 0.44, 0.74));
  return {
    light: [
      stack([round(FLOOR, r + 0.28), round(FLOOR + 0.3, r + 0.28), round(FLOOR + 0.55, r + 0.05)], { floor: false }),
      { points, triangles: triangles.filter((t, i) => !dark(t, i)) },
      block(top - 1.04, top - 0.4, 0.68, 0.7, north, east),
      ...scrolls.map((s) => s.roll),
      block(top - 0.39, top, 0.85, 0.98, north, east),
    ],
    dark: [{ points, triangles: triangles.filter(dark) }, ...scrolls.map((s) => s.hollows)],
  };
}
/** A roll that lies from south to north, half so long, and what its ends are hollowed out to, round an eye. */
function scroll(north: number, east: number, y: number, r: number, half: number): { roll: Solid; hollows: Solid } {
  const n = 8, points: Solid['points'] = [], roll: Solid['triangles'] = [], hollows: Solid['triangles'] = [];
  const ring = (z: number, out: number) => { for (const [u, v] of circle(out, n)) points.push([east + v, y + u, north + z]); };
  ring(-half, r); ring(half, r); ring(-half, r * 0.68); ring(half, r * 0.68);
  const eyes = [-1, 1].map((s) => points.push([east, y, north + s * (half - 0.2)]) - 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    roll.push([i, n + j, j], [i, n + i, n + j], [2 * n + i, i, j], [2 * n + i, j, 2 * n + j], [3 * n + j, n + j, n + i], [3 * n + j, n + i, 3 * n + i]);
    hollows.push([eyes[0], 2 * n + i, 2 * n + j], [eyes[1], 3 * n + j, 3 * n + i]);
  }
  return { roll: { points, triangles: roll }, hollows: { points, triangles: hollows } };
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
  const points = [place(0, ROOF - 1.65, 0.2), ...circle(0.58, 8).map(([u, v]) => place(v, ROOF - 1.65 + u, 0))];
  return [{ points, triangles: Array.from({ length: 8 }, (_, i): [number, number, number] => [0, 1 + (i + 1) % 8, 1 + i]) }];
}
/** What stands on the edge of the cornice: a row of small points. */
const crest = (place: (along: number, y: number, out: number) => [number, number, number]): Solid[] => {
  const y = ROOF, points = [place(0, y + 0.5, -0.3), place(-0.7, y, 0), place(0.7, y, 0), place(0.7, y, -0.5), place(-0.7, y, -0.5)];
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
  const part = partsAt(PLACE, EAST, UP, 5);
  const columns: Solid[] = [];
  for (let i = 0; i < LONG.count; i++) for (let j = 0; j < SHORT.count; j++) {
    if (i % (LONG.count - 1) && j % (SHORT.count - 1)) continue;
    columns.push(...column(LONG.half * (2 * i / (LONG.count - 1) - 1), SHORT.half * (2 * j / (SHORT.count - 1) - 1)));
  }
  const inner = [-1, 1].flatMap((s) => Array.from({ length: IONIC.count }, (_, i) => ionic(s * ROOM, CHAMBER.west + (CHAMBER.east - CHAMBER.west) * (i + 1) / (IONIC.count + 1))));
  const rim = (y: number, n: number, e: number): Level => ({ y, ring: box(n, e) }), jamb = ROOM - 0.75;
  /** On the north side (s: 1) or the south, from so far from the middle to so far. */
  const across = (s: number, low: number, high: number, from: number, to: number, e0: number, e1: number) => block(low, high, (to - from) / 2, (e1 - e0) / 2, s * (from + to) / 2, (e0 + e1) / 2);
  const both = (make: (s: number) => Solid[]) => [-1, 1].flatMap(make), last = LEVELS.length - 1;
  // The wall round the terrace, its courses told apart by the joints between them; the lawn lies a little lower than its edge.
  const edge = (y: number, out: number): Level => ({ y, ring: box(SIDE.north + out, SIDE.east + out) });
  const wall = [edge(-8, 0), ...[0.6, 1.3, 2, 2.7, 3.4].flatMap((y) => [edge(y - 0.05, 0), edge(y, -0.07), edge(y + 0.05, 0)]), edge(4.05, 0), edge(4.05, 0.12), edge(TERRACE, 0.12), edge(TERRACE, -0.7), edge(4.18, -0.7)];
  const pier = LOWER.to - 2.4, cheek = (low: number, high: number, from: number, to: number, out: number) => (s: number) => block(low, high, CHEEK.half + out, (to - from) / 2 + out, s * CHEEK.at, (from + to) / 2);
  // The lawn rises to the building, from its flat edge at the terrace's: from n0 to n1, of which n is where it rises, to m; the same to the east.
  const lawn = (n0: number, n1: number, n: [number, number], m: [number, number], e: [number, number], up: [number, number]) => stack([
    { y: 4.2, ring: [[n0, e[0]], [n0, e[1]], [n1, e[1]], [n1, e[0]]] }, { y: 4.23, ring: [[n[0], up[0] - 5.3], [n[0], up[1] + 4.5], [n[1], up[1] + 4.5], [n[1], up[0] - 5.3]] },
    { y: 5.2, ring: [[m[0], up[0]], [m[0], up[1]], [m[1], up[1]], [m[1], up[0]]] }], { floor: false });
  return [
    // The stairs' lower half reaches the plaza; the map has blocks of flats where that is.
    part(1, [
      stack(wall, { floor: false }), between(TERRACE - 0.5, LANDING, -14.1, 14.1, 20, LOWER.from),
      ...both((s) => [cheek(-3, 4.69, LOWER.from - 0.3, pier, 0)(s), cheek(4.7, 4.9, LOWER.from - 0.3, pier, 0.08)(s), cheek(-3, 4.92, pier, LOWER.to, 0.08)(s), cheek(4.93, 5.25, pier, LOWER.to, 0.18)(s), ...urn(s * CHEEK.at, LOWER.to - 1.2, 5.24)]),
    ], [204, 198, 186], [214, 208, 196], { far: [block(-8, TERRACE, SIDE.north, SIDE.east), ...both((s) => [cheek(-3, 4.9, LOWER.from, LOWER.to, 0)(s)])], clears: [[26, -28], [86, -28], [86, 28], [26, 28]] }),
    part(2, [
      block(TERRACE - 0.5, 6.13, 30.8, 20.2), block(TERRACE - 0.5, 6.92, 29.8, 19.1), block(TERRACE - 0.5, FLOOR, 28.8, 18.1),
      flight(FLOOR, LANDING + 0.02, UPPER.from, UPPER.to, STAIRS),
      // A sloping slab on each side of the upper stairs.
      ...both((s) => { const slab = (y: number, to: number): Level => ({ y, ring: box(0.9, (to - 17.5) / 2, s * 13, (to + 17.5) / 2) }); return [stack([slab(TERRACE - 0.5, 24.2), slab(LANDING + 0.3, 24.2), slab(FLOOR + 0.05, 18.2)])]; }),
      ...columns, ...both((s) => column(s * 3.2, HALL.east - 1.2)),
      // From the hall's ceiling down round it, up the outside to the colonnade's roof and the attic's: open below, for the hall is higher than the columns round it.
      stack([rim(CEILING + 0.4, HALL.north, HALL.east), rim(COLUMNS, HALL.north, HALL.east), rim(COLUMNS, 28.6, 18), rim(COLUMNS + 0.95, 28.6, 18), rim(COLUMNS + 1, 28.8, 18.2), rim(COLUMNS + 1.15, 28.8, 18.2), rim(COLUMNS + 1.2, 28.6, 18), rim(ROOF - 1, 28.6, 18), rim(ROOF - 0.8, 29.3, 18.7), rim(ROOF - 0.7, 29.9, 19.3), rim(ROOF, 29.9, 19.3),
        rim(ROOF, 23.7, 13.3), rim(ATTIC - 1, 23.7, 13.3), rim(ATTIC - 0.8, 24.1, 13.7), rim(ATTIC, 24.1, 13.7), rim(ATTIC, 22.9, 12.4), rim(ATTIC - 2.6, 22.9, 12.4)]),
      ...round({ north: 28.6, east: 18 }, { north: 12, east: 8 }, wreath), ...round({ north: 29.9, east: 19.3 }, { north: 36, east: 23 }, crest), ...round({ north: 23.7, east: 13.3 }, { north: 12, east: 7 }, garland),
      ...statue(),
      // A row of columns on each side of the statue's chamber, a pilaster at each end of it, and the beam on them.
      ...inner.flatMap((c) => c.light), ...both((s) => [
        ...[CHAMBER.west, CHAMBER.east - 0.4].map((e) => across(s, FLOOR, IONIC.top, jamb, 2 * ROOM - jamb, e, e + 0.4)), across(s, IONIC.top + 0.01, CEILING - 0.01, jamb, 2 * ROOM - jamb, CHAMBER.west, CHAMBER.east),
      ]),
    ], [255, 254, 250], [240, 237, 230], { far: [block(TERRACE - 0.5, FLOOR, 29.8, 19.1), block(FLOOR, COLUMNS, 26.4, 15.8), block(COLUMNS, ROOF, 29.2, 18.6), block(ROOF - 0.5, ATTIC, 24.1, 13.7)] }),
    // Darker, as it is in the shade of the colonnade: the sun never shines on its front, and nothing would show there.
    part(3, [
      between(FLOOR, CEILING - 0.01, -HALL.north, HALL.north, -HALL.east, CHAMBER.west),
      ...both((s) => [
        across(s, FLOOR, CEILING - 0.01, CHAMBER.north, HALL.north, CHAMBER.west, CHAMBER.east), across(s, FLOOR, CEILING - 0.01, jamb, HALL.north, CHAMBER.east, HALL.east),
      ]),
      ...inner.flatMap((c) => c.dark),
      between(COLUMNS + 0.01, CEILING - 0.01, -jamb, jamb, HALL.east - 2.5, HALL.east), // over the door
      block(CEILING, CEILING + 0.3, HALL.north, HALL.east),
    ], [158, 150, 136], [158, 150, 136], { far: [block(FLOOR, COLUMNS, HALL.north, HALL.east)] }),
    // The lower stairs and the plaza's steps, of a yellower stone.
    part(5, [flight(LANDING, PLAZA, LOWER.from, LOWER.to, STAIRS), ...LEVELS.slice(0, last).map(({ y, to }, i) => flight(y, LEVELS[i + 1].y, to, to + TREAD * Math.round((y - LEVELS[i + 1].y) / STEP), PLAZA_HALF)),
      between(-8, -7, -1, 1, 29, 31)], // its foot, in the ground: the lowest of a part is taken down that far
      [196, 176, 142], [232, 214, 182], { far: [stack([{ y: -3, ring: box(STAIRS, 3.6, 0, 32) }, { y: PLAZA, ring: box(STAIRS, 3.6, 0, 32) }, { y: LANDING, ring: box(STAIRS, 0.2, 0, 28.6) }])] }),
    // The plaza, of cobbles.
    part(6, LEVELS.map(({ y, to }, i) => between(y - 3, y, -PLAZA_HALF, PLAZA_HALF, i ? LEVELS[i - 1].to : LOWER.from, to)), [196, 176, 142], [190, 178, 154]),
    part(7, [
      ...both((s) => { const [near, rise, foot] = [14.1, 36, 30.8].map((n) => s * n), far = s * 38.7, two = (p: number, q: number): [number, number] => (s > 0 ? [p, q] : [q, p]); return [lawn(...two(near, far), two(near, rise), two(near, foot), [-28, 28], [-20.2, 20.2])]; }), lawn(-14.1, 14.1, [-14.1, 14.1], [-14.1, 14.1], [-28, -20], [-20.2, -20.1]),
      // The hedges beside the plaza.
      ...both((s) => LEVELS.slice(0, last).map(({ y, to }, i) => {
        const from = i ? LEVELS[i - 1].to : LOWER.to + 0.6, n = s * 15.7, e = (from + to) / 2, half = (to - from) / 2;
        return stack([{ y: y - 3, ring: box(0.95, half, n, e) }, { y: y + 0.55, ring: box(1.05, half, n, e) }, { y: y + 1, ring: box(0.6, half - 0.3, n, e) }], { floor: false });
      })),
    ], [70, 88, 50], [98, 112, 70], { far: both((s) => [block(TERRACE - 0.5, 4.8, 9.5, 23, s * 23.7)]) }),
    part(4, [-14.6, 0, 14.6].map((north) => stack([{ y: ATTIC - 2.8, ring: box(6.4, 10.4, north) }, { y: ATTIC - 2, ring: box(6.4, 10.4, north) }, { y: ATTIC - 0.6, ring: box(0.3, 10.2, north) }])), [150, 164, 160], [124, 146, 142]),
  ];
}
