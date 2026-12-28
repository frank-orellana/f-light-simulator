// The White House by hand: the house with its two porticoes, the bow on the south with the curved stairs and the Truman
// Balcony, the balustrade with the third floor behind it, and the low colonnades to the West Wing with the Oval Office and to
// the East Wing. The city's own model has plain boxes for it. Its outline and heights are measured from the laser
// scan of 2014 (as scans/washington-bridges.json); its sizes, how many columns and windows there are and what is over
// them are as published (whitehousehistory.org, "White House Dimensions"; whitehouse.gov, "Renovations"; Wikipedia). The East Wing was
// taken down in October 2025: it stands here as it does on the photo of the ground, which is older.
import type { CityPart } from './cityTiles.ts';
import { between, block, partsAt } from './handmade.ts';
import { box, circle, stack, type Level, type Ring } from './rings.ts';
import type { Solid } from './solid.ts';
import { course, sheet, wall, type Row } from './walls.ts';

/** What stands for it in the city's model, twice. */
export const WHITE_HOUSE_LOTS = [73024, 73025] as const;
/** Heights here are from the sea, m, and places from its middle, as in the scan. They are counted from the lawn in front of the bow, so far south of the middle and so high. */
const LAT = 38.897634, LON = -77.036658, LAWN = -20, FOOT = 16.4;
/** The walls of the house, and its middle, m east. */
const S = -8.95, N = 17.15, W = -17.35, E = 33.85, MIDDLE = 8.25;
/** The state floor, the columns' tops, the cornice, the balustrade's top. */
const FLOOR = 20.3, COLUMNS = 30.2, CORNICE = 32.6, RAIL = 34.4;
/** The middle of the bow's rounds, m north. */
const BOW = -6.8;
const DEEP = FOOT - 5;
const GROUND: Row = { sill: 17.4, top: 19.2, width: 1.3 }, STATE: Row = { sill: 21.3, top: 24.7, width: 1.4 }, SECOND: Row = { sill: 26.6, top: 28.9, width: 1.4 };

type Place = [north: number, east: number];
/** On a round of the bow, so far from due south, going east. */
const round = (r: number, angle: number): Place => [BOW - r * Math.cos(angle), MIDDLE + r * Math.sin(angle)];
/** Its corners between the south wall and the south wall again. */
const bow = (r: number, pieces: number) => { const end = Math.acos((BOW - S) / r); return Array.from({ length: pieces + 1 }, (_, i) => round(r, end * (2 * i / pieces - 1))); };
/** The angles its six columns stand at. */
const SIX = [-65, -39, -13, 13, 39, 65].map((a) => a / 180 * Math.PI);
/** Half the north portico's width, and its front, m north. */
const PORCH = 7.35, FRONT = 30.1;

/** Each part ends a hair below what is over it, or it would be hollow (lincolnMemorial.ts). */
const column = (north: number, east: number, low: number, high: number, r: number, sides: number): Solid => stack([[low, r * 1.25], [low + 0.35, r * 1.25], [low + 0.35, r], [high - r, r * 0.86], [high - r * 0.8, r * 1.3], [high - 0.01, r * 1.3]].map(([y, q]) => ({ y, ring: circle(q, sides, north, east) })), { floor: false });
const post = (north: number, east: number, low: number, high: number, r: number): Solid => stack([[low, r], [high - 0.01, r]].map(([y, q]) => ({ y, ring: circle(q, 6, north, east) })), { floor: false });
type Sides = [south: number, north: number, west: number, east: number];
const rect = ([n0, n1, e0, e1]: Sides, y: number, out = 0): Level => ({ y, ring: box((n1 - n0) / 2 + out, (e1 - e0) / 2 + out, (n0 + n1) / 2, (e0 + e1) / 2) });
const rise = (levels: readonly Level[]) => stack(levels, { floor: false });

/** Boxes stood against a wall, as many as given places along it, m: pilasters and window hoods. ridge: with a gable so much higher. */
function against(from: Place, to: Place, at: readonly number[], low: number, high: number, width: number, out: number, ridge = 0): Solid {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]), n = (to[0] - from[0]) / length, e = (to[1] - from[1]) / length;
  const points: Solid['points'] = [], triangles: Solid['triangles'] = [];
  for (const u of at) {
    const k = points.length, put = (s: number, y: number, o: number) => points.push([from[1] + e * (u + s) + n * o, y, from[0] + n * (u + s) - e * o]);
    for (const o of [0, out]) { put(-width / 2, low, o); put(width / 2, low, o); put(width / 2, high, o); put(0, high + ridge, o); put(-width / 2, high, o); }
    const quad = (a: number, b: number, c: number, d: number) => triangles.push([k + a, k + b, k + c], [k + a, k + c, k + d]);
    quad(5, 6, 7, 9); triangles.push([k + 9, k + 7, k + 8]);
    quad(0, 5, 9, 4); quad(6, 1, 2, 7); quad(0, 1, 6, 5); quad(9, 8, 3, 4); quad(8, 7, 2, 3);
  }
  return { points, triangles };
}
const middles = (from: Place, to: Place, bays: number) => Array.from({ length: bays }, (_, i) => (i + 0.5) / bays * Math.hypot(to[0] - from[0], to[1] - from[1]));

