// The World War II Memorial by hand: the 56 pillars with their wreaths on two half circles, the ramps up to the Atlantic and
// the Pacific pavilion with their eagles, the Freedom Wall with its gold stars between two waterfalls, and the walls of the
// entrance from 17th Street. The city's own model leaves it out. Its places and heights are measured from the laser scan of
// 2014 (as scans/washington-bridges.json); the sizes of the pillars, the pavilions and the Freedom Wall are as published
// (Friends of the National World War II Memorial, "Memorial Design"; National Park Service). The pool is on the photo of the ground.
import type { CityPart } from './cityTiles.ts';
import { between, partsAt } from './handmade.ts';
import { circle, stack, type Ring } from './rings.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';
import type { Levelled } from './terrain.ts';
import { course, moved, sheet, turned } from './walls.ts';

/** The middle of the pool. Places here are from there, m, along the memorial, which is turned a little; heights are from the sea, m. */
export const PLACE: GeoPoint = { lat: 38.889406, lon: -77.04052, elevation: 0 };
const DEGREE = Math.PI / 180, SIN = Math.sin(0.94 * DEGREE), COS = Math.cos(0.94 * DEGREE);
/** The ground of the plaza; the pillars' and the pavilions' foot. */
const PLAZA = 0.7, UP = 2.5;
/** The middles of the two half circles, m north and south; how far out the pillars stand, and the pavilions' middles. */
const MIDDLE = 24.2, PILLARS = 33, PAVILION = 55;
const DEEP = PLAZA - 5;

/** The plaza is sunk and level, up to the ramps and to the Freedom Wall: the elevation data has it as a hollow. */
export const WWII_GROUND: readonly Levelled[] = ([[0, MIDDLE, 32, 5], [0, -MIDDLE, 32, 5], [-22, 0, 19, 5], [-26, 13, 14, 5], [-26, -13, 14, 5], [-31, 0, 14, 3], [16, 0, 18, 10]] as const)
  .map(([e, n, radius, blend]) => ({ lat: PLACE.lat + (e * SIN + n * COS) / 110990, lon: PLACE.lon + (e * COS - n * SIN) / 86640, height: PLAZA, radius, blend }));

type Place = [north: number, east: number];
type Quad = readonly [number, number, number];
const quads = (list: readonly (readonly [Quad, Quad, Quad, Quad])[]): Solid => ({
  points: list.flatMap((q) => q.map(([x, y, z]): [number, number, number] => [x, y, z])), triangles: list.flatMap((_, i) => [[4 * i, 4 * i + 1, 4 * i + 2], [4 * i, 4 * i + 2, 4 * i + 3]] as [number, number, number][]),
});

/** What stands along a curve: at each angle its section from the inside over the top to the outside, so far from the curve's middle and so high. */
function arc(at: (r: number, angle: number) => Place, angles: readonly number[], section: (angle: number) => (readonly [r: number, y: number])[]): Solid {
  const rows = angles.map((a) => section(a).map(([r, y]): Quad => { const [n, e] = at(r, a * DEGREE); return [e, y, n]; }));
  const list: [Quad, Quad, Quad, Quad][] = rows.slice(1).flatMap((row, i) => row.slice(1).map((p, k): [Quad, Quad, Quad, Quad] => [rows[i][k], row[k], p, rows[i][k + 1]]));
  const low = ([x, , z]: Quad): Quad => [x, DEEP, z];
  for (const [row, last] of [[rows[0], false], [rows[rows.length - 1], true]] as const) row.slice(1).forEach((b, k) => {
    const a = row[k];
    if (a[0] !== b[0] || a[2] !== b[2]) list.push(last ? [low(a), low(b), b, a] : [low(b), low(a), a, b]);
  });
  return quads(list);
}
/** On the northern half circle, the angle from due north to the east. */
const north = (r: number, angle: number): Place => [MIDDLE + r * Math.cos(angle), r * Math.sin(angle)];
const FIRST = 10.15, APART = 5.385;
const angles = Array.from({ length: 14 }, (_, i) => FIRST + APART * i);
const both = (list: readonly number[]) => [...list.map((a) => -a).reverse(), ...list], across = (list: readonly number[]) => [...list.map((a) => -a).reverse(), 0, ...list];
/** How high the ramp is at an angle: from the plaza up to the pavilion. */
function ramp(angle: number) {
  const heights = [2.5, 2.5, 2.27, 2.02, 1.78, 1.52, 1.27, 1.07, 0.95, 0.85], at = Math.abs(angle) / 10, i = Math.floor(at);
  return heights[i] + (heights[i + 1] - heights[i]) * (at - i);
}

