// The Capitol by hand: the dome with its ring of columns, the drum over it and the lantern under the statue, the old
// building with a small dome on each side, the two wings, their porticoes and loggias, the stairs in front, and the terrace on
// the west with the great stairs down to the Mall. The city's own model has plain boxes for it. Its outline and heights
// are measured from the laser scan of 2014 (as scans/washington-bridges.json) and the city's photo of 2025; how many columns there are,
// how high, and the dome's sizes are as published (aoc.gov: the dome by the numbers, the Senate and House wings).
import type { CityPart } from './cityTiles.ts';
import { between, block, flight, partsAt } from './handmade.ts';
import { box, circle, stack, type Level } from './rings.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';
import type { Levelled } from './terrain.ts';
import { moved, turned, wall, type Row } from './walls.ts';

/** What stands for it in the city's model, twice. */
export const CAPITOL_LOTS = [78583, 78694] as const;
/** Heights here are from the sea, m, and places from its middle, as in the scan. They are counted from the lowest ground there is to it (lincolnMemorial.ts): the paving at the foot of the great stairs, so far west of the middle and so high. */
const WEST = 92, FOOT = 13.2, LAT = 38.889821, LON = -77.009069, PLACE: GeoPoint = { lat: LAT, lon: LON - WEST / 86640, elevation: 0 };
const level = (east: number, north: number, height: number, radius: number, blend: number): Levelled => ({ lat: LAT + north / 110990, lon: LON + east / 86640, height, radius, blend });
/** Level ground at the feet of the stairs and under the landing, which the terrain's own grid smears out over them. */
export const CAPITOL_GROUND: readonly Levelled[] = [level(-WEST, 0, FOOT, 11, 8), ...[-31, -20, -7, 7, 20, 31].map((n) => level(Math.abs(n) > 9 ? -72 : -69, n, 17, 8, 4)), level(50, 0, 26.9, 14, 8), ...[-1, 1].map((s) => level(60, s * 88.7, 25.8, 17, 10))];

/** The main floor, the columns' tops, the cornice, the balustrade's top. */
const FLOOR = 33.3, COLUMNS = 43.2, CORNICE = 46.2, RAIL = 47.9;
/** The middle of a wing, m north. */
const WING = 88.75;
/** The dome's middle, m east. */
const DOME = 0.6;
const BASEMENT: Row = { sill: 28.4, top: 31.2, width: 1.4 }, MAIN: Row = { sill: 34.4, top: 38.3, width: 1.5 }, UPPER: Row = { sill: 40.1, top: 42, width: 1.4 };

const both = (solids: readonly Solid[]): Solid[] => solids.flatMap((s) => [s, { points: s.points.map(([x, y, z]): [number, number, number] => [x, y, -z]), triangles: s.triangles.map(([a, b, c]): [number, number, number] => [a, c, b]) }]);
/** Each part ends a hair below what is over it, or it would be hollow (lincolnMemorial.ts). */
const column = (north: number, east: number, [sides, capital]: readonly [number, boolean] = SIDE): Solid => stack([[FLOOR, 0.62], ...(capital ? [[COLUMNS - 1.2, 0.5]] : []), [COLUMNS - 0.01, capital ? 0.78 : 0.55]].map(([y, r]) => ({ y, ring: circle(r, sides, north, east) })), { floor: false });
/** How round, and whether with a capital: those under a gable, the other ones in front, and those behind them. */
const FRONT = [8, true] as const, SIDE = [5, true] as const, BEHIND = [4, false] as const;
const row = (n: number, at: (share: number) => [number, number], kind?: readonly [number, boolean]) => Array.from({ length: n }, (_, i) => column(...at(i / (n - 1)), kind));