export function whiteHouse(): CityPart[] {
  const part = partsAt({ lat: LAT + LAWN / 110990, lon: LON + MIDDLE / 86640, elevation: 0 }, -MIDDLE, -FOOT, 5);
  const shift = (solids: readonly Solid[]) => solids.map((s): Solid => ({ points: s.points.map(([x, y, z]) => [x, y, z - LAWN]), triangles: s.triangles }));
  const light: Solid[] = [], dark: Solid[] = [], shade: Solid[] = [], roofs: Solid[] = [];
  /** A wall with its windows; hoods over the state floor's: every other one a gable. */
  const walls = (to: Solid[], from: Place, end: Place, bays: number, rows: readonly Row[], { hoods = false, low = DEEP, high = COLUMNS + 0.01, out = 0 } = {}) => {
    const made = wall(from, end, low, high, bays, rows, out);
    to.push(...made.wall);
    dark.push(...made.panes);
    const at = hoods ? middles(from, end, bays) : [];
    for (const odd of [0, 1]) to.push(against(from, end, at.filter((_, i) => i % 2 === odd), STATE.top + 0.35, STATE.top + 0.6, STATE.width + 0.8, 0.35, odd ? 0.15 : 0.5));
    if (hoods) to.push(against(from, end, at, SECOND.top + 0.25, SECOND.top + 0.45, STATE.width + 0.5, 0.25));
  };
  const pilasters = (from: Place, end: Place, bays: number) => {
    const length = Math.hypot(end[0] - from[0], end[1] - from[1]), at = Array.from({ length: bays + 1 }, (_, i) => Math.min(length - 0.45, Math.max(0.45, i / bays * length)));
    light.push(against(from, end, at, FLOOR, COLUMNS - 0.5, 0.8, 0.22), against(from, end, at, COLUMNS - 0.5, COLUMNS, 1.1, 0.34));
  };

  // The house: eleven windows wide on both fronts, three of them in the bow and behind the north portico.
  const half = bow(9, 12)[12][1] - MIDDLE, inner = bow(5.7, 5), west: Place = [S, MIDDLE - half], east: Place = [S, MIDDLE + half];
  for (const [a, b] of [[[S, W], west], [east, [S, E]]] as [Place, Place][]) {
    walls(light, a, b, 4, [GROUND, STATE, SECOND], { hoods: true });
    pilasters(a, b, 4);
    light.push(course([a, b], [[0, FLOOR - 0.4], [0.3, FLOOR - 0.4], [0.3, FLOOR], [0, FLOOR]], true));
  }
  for (const [a, b] of [[[S, E], [N, E]], [[N, W], [S, W]]] as [Place, Place][]) {
    walls(light, a, b, 5, [STATE, SECOND], { hoods: true });
    pilasters(a, b, 5);
  }
  for (const [a, b] of [[[N, E], [N, MIDDLE + PORCH]], [[N, MIDDLE - PORCH], [N, W]]] as [Place, Place][]) walls(light, a, b, 4, [STATE, SECOND], { hoods: true });
  walls(shade, [N, MIDDLE + PORCH], [N, MIDDLE - PORCH], 3, [{ ...STATE, sill: FLOOR + 0.3 }, SECOND]);
  shade.push(wall([S, west[1]], [S, inner[0][1]], FLOOR - 0.5, COLUMNS, 0, []).wall[0], wall([S, inner[5][1]], [S, east[1]], FLOOR - 0.5, COLUMNS, 0, []).wall[0]);
  inner.slice(1).forEach((p, i) => walls(shade, inner[i], p, i % 4 ? 1 : 0, [{ ...STATE, sill: FLOOR + 0.2 }, { ...SECOND, sill: 26.5 }], { low: FLOOR - 0.5 }));

  // One entablature round all of it, and the balustrade, which leaves out the portico's gable.
  const outline: Place[] = [[S, W], ...bow(9, 12), [S, E], [N, E], [N, MIDDLE + PORCH], [FRONT, MIDDLE + PORCH], [FRONT, MIDDLE - PORCH], [N, MIDDLE - PORCH], [N, W]];
  const body: Sides = [S, N, W, E], porch: Sides = [N, FRONT, MIDDLE - PORCH, MIDDLE + PORCH];
  const railed: Place[] = [[N, MIDDLE - PORCH - 1.1], [N, W], [S, W], ...bow(9, 12), [S, E], [N, E], [N, MIDDLE + PORCH + 1.1]];
  light.push(
    course(outline, [[0, COLUMNS], [0.15, COLUMNS], [0.15, 31.5], [0.9, 31.9], [0.9, CORNICE], [-0.4, CORNICE]]),
    course(railed, [[0.15, CORNICE - 0.02], [0.15, CORNICE + 0.35], [0.05, CORNICE + 0.35], [0.05, RAIL - 0.25], [0.15, RAIL - 0.25], [0.15, RAIL], [-0.3, RAIL], [-0.3, CORNICE]], true),
    sheet(rect(porch, 0).ring, COLUMNS, true), sheet(bow(9, 12), COLUMNS, true),
    // Out of sight: what is under it is solid (capitol.ts).
    sheet(rect(body, 0).ring, COLUMNS - 0.02), sheet(inner, COLUMNS - 0.02),
  );
  // Its piers, over the pilasters.
  for (const [from, to, n] of [[[S, W], west, 5], [east, [S, E], 5], [[S, E], [N, E], 6], [[N, E], [N, MIDDLE + PORCH + 1.1], 5], [[N, MIDDLE - PORCH - 1.1], [N, W], 5], [[N, W], [S, W], 6]] as [Place, Place, number][]) {
    for (let i = 0; i < n; i++) { const t = i / (n - 1) * 0.96 + 0.02; light.push(block(CORNICE, RAIL + 0.12, 0.38, 0.38, from[0] + (to[0] - from[0]) * t + (from[0] === to[0] ? (from[0] === S ? 0.1 : -0.1) : 0), from[1] + (to[1] - from[1]) * t + (from[1] === to[1] ? (from[1] === W ? 0.1 : -0.1) : 0))); }
  }
  roofs.push(sheet(rect(body, 0).ring, CORNICE), sheet(bow(9, 12), CORNICE), sheet(bow(9, 12), CORNICE - 0.1, true));

  // The third floor behind it with the sunroom over the bow, the roof deck, and eight chimneys.
  const third: Sides = [-5, 15, -15, 31.5], sun: Ring = [[-5, MIDDLE - 4.7], [-11.5, MIDDLE - 4.7], [-13.3, MIDDLE - 2], [-13.3, MIDDLE + 2], [-11.5, MIDDLE + 4.7], [-5, MIDDLE + 4.7]];
  const attic: Row = { sill: 33.3, top: 34.8, width: 1.1 }, edge = rect(third, 0).ring;
  edge.forEach((p, i) => walls(light, p, edge[(i + 1) % 4], i % 2 ? 7 : 16, [attic], { low: CORNICE - 0.1, high: 35.3 }));
  sun.slice(1).forEach((p, i) => walls(light, sun[i], p, [2, 1, 2, 1, 2][i], [{ sill: 33.3, top: 35.4, width: 1.5 }], { low: CORNICE - 0.1, high: 36 }));
  roofs.push(
    rise([rect(third, 35.3), rect(third, 35.3, 0.35), rect(third, 35.6, 0.35), rect(third, 35.95, -4)]),
    rise([{ y: 36, ring: sun }, { y: 36.4, ring: sun }]),
    rise([rect([1, 8, -8.5, 26], 35.6), rect([1, 8, -8.5, 26], 37.1)]),
  );
  for (const [n, e] of [[12.3, -5], [12.3, 20.8], [10.4, 0], [10.4, 16], [-2, -4.7], [-2, 3], [-2, 12.3], [-2, 20.3]]) light.push(rise([rect([n - 0.9, n + 0.9, e - 0.75, e + 0.75], 35.4), rect([n - 0.9, n + 0.9, e - 0.75, e + 0.75], 37.9), rect([n - 0.9, n + 0.9, e - 0.75, e + 0.75], 37.9, 0.15), rect([n - 0.9, n + 0.9, e - 0.75, e + 0.75], 38.2, 0.15)]));

  // The north portico: four columns in front and two more on each side, a gable, and the steps up to the door from the drive under it.
  const north: Sides = [13, FRONT, MIDDLE - PORCH, MIDDLE + PORCH];
  light.push(
    ...[-6.7, -2.4, 2.4, 6.7].map((e) => [29.45, e]).concat([-6.7, 6.7].flatMap((e) => [[25.4, e], [21.3, e]])).flatMap(([n, e]) => [block(DEEP, FLOOR, 0.8, 0.8, n, MIDDLE + e), column(n, MIDDLE + e, FLOOR, COLUMNS, 0.55, 12)]),
    rise([rect(north, CORNICE, 0.9), { y: 35.7, ring: box((FRONT - 13) / 2 + 0.9, 0.02, (13 + FRONT) / 2, MIDDLE) }]),
    ...[0, 1, 2, 3, 4, 5].map((i) => between(DEEP, FLOOR - 0.19 * i, N, 22.4 + 0.35 * i, MIDDLE - 5.6, MIDDLE + 5.6)),
  );
  shade.push({ points: [[MIDDLE + 6.6, CORNICE + 0.3, FRONT + 1.1], [MIDDLE - 6.6, CORNICE + 0.3, FRONT + 1.1], [MIDDLE, 35.7 - 0.45, FRONT + 1.1]], triangles: [[0, 1, 2]] });

  // The bow: arches on the lawn, six columns over them, the Truman Balcony behind these, and stairs up on both sides.
  const foot: Place[] = [west, ...SIX.map((a) => round(8.95, a)), east];
  foot.slice(1).forEach((p, i) => walls(light, foot[i], p, i && i < 6 ? 1 : 0, [{ sill: 16.7, top: 19.2, width: 2.2 }], { high: FLOOR }));
  light.push(
    sheet(foot, FLOOR), course(foot, [[0, FLOOR - 0.4], [0.25, FLOOR - 0.4], [0.25, FLOOR], [0, FLOOR]], true),
    ...SIX.map((a) => column(...round(8.35, a), FLOOR, COLUMNS, 0.52, 12)),
    course(bow(7.85, 12), [[-2.4, 26.05], [0, 26.05], [0, 27.3], [-0.12, 27.3], [-0.12, 26.35], [-2.4, 26.35]], true),
  );
  const steps = 18, from = 66 / 180 * Math.PI, to = 16 / 180 * Math.PI;
  for (const s of [-1, 1]) for (let i = 0; i <= steps; i++) {
    const a = i ? from + (to - from) * (i - 1) / steps : Math.acos((BOW - S) / 9.2), b = from + (to - from) * i / steps, y = FLOOR - (FLOOR - FOOT) * i / (steps + 1);
    const ring = [round(8.9, s * a), round(8.9, s * b), round(11, s * b), round(11, s * a)];
    if (s < 0) ring.reverse();
    light.push(rise([DEEP, y].map((h) => ({ y: h, ring }))));
  }

  wings(light, dark, shade, roofs);
  const white: Colour = [252, 251, 247], speck = shift([block(22, 23, 0.5, 0.5, 0, MIDDLE)]);
  const far = [
    block(DEEP, 33.6, (N - S) / 2, (E - W) / 2, (N + S) / 2, MIDDLE), between(33, 36, -5, 15, -15, 31.5), rise([{ y: DEEP, ring: [...bow(9, 5)] }, { y: 33.6, ring: [...bow(9, 5)] }]),
    rise([rect(porch, COLUMNS), rect(porch, CORNICE), { y: 35.7, ring: box((FRONT - N) / 2, 0.02, (N + FRONT) / 2, MIDDLE) }]), between(DEEP, COLUMNS, FRONT - 1, FRONT, MIDDLE - PORCH, MIDDLE + PORCH),
    between(DEEP, 20.6, -3.6, 7.6, -69, W), between(DEEP, 20.8, -3.6, 8, E, 75),
    between(DEEP, 24.6, -33, -1.6, -101, -71.5), between(DEEP, 22, -33, -2, -71.5, -57), between(DEEP, 24.2, -27.6, 15.6, 74.5, 94.4), between(DEEP, 20.6, -23.4, 11.4, 94.4, 101),
  ];
  return [
    part(1, shift(light), white, [236, 235, 230], { far: shift(far), clears: [[-106, -50], [106, -50], [106, 58], [-106, 58]] }),
    part(2, shift(dark), [70, 76, 84], [70, 76, 84], { far: speck }),
    part(3, shift(shade), [226, 224, 217], [226, 224, 217], { far: speck }),
    part(4, shift(roofs), [240, 239, 234], [188, 188, 184], { far: speck }),
  ];
}
type Colour = [number, number, number];