/** Between two radii and so far to either side of an angle, outlines one above the other. */
const upright = (angle: number, levels: readonly (readonly [y: number, r0: number, r1: number, t0: number, t1: number])[], floor = false): Solid => {
  const s = Math.sin(angle * DEGREE), c = Math.cos(angle * DEGREE);
  return stack(levels.map(([y, r0, r1, t0, t1]) => ({ y, ring: ([[t0, r0], [t1, r0], [t1, r1], [t0, r1]] as const).map(([t, r]): Place => [MIDDLE + r * c - t * s, r * s + t * c]) })), { floor });
};
/** 17 feet high, 4 feet 4 inches wide and 3 feet deep, and open in the middle. Each piece ends a hair below what is over it, or it would be hollow (lincolnMemorial.ts). */
const pillar = (angle: number): Solid[] => {
  const r0 = PILLARS - 0.455, r1 = PILLARS + 0.455, w = 0.66, open = 0.3;
  return [
    upright(angle, [[UP - 0.3, r0, r1, -w, w], [3.5, r0, r1, -w, w]]),
    ...[-1, 1].map((s) => upright(angle, [3.5, 6.89].map((y) => [y, r0 + 0.08, r1 - 0.08, s > 0 ? open : -w + 0.06, s > 0 ? w - 0.06 : -open] as const))),
    upright(angle, [[6.9, r0, r1, -w, w], [7.6, r0, r1, -w, w], [7.9, r0 + 0.12, r1 - 0.12, -w + 0.14, w - 0.14]], true),
  ];
};
/** One wreath on each side of a pillar, over its opening. */
const wreaths = (angle: number): Solid[] => [-1, 1].map((side) => {
  const s = Math.sin(angle * DEGREE), c = Math.cos(angle * DEGREE), sides = 8, rings = [[0.62, 0], [0.49, 0.2], [0.34, 0]];
  const at = (k: number, i: number): Quad => {
    const [q, out] = rings[k], t = q * Math.cos(i / sides * 2 * Math.PI), r = PILLARS + side * (0.375 + out);
    return [r * s + t * c, 5.75 + q * Math.sin(i / sides * 2 * Math.PI), MIDDLE + r * c - t * s];
  };
  return quads([0, 1].flatMap((k) => Array.from({ length: sides }, (_, i): [Quad, Quad, Quad, Quad] => side < 0 ? [at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k + 1, i)] : [at(k, i + 1), at(k, i), at(k + 1, i), at(k + 1, i + 1)])));
});