type Sides = [south: number, north: number, west: number, east: number];
const rect = ([n0, n1, e0, e1]: Sides, y: number, out: number): Level => ({ y, ring: box((n1 - n0) / 2 + out, (e1 - e0) / 2 + out, (n0 + n1) / 2, (e0 + e1) / 2) });
/** What lies on walls or columns: the entablature, its cornice, and the balustrade round the roof. floor: seen from below, on columns; on: what is over it. */
const over = (sides: Sides, on: readonly Level[] = [], floor = false) => stack([rect(sides, COLUMNS, 0.3), rect(sides, 45, 0.3), rect(sides, 45.8, 1.1), rect(sides, CORNICE, 1.1), rect(sides, CORNICE, 0.2), rect(sides, RAIL, 0.2), rect(sides, RAIL, -0.35), rect(sides, 46.8, -0.35), ...on], { floor });
/** A portico's, with a gable over it that faces east and runs back into the roof. */
const gable = (sides: Sides, top: number) => { const [n0, n1, e0, e1] = sides; return stack([rect(sides, COLUMNS, 0.2), rect(sides, 45, 0.2), rect(sides, 45.8, 1), rect(sides, CORNICE, 1), { y: top, ring: box(0.02, (e1 - e0) / 2 + 1, (n0 + n1) / 2, (e0 + e1) / 2) }]); };
/** The field of a gable, in its shade. */
const field = ([n0, n1, , e1]: Sides, top: number): Solid => ({ points: [[e1 + 1.2, CORNICE + 0.35, n0 + 1.4], [e1 + 1.2, CORNICE + 0.35, n1 - 1.4], [e1 + 1.2, top - 0.6, (n0 + n1) / 2]], triangles: [[0, 1, 2]] });
/** Out of sight on top of the walls: what is under it is solid, also under a gable's or a cornice's lower side, which would make it hollow (citySolids.ts). */
const lid = ([n0, n1, e0, e1]: Sides): Solid => ({ points: [[e0, COLUMNS - 0.02, n0], [e1, COLUMNS - 0.02, n0], [e1, COLUMNS - 0.02, n1], [e0, COLUMNS - 0.02, n1]], triangles: [[0, 1, 2], [0, 2, 3]] });
/** The basement under walls or columns, up to the main floor, a course standing out at its top. */
const base = (sides: Sides, out = 0.4) => stack([rect(sides, FOOT - 4, out), rect(sides, FLOOR - 0.4, out), rect(sides, FLOOR - 0.4, out + 0.25), rect(sides, FLOOR, out + 0.25)], { floor: false });