/** The colonnades that Jefferson had made, and what stands at their ends. */
function wings(light: Solid[], dark: Solid[], shade: Solid[], roofs: Solid[]) {
  const low = FOOT - 5;
  /** A house with walls all round, so many windows on each side from the south on, a cornice, and a roof that rises to the middle. */
  const house = (sides: Sides, eaves: number, ridge: number, inset: number, bays: readonly [number, number, number, number], rows: readonly Row[]) => {
    const ring = rect(sides, 0).ring;
    ring.forEach((p, i) => { const made = wall(p, ring[(i + 1) % 4], low, eaves - 0.7, bays[i], rows); light.push(...made.wall); dark.push(...made.panes); });
    light.push(rise([rect(sides, eaves - 0.7), rect(sides, eaves - 0.5, 0.45), rect(sides, eaves, 0.45), rect(sides, eaves, -0.2)]));
    roofs.push(rise([rect(sides, eaves + 0.01, -0.2), rect(sides, ridge, -inset)]));
  };
  /** A flat roof on columns along one side, in front of a wall. */
  const colonnade = ([n0, n1, e0, e1]: Sides, top: number, columns: number, floor: number) => {
    light.push(stack([rect([n0, n1, e0, e1], top - 0.9), rect([n0, n1, e0, e1], top - 0.35), rect([n0, n1, e0, e1], top - 0.35, 0.25), rect([n0, n1, e0, e1], top, 0.25)]));
    light.push(...Array.from({ length: columns }, (_, i) => post(n0 + 0.45, e0 + 0.6 + (e1 - e0 - 1.2) * i / (columns - 1), low, top - 0.9, 0.3)), between(low, floor, n0 - 0.3, n1, e0, e1));
    shade.push(between(low, top - 0.91, n0 + 3, n1, e0, e1));
    const made = wall([n0 + 3, e0], [n0 + 3, e1], floor, top - 1, columns - 1, [{ sill: floor + 0.4, top: top - 1.4, width: 1.5 }], 0.2);
    dark.push(...made.panes);
  };
  colonnade([-3.6, 7.6, -68.6, W], 20.6, 17, 16.6);
  colonnade([-3.6, 8, E, 74.5], 20.8, 14, 16.4);

  const LOWER: Row = { sill: 17.9, top: 20.2, width: 1.3 }, UPPER: Row = { sill: 21, top: 22.4, width: 1.3 };
  // The West Wing, its door on the north, and on its garden side the rooms along the colonnade down to the Oval Office.
  const main: Sides = [-33, -1.6, -101, -71.5];
  house(main, 23.5, 26.4, 7, [9, 8, 7, 8], [LOWER, UPPER]);
  house([-33, -2, -71.5, -57.4], 21.4, 22.3, 3, [3, 8, 4, 0], [LOWER]);
  const door: Sides = [-1.7, 4.2, -91.8, -80.6];
  light.push(stack([rect(door, 20.4), rect(door, 21.1), rect(door, 21.1, 0.3), rect(door, 21.4, 0.3)]), ...[0, 1, 2, 3].map((i) => post(3.7, -91.2 + 3.33 * i, low, 20.4, 0.35)), between(low, 17.4, -1.7, 4.6, -91.8, -80.6));
  const oval = circle(5.6, 14, -30, -65.6);
  oval.forEach((p, i) => { const made = wall(p, oval[(i + 1) % 14], low, 22.6, i > 6 && i < 14 ? 1 : 0, [{ ...LOWER, sill: 17.4, top: 20.6 }]); light.push(...made.wall); dark.push(...made.panes); });
  light.push(rise([[22.6, 5.6], [22.8, 6], [23.2, 6], [23.2, 5.4]].map(([y, r]) => ({ y, ring: circle(r, 14, -30, -65.6) }))));
  roofs.push(rise([[23.2, 5.4], [23.8, 1.5]].map(([y, r]) => ({ y, ring: circle(r, 14, -30, -65.6) }))));

  // The East Wing, and the entrance in front of it.
  house([-27.6, 15.6, 74.5, 94.4], 23.9, 25.4, 6, [5, 11, 5, 11], [LOWER, UPPER]);
  const hall: Sides = [-23.4, 11.4, 94.4, 101];
  light.push(stack([rect(hall, 19.7), rect(hall, 20.3), rect(hall, 20.3, 0.3), rect(hall, 20.6, 0.3)]), ...Array.from({ length: 12 }, (_, i) => post(-22.8 + 33.6 * i / 11, 100.4, low, 19.7, 0.3)));
}