/** 23 feet square and 43 high over the plaza: walls with an arch on each side, a cornice, and a round opening in the roof. */
function pavilion(): Solid[] {
  const out = 3.5, inside = 2.3, half = 1.85, spring = 9.3, wall = 13.7, ceiling = 12.4, roof = 15.6, pieces = 8, eye = 1.2;
  const curve = [[half, UP], ...Array.from({ length: pieces + 1 }, (_, i) => [half * Math.cos(i / pieces * Math.PI), spring + half * Math.sin(i / pieces * Math.PI)]), [-half, UP]];
  const list: [Quad, Quad, Quad, Quad][] = [];
  for (let k = 0; k < 4; k++) {
    const s = [0, 1, 0, -1][k], c = [1, 0, -1, 0][k];
    /** Along this side, up, and out of it; the first looks south. */
    const at = (u: number, y: number, o: number): Quad => [u * c + o * s, y, u * s - o * c];
    const face = (u0: number, u1: number, y0: number, y1: number, top: number, o: number) => {
      const q: [Quad, Quad, Quad, Quad] = [at(u0, y0, o), at(u1, y1, o), at(u1, top, o), at(u0, top, o)];
      list.push(o === out ? q : [q[1], q[0], q[3], q[2]]);
    };
    for (const [o, top] of [[out, wall], [inside, ceiling]]) {
      face(-o, -half, UP, UP, top, o);
      face(half, o, UP, UP, top, o);
      for (let i = 1; i <= pieces; i++) face(curve[i + 1][0], curve[i][0], curve[i + 1][1], curve[i][1], top, o);
    }
    for (let i = 0; i + 1 < curve.length; i++) { const [a, b] = [curve[i], curve[i + 1]]; list.push([at(a[0], a[1], out), at(b[0], b[1], out), at(b[0], b[1], inside), at(a[0], a[1], inside)]); }
  }
  /** Round the eye, eight points of a square and as many of a circle. */
  const square = (r: number, y: number, i: number): Quad => [r * [1, 1, 0, -1, -1, -1, 0, 1][i % 8], y, r * [0, 1, 1, 1, 0, -1, -1, -1][i % 8]];
  const round = (y: number, i: number): Quad => [eye * Math.cos(i / 4 * Math.PI), y, eye * Math.sin(i / 4 * Math.PI)];
  for (let i = 0; i < 8; i++) list.push(
    [round(roof, i + 1), round(roof, i), square(out - 0.4, roof, i), square(out - 0.4, roof, i + 1)],
    [round(ceiling, i), round(ceiling, i + 1), square(inside, ceiling, i + 1), square(inside, ceiling, i)],
    [round(ceiling, i + 1), round(ceiling, i), round(roof, i), round(roof, i + 1)],
  );
  const corner: Ring = [[-out, -out], [-out, out], [out, out], [out, -out]];
  // What goes round the piers, from arch to arch.
  const piers = corner.map(([n, e], i): Place[] => i % 2 ? [[n, Math.sign(e) * half], [n, e], [Math.sign(n) * half, e]] : [[Math.sign(n) * half, e], [n, e], [n, Math.sign(e) * half]]);
  return [
    quads(list), course(corner, [[0, wall], [0.15, wall], [0.15, 14.1], [0.4, 14.35], [0.4, 14.8], [-0.4, 14.8], [-0.4, roof]]),
    ...piers.flatMap((line) => [course(line, [[0.18, UP], [0.18, 3.3], [0, 3.3]], true), course(line, [[0, 8.9], [0.15, 8.9], [0.15, spring], [0, spring]], true)]),
  ].map((s) => moved(s, PAVILION, 0));
}
/** Under its roof: four columns, an eagle on each, and the laurel wreath they hold. */
function eagles(): Solid[] {
  const solids: Solid[] = [];
  for (const [n, e] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
    const at = (out: number, along: number, y: number): Quad => [(e * out - n * along) * Math.SQRT1_2, y, (n * out + e * along) * Math.SQRT1_2];
    const body = [[8.71, 2.05, 0.16], [9.3, 2.05, 0.36], [10, 1.95, 0.34], [10.4, 1.8, 0.12]].map(([y, out, r]) => { const [x, , z] = at(out, 0, 0); return { y, ring: circle(r, 5, z, x) }; });
    const [x, , z] = at(2.05, 0, 0);
    solids.push(stack([UP, 8.7].map((y) => ({ y, ring: circle(0.27, 6, z, x) })), { floor: false }), stack(body, { floor: false }));
    for (const s of [-1, 1]) {
      const wing: [Quad, Quad, Quad, Quad] = [at(2.05, s * 0.2, 9.4), at(1.85, s * 1.05, 10.2), at(1.85, s * 1.2, 11), at(2.05, s * 0.2, 10)];
      solids.push(quads([wing, [wing[3], wing[2], wing[1], wing[0]]]));
    }
  }
  solids.push(course(circle(1.2, 10), [[0, 8.05], [0.17, 8.25], [0, 8.45], [-0.17, 8.25], [0, 8.05]]));
  return solids.map((s) => moved(s, PAVILION, 0));
}
/** The bas-reliefs along one side of the entrance. */
const relief = (side: number): Solid => quads(Array.from({ length: 12 }, (_, i) => 40.2 + 2.5 * i).flatMap((e): [Quad, Quad, Quad, Quad][] => {
  const [a, b] = side > 0 ? [e, e + 1.8] : [e + 1.8, e], front = side * 22.4, back = side * 22.61;
  return [[[a, 2.6, front], [b, 2.6, front], [b, 3.4, front], [a, 3.4, front]], [[a, 3.4, front], [b, 3.4, front], [b, 3.4, back], [a, 3.4, back]]];
}));
/** The half round of a fountain in front of a pavilion. */
const basin = (e: number, n: number): Place[] => Array.from({ length: 9 }, (_, i) => [52.2 - n * Math.sin(i / 8 * Math.PI), -e * Math.cos(i / 8 * Math.PI)]);