export function capitol(): CityPart[] {
  const part = partsAt(PLACE, WEST, -FOOT, 5), light: Solid[] = [], dark: Solid[] = [], shade: Solid[] = [];
  /** Walls with their windows, along these corners, for both halves; in the shade of columns: of the darker stone. */
  const walls = (to: Solid[], corners: readonly [north: number, east: number][], bays: readonly number[]) => bays.forEach((n, i) => {
    const made = wall(corners[i], corners[i + 1], FLOOR, COLUMNS + 0.01, n, to === shade ? [MAIN] : [MAIN, UPPER]);
    to.push(...both(made.wall));
    dark.push(...both(made.panes));
  });
  const wing: Sides = [66.5, 111, -37, 35], old: Sides = [25.5, 54.5, -18.6, 30], link: Sides = [54.5, 66.5, -8.6, 24], centre: Sides = [-26, 26, -40.6, 28];
  const basements = (corners: readonly [number, number][], bays: readonly number[]) => bays.forEach((n, i) => { if (n) dark.push(...both(wall(corners[i], corners[i + 1], 26, FLOOR - 0.5, n, [BASEMENT], 0.6).panes)); });

  // The wings, each with a colonnade along its east front, eight of it under a gable, and a loggia on the west and at its outer end.
  const [n0, n1, e0, e1] = wing, front: Sides = [n0, n1, e1, 41], porch: Sides = [WING - 12.3, WING + 12.3, e1, 44], end: Sides = [n1, 114.8, -18.6, 20], west: Sides = [71.4, 105.6, -40, e0];
  walls(light, [[n0, link[3]], [n0, e1]], [2]);
  walls(shade, [[n0, e1], [n1, e1]], [11]);
  walls(light, [[n1, e1], [n1, end[3]]], [4]);
  walls(shade, [[n1, end[3]], [n1, end[2]]], [9]);
  walls(light, [[n1, end[2]], [n1, e0]], [5]);
  walls(light, [[n1, e0], [west[1], e0]], [1]);
  walls(shade, [[west[1], e0], [west[0], e0]], [9]);
  walls(light, [[west[0], e0], [n0, e0], [n0, link[2]]], [1, 7]);
  light.push(...both([
    ...[wing, front, porch, end, west].map((s) => base(s)),
    over([n0, n1, e0, e1 - 0.4], [rect(wing, 47.3, -3), { y: 50.1, ring: box(1, 24, WING, -1) }]), over(front, [], true), over(end, [], true), over(west, [], true), gable([porch[0], porch[1], 28, porch[3]], 49.6),
    ...row(8, (t) => [porch[0] + 0.9 + t * (porch[1] - porch[0] - 1.8), porch[3] - 0.8], FRONT), ...row(4, (t) => [n0 + 0.9 + t * 7.6, 40.2]), ...row(4, (t) => [n1 - 0.9 - t * 7.6, 40.2]),
    ...row(4, (t) => [porch[0] + 0.9 + t * (porch[1] - porch[0] - 1.8), 40.2], BEHIND),
    ...row(10, (t) => [end[1] - 0.8, end[2] + 0.9 + t * (end[3] - end[2] - 1.8)]), ...row(10, (t) => [west[0] + 0.9 + t * (west[1] - west[0] - 1.8), west[2] + 0.8]),
  ]));
  basements([[n0, e1 + 6], [n1, e1 + 6], [n1, end[3]]], [0, 5]);
  basements([[end[1], end[3]], [end[1], end[2]]], [9]);
  basements([[n1, end[2]], [n1, e0]], [5]);
  basements([[west[1], west[2]], [west[0], west[2]]], [9]);
  basements([[n0, e0], [n0, link[2]]], [7]);

  // The old building: a small dome on each half, and what joins it to the wings.
  walls(light, [[link[0], link[3]], [link[1], link[3]]], [3]);
  walls(light, [[link[1], link[2]], [link[0], link[2]]], [3]);
  walls(light, [[centre[1], centre[3]], [centre[1], old[3]], [old[1], old[3]], [old[1], link[3]]], [0, 7, 1]);
  walls(light, [[old[1], link[2]], [old[1], old[2]], [centre[1], old[2]], [centre[1], centre[2]], [16, centre[2]]], [2, 7, 5, 2]);
  light.push(...both([
    base(old), base(link), over(old), over(link),
    stack([[46.7, 9.6], [49.2, 9.6], [50.1, 6.6], [50.7, 3.5], [50.7, 2.9], [53, 2.9], [53.1, 3.3], [54.2, 0.4]].map(([y, r]) => ({ y, ring: circle(r, 12, 39, DOME) })), { floor: false }),
  ]));
  basements([[centre[1], old[3]], [old[1], old[3]]], [7]);
  basements([[old[1], old[2]], [centre[1], old[2]], [centre[1], centre[2]], [16, centre[2]]], [7, 5, 2]);

  // Its middle: the columns along the east front with the gable over eight of them, and the ten on the west.
  const face: Sides = [-25.6, 25.6, 28, 34], middle: Sides = [-12.3, 12.3, 28, 37.2], mall: Sides = [-16, 16, -44, centre[2]];
  walls(shade, [[0, centre[3]], [centre[1], centre[3]]], [6]);
  walls(shade, [[mall[1], centre[2]], [0, centre[2]]], [4]);
  light.push(
    ...[centre, face, middle, mall].map((s) => base(s)), over(centre), over(face, [], true), over(mall, [], true), gable([middle[0], middle[1], 20, middle[3]], 50.7),
    ...row(8, (t) => [23 * t - 11.5, middle[3] - 0.8], FRONT), ...row(8, (t) => [23 * t - 11.5, 33.2], BEHIND), ...both(row(4, (t) => [24.7 - t * 9.3, 33.2])),
    ...both([0.9, 2.7, 7.4, 9.2, 13.4].map((n) => column(n + 1.6, mall[2] + 0.8))),
  );
  basements([[mall[1], mall[2]], [0, mall[2]]], [4]);

  light.push(lid(centre), ...both([lid(wing), lid([link[0], link[1] + 1, link[2], link[3]])]));
  shade.push(field(middle, 50.7), ...both([field(porch, 49.6)]));

  dome(light, dark, shade);
  // Freedom, of bronze, on her globe: 5.94 m.
  const freedom = stack([[108.6, 0.9], [111.4, 0.72], [112.9, 0.8], [113.4, 0.32], [114, 0.42], [114.6, 0.12]].map(([y, r]) => ({ y, ring: circle(r, 6, 0, DOME) })), { floor: false });

  const low = FOOT - 4, far = [...both([block(low, 47, 22.2, 38.5, WING, 1), block(low, 47, 12.3, 3, WING, 41), stack([[46, 9.5], [49.2, 9.5], [54, 1]].map(([y, r]) => ({ y, ring: circle(r, 5, 39, DOME) })), { floor: false })]),
    block(low, 47, 66.5, 16.3, 0, 7.7), block(low, 47.5, 54.5, 24.3, 0, 5.7), block(low, 47.5, 26, 38.8, 0, -4.8),
    stack([[46, 21], [54, 20], [54, 18.6], [66, 19], [67.6, 16], [75.9, 16], [84, 12.6], [91, 7], [94, 4.4], [104, 3.4], [108.6, 1]].map(([y, r]) => ({ y, ring: circle(r, 8, 0, DOME) })), { floor: false })];
  const marble: Colour = [255, 253, 248], speck = [block(40, 41, 0.5, 0.5)];
  return [
    part(1, light, marble, [236, 238, 234], { far, clears: [[-104, -132], [190, -132], [190, 132], [-104, 132]] }),
    part(2, dark, [62, 68, 76], [62, 68, 76], { far: speck }),
    part(3, shade, [204, 200, 192], [204, 200, 192], { far: speck }),
    part(4, [freedom], [84, 92, 84], [84, 92, 84], { far: [block(108.6, 114.4, 0.6, 0.6, 0, DOME)] }),
    ...terrace(part),
  ];
}
type Colour = [number, number, number];

/** Each a height and how far out from the dome's middle. */
const rounds = (levels: readonly (readonly [number, number])[], n: number) => stack(levels.map(([y, r]) => ({ y, ring: circle(r, n, 0, DOME) })), { floor: false });
/** So many windows round a drum of as many sides, a little proud of it. */
function ports(r: number, n: number, sill: number, top: number, half: number): Solid {
  const points: Solid['points'] = [], triangles: Solid['triangles'] = [];
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) / n * 2 * Math.PI, out = r * Math.cos(Math.PI / n) + 0.2, from = points.length;
    for (const [s, y] of [[-1, sill], [1, sill], [1, top], [-1, top]]) points.push([DOME + out * Math.cos(a) - s * half * Math.sin(a), y, out * Math.sin(a) + s * half * Math.cos(a)]);
    triangles.push([from, from + 1, from + 2], [from, from + 2, from + 3]);
  }
  return { points, triangles };
}
/** 41 m across at its foot, 36 columns round the first drum, a second drum, the shell, and twelve columns round the lantern. */
function dome(light: Solid[], dark: Solid[], shade: Solid[]) {
  const ring = (n: number, r: number, low: number, high: number, thick: number, sides: number) => Array.from({ length: n }, (_, i) => {
    const a = i / n * 2 * Math.PI, at = [r * Math.sin(a), DOME + r * Math.cos(a)] as const;
    return stack([[low, thick], [high - 0.01, thick * 0.9]].map(([y, t]) => ({ y, ring: circle(t, sides, ...at) })), { floor: false });
  });
  light.push(
    rounds([[46, 21.6], [52.6, 21.6], [54, 19.8], [55.8, 19.4]], 20),
    ...ring(36, 18.4, 55.8, 64, 0.48, 5),
    rounds([[64, 15.8], [64, 19], [65.6, 19.9], [66.1, 19.9], [66.1, 18.4], [67.6, 18.4], [66.5, 16.1], [75, 15.5], [75.5, 16.8], [76, 16.8], [76, 15.3], [78.2, 15.3],
      // The shell, its ribs left out.
      [80.4, 13.9], [83.4, 12.8], [86.4, 11], [88.6, 9.1], [90.4, 7.2], [91.9, 5.2]], 36),
    rounds([[91.5, 5.2], [93.3, 5.6], [95, 5.6], [95, 4.4], [96.2, 4.2]], 12),
    ...ring(12, 3.4, 96.2, 102, 0.34, 4),
    rounds([[102, 2.2], [102, 3.7], [102.9, 4], [103.1, 3.2], [104.5, 2.4], [105.4, 1.6], [108.4, 1.1]], 12),
  );
  shade.push(rounds([[55.7, 16], [63.99, 16]], 36), rounds([[96, 2.3], [101.99, 2.3]], 12));
  dark.push(ports(16, 36, 57.2, 62.4, 0.62), ports(15.5, 36, 70.5, 74.2, 0.6), ports(2.3, 6, 97, 101, 0.4));
}