export function wwiiMemorial(): CityPart[] {
  const turn = ({ points, triangles }: Solid): Solid => ({ points: points.map(([e, y, n]) => [e * COS - n * SIN, y, e * SIN + n * COS]), triangles });
  const part = (...[lot, solids, wall, roof, { far, clears } = {}]: Parameters<ReturnType<typeof partsAt>>) =>
    partsAt(PLACE, 0, -PLAZA, 5)(lot, solids.map(turn), wall, roof, { far: far?.map(turn), clears: clears?.map(([e, n]) => [e * COS - n * SIN, e * SIN + n * COS]) });
  /** Both half circles. */
  const twice = (solids: readonly Solid[]) => [...solids, ...solids.map(turned)];

  // From the plaza out: a bench and the wall in front of the ramp, the ramp, and the level ground the pillars stand on, with a parapet between them.
  const ways = across([5, ...angles, 85.5, 89]), walls = across([5, ...angles.filter((_, i) => i % 2 === 0), 79]);
  const stone = [
    ...both(angles).flatMap(pillar), ...pavilion(),
    arc(north, walls, (a) => { const bench = Math.abs(a) < 16 ? 27.85 : 27.3; return [[bench, DEEP], [bench, 1.28], [27.9, 1.28], [27.9, ramp(a) + 1.05], [28.9, ramp(a) + 1.05], [28.9, ramp(a)]]; }),
    ...[-1, 1].map((s) => { const line = [6.6, ...angles, 85.5, 89].map((a) => s * a); return arc(north, s < 0 ? line.reverse() : line, () => [[32.4, DEEP], [32.4, 3.5], [32.85, 3.5], [32.85, UP - 0.2]]); }),
    between(DEEP, 3.6, 50.6, 52.6, -1.4, 1.4),
    course(basin(7.2, 6.8), [[0, DEEP], [0, 1.15], [-0.4, 1.15], [-0.4, 0.9]], true), course(basin(6.1, 4.8), [[0, DEEP], [0, 1.65], [-0.4, 1.65], [-0.4, 1.4]], true),
  ];
  const paving = [arc(north, ways, (a) => [[28.8, ramp(a)], [32.4, ramp(a)]]), arc(north, ways, () => [[32.4, UP], [36, UP], [36, DEEP]])];
  const water = [basin(6.9, 6.5), basin(5.8, 4.5)].map((ring, i) => stack([DEEP, i ? 1.52 : 1.02].map((y) => ({ y, ring })), { floor: false }));

  // The Freedom Wall, on a round of 41 feet 9 inches, and the water in front of it and on both sides.
  const west = (r: number, angle: number): Place => [r * Math.sin(angle), -30.3 - r * Math.cos(angle)], along = Array.from({ length: 9 }, (_, i) => (i - 4) * 11.5);
  const edge = along.map((a) => west(12.8, a * DEGREE)), behind = edge.slice(1).map((p, i): [Quad, Quad, Quad, Quad] => [[-46.4, 2.4, edge[i][0]], [edge[i][1], 2.4, edge[i][0]], [p[1], 2.4, p[0]], [-46.4, 2.4, p[0]]]);
  const single = [
    arc(west, along, () => [[12.7, DEEP], [12.7, 3.3], [13.9, 3.3], [13.9, 2.2]]), quads(behind), between(DEEP, 1.02, -9, 9, -35.8, -35.2),
    ...[-1, 1].flatMap((s) => { const beside = (low: number, high: number, n0: number, n1: number, e0: number, e1: number) => between(low, high, Math.min(s * n0, s * n1), Math.max(s * n0, s * n1), e0, e1); return [
      beside(DEEP, 3.4, 9, 14, -41.5, -36.5), beside(DEEP, 2.35, 14, 22, -39.7, -38.9), beside(DEEP, 2.5, 0, 22.6, -46.4, -45.7), beside(DEEP, 2.5, 22, 22.6, -45.7, -38.8),
      // The blocks at the plaza's corners, the walls along the entrance, and the blocks at the street.
      ...[-1, 1].flatMap((t) => { const [e0, e1] = t < 0 ? [-38.8, -34.2] : [34.2, 38.8]; return [beside(DEEP, 4.59, 22, 26, e0, e1), beside(4.6, 5.2, 22.5, 26, e0 + 0.5, e1 - 0.5)]; }),
      beside(DEEP, 3.6, 22.6, 23.6, 38.8, 70), beside(DEEP, 5, 23, 25.6, 70, 72.8),
      stack([[DEEP, 2.1], [2.95, 2.1], [2.95, 1.2], [3.6, 1.1]].map(([y, r]) => ({ y, ring: circle(r, 8, s * 31.8, 71.6) })), { floor: false }),
    ]; }),
  ];
  water.push(...[-1, 1].map((s) => between(DEEP, 2.2, Math.min(s * 9, s * 22), Math.max(s * 9, s * 22), -45.7, -39.7)), sheet([[-9, -35.8], [9, -35.8], ...edge.slice().reverse()], 0.92));
  const stars = [arc(west, along.map((a) => a * 0.88), () => [[12.5, 1.45], [12.5, 3.05], [12.72, 3.05]])];
  const bronze = [
    ...twice([...both(angles).flatMap(wreaths), ...eagles()]),
    // The bas-reliefs along the entrance, twelve on each side, and the two flagpoles.
    ...[-1, 1].flatMap((s) => [
      relief(s),
      stack([3.5, 24].map((y, i) => ({ y, ring: circle(i ? 0.07 : 0.14, 5, s * 31.8, 71.6) })), { floor: false }),
    ]),
  ];
  // Far away: the pavilions on their four piers, and the pillars as one low wall.
  const far = twice([
    between(10.5, 15.2, PAVILION - 3.6, PAVILION + 3.6, -3.6, 3.6), ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([n, e]) => between(DEEP, 10.5, PAVILION + n * 2.7 - 0.8, PAVILION + n * 2.7 + 0.8, e * 2.7 - 0.8, e * 2.7 + 0.8)),
    ...[-1, 1].map((s) => arc(north, s < 0 ? [-86, -48, -9] : [9, 48, 86], () => [[32.5, DEEP], [32.5, 6.2], [33.5, 6.2], [33.5, DEEP]])),
  ]);
  far.push(between(DEEP, 3.3, -14, 14, -42.5, -39.5));
  const speck = [between(1, 2, -11.5, -10.5, -40, -39)];
  return [
    part(1, [...twice(stone), ...single], [213, 208, 198], [218, 213, 203], { far, clears: [[-49, -62], [76, -62], [76, 62], [-49, 62]] }),
    part(2, twice(paving), [205, 199, 188], [196, 190, 179], { far: speck }),
    part(3, bronze, [84, 80, 64], [84, 80, 64], { far: speck }),
    part(4, stars, [184, 148, 72], [184, 148, 72], { far: speck }),
    part(5, [...twice(water.slice(0, 2)), ...water.slice(2)], [70, 92, 98], [70, 92, 98], { far: speck }),
  ];
}