/** Round the west side and both ends, the great stairs in two flights down from it on each side of the fountain, and the stairs up to the three porticoes. */
function terrace(part: ReturnType<typeof partsAt>): CityPart[] {
  const DECK = 26.6, LANDING = 18.2, stairs = { from: 18.5, to: 35 }, middle = (stairs.from + stairs.to) / 2, half = (stairs.to - stairs.from) / 2;
  const deep = FOOT - 4;
  /** A wall along the edge, as high as one leans on. */
  const rail = (n0: number, n1: number, e0: number, e1: number, foot = DECK) => between(foot - 1, foot + 1, n0, n1, e0, e1);
  // The landing round the fountain is hollowed out in a half circle.
  const arc = Array.from({ length: 7 }, (_, i): [number, number] => { const a = i / 6 * Math.PI / 2; return [10.5 * Math.sin(a), -91 + 10.5 * Math.cos(a)]; });
  const corner: [number, number][] = [[stairs.from, -80.5], [stairs.from, -91], ...arc.reverse()];
  const stone = [
    ...both([
      between(deep, DECK, 0, 67, -56, -8), between(deep, DECK, stairs.to, 60, -70.5, -56), between(deep, DECK, 67, 120, -46, 30), between(deep, 25.2, 60, 130, -56, 26),
      between(deep, DECK, stairs.from, stairs.to, -69, -56), between(deep, DECK, 0, stairs.from, -73.5, -56),
      between(deep, LANDING, 0, stairs.from, -80.5, -73.5), between(deep, LANDING, stairs.from, stairs.to, -91, -80), stack([deep, LANDING].map((y) => ({ y, ring: corner })), { floor: false }),
      // Beside the great stairs.
      ...[stairs.from - 0.5, stairs.to + 0.5].flatMap((n) => [between(deep, DECK + 0.9, n - 0.6, n + 0.6, -75, -69), between(deep, 22.6, n - 0.6, n + 0.6, -82, -75), between(deep, LANDING + 0.9, n - 0.6, n + 0.6, -94, -82), between(deep, 16, n - 0.6, n + 0.6, -100, -94)]),
      rail(0, stairs.from - 1, -73.5, -73), rail(stairs.to + 1, 60, -70.5, -70), rail(59.5, 60, -70, -56), rail(60, 130, -56, -55.5, 25.2), rail(129.5, 130, -55.5, 26, 25.2), rail(60, 120, -46, -45.5), rail(119.5, 120, -45.5, 26),
    ]),
  ];
  const west = both([flight(DECK, LANDING, 69, 82, half, 0.45), flight(LANDING, 13.4, 91, 100, half, 0.45)].map((f) => moved(turned(f), middle, 0)));
  // Up to the main floor on the east, a block on each side of them.
  const cheeks = (north: number, wide: number, from: number, to: number, end: number) => [-1, 1].flatMap((s) => [between(FOOT, FLOOR, north + s * wide - 1.6, north + s * wide + 1.6, from, to), between(FOOT, 30.8, north + s * wide - 1.6, north + s * wide + 1.6, to, end)]);
  const east = [flight(FLOOR, 26.9, 37.6, 52, 9.3, 0.45), ...cheeks(0, 10.8, 37, 43.5, 49), ...both([moved(flight(FLOOR, 25.8, 44.4, 63, 9, 0.45), WING, 0), ...cheeks(WING, 10.6, 44, 50.5, 56)])];
  return [
    part(5, stone, [212, 208, 198], [206, 203, 194], { far: [between(deep, DECK, -60, 60, -71, -30), between(deep, 25.6, -130, 130, -56, 26), between(deep, LANDING, -stairs.to, stairs.to, -91, -71)] }),
    part(6, [...west, ...east], [214, 210, 200], [232, 229, 221], { far: [WING, 0, -WING].map((n) => block(FOOT - 4, 30, 9.3, 6, n, n ? 50 : 42)) }),
  ];
}
