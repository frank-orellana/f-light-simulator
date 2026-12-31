// Bridges out of a laser scan: a grid of their decks' heights becomes decks with an underside, piers
// where a deck is well above what is under it, and the arches that a plan names. For scanBuildings.ts.
import { fillHoles, roofSolid } from './scannedRoofs.ts';
import type { ScanGrid } from './lidar.ts';
import type { Arches, LowerDeck, SteelArch, Suspended, Tower } from './scanned.ts';
import type { Solid } from './solid.ts';

/** A deck's own depth, m. */
const THICK = 1.6;
/** Decks smaller than this are left out, m². */
const LEAST = 80;
/** A pier's distance to the next one, its thickness, how much of the deck's width it takes, the least height under a deck that has them, and how near one that a plan names there are no others, m. */
const PIER = { named: 90, apart: 40, thick: 1.8, part: 0.75, over: 4 };
/** Piers go on under the ground or the water by this, m. */
const DEEP = 3;
/** How far under a deck what carries it ends, m: too little to see. */
const UNDER = 0.05;
/** What is this far under a deck is no road with cars round it but water or ground, m. */
const UNDER_ROAD = 2;
/** The side of the blocks that a long bridge is cut into, m: a tile holds what is near its middle. */
const BLOCK = 300;
/** What the scan has of a lower deck is this near to its line in height, m. */
const SAME = 3;

type XY = [number, number];
type P = [number, number, number];
type Triangulate = (rings: XY[][]) => [XY, XY, XY][];
/** A part of a bridge: its middle, m from the area's corner, and its shape round there, heights as the scan's. */
export interface DeckPart { x: number; z: number; solid: Solid; wall?: [number, number, number] }

/** Adds a flat face that looks along `out`. */
function face(s: Solid, corners: P[], out: P) {
  const [a, b, c] = corners, u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]);
  const inward = (u[1] * v[2] - u[2] * v[1]) * out[0] + (u[2] * v[0] - u[0] * v[2]) * out[1] + (u[0] * v[1] - u[1] * v[0]) * out[2] < 0;
  const ring = inward ? corners : [...corners].reverse(), n = s.points.length;
  s.points.push(...ring);
  for (let i = 2; i < ring.length; i++) s.triangles.push([n, n + i - 1, n + i]);
}
/** An upright block without top or bottom, which are inside something: along and across are half its sides. */
function block(s: Solid, x: number, z: number, turn: number, along: number, across: number, low: number, high: number) {
  const [c, d] = [Math.cos(turn), Math.sin(turn)], at = (a: number, b: number, y: number): P => [x + a * c - b * d, y, z + a * d + b * c];
  for (const k of [-1, 1]) {
    face(s, [at(k * along, -across, low), at(k * along, across, low), at(k * along, across, high), at(k * along, -across, high)], [k * c, 0, k * d]);
    face(s, [at(-along, k * across, low), at(along, k * across, low), at(along, k * across, high), at(-along, k * across, high)], [-k * d, 0, k * c]);
  }
}

/** A bar from a to b without ends: `round` are its corners round that line. */
function bar(s: Solid, a: P, b: P, round: P[]) {
  const by = (p: P, o: P): P => [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
  round.forEach((o, i) => { const q = round[(i + 1) % round.length]; face(s, [by(a, o), by(b, o), by(b, q), by(a, q)], [o[0] + q[0], o[1] + q[1], o[2] + q[2]]); });
}

/** Half a main cable's thickness, a hanger's (thicker than it is, to be seen at all), and half a cross beam's height, m. */
const CABLE = 0.5, HANGER = 0.15, BEAM = 0.9;

/** One of a suspension bridge's towers, round its middle on the sea. (dx, dz): along the bridge; under: just under its girder. */
function towerSolid({ legs: whole, struts, crosses, base }: Tower, dx: number, dz: number, under: number): Solid {
  const s: Solid = { points: [], triangles: [] }, turn = Math.atan2(dz, dx);
  // A step where the girder passes: it hides the legs' own tops from what is under it (pier).
  const legs = whole.flatMap((l, i): Tower['legs'] => {
    const n = whole[i + 1];
    if (!n || !(l[0] < under && n[0] > under)) return [l];
    const u = (under - l[0]) / (n[0] - l[0]), step = l.map((v, k) => v + (n[k] - v) * u) as Tower['legs'][number];
    return [l, step, step];
  });
  const at = (along: number, across: number, y: number): P => [along * dx - across * dz, y, along * dz + across * dx];
  const level = (along: number, from: number, to: number, y: number, up: 1 | -1) => face(s, [at(-along, from, y), at(along, from, y), at(along, to, y), at(-along, to, y)], [0, up, 0]);
  if (base) pier(s, 0, 0, turn, base[1], base[2], -DEEP, base[0]);
  for (const side of [-1, 1]) legs.forEach(([y, outer, inner, along], i) => {
    const next = legs[i + 1];
    if (!next || next[0] === y) { level(along, side * inner, side * outer, y, 1); return; }
    const [up, wide, near, deep] = next;
    for (const k of [-1, 1]) face(s, [at(k * along, side * inner, y), at(k * along, side * outer, y), at(k * deep, side * wide, up), at(k * deep, side * near, up)], [k * dx, 0, k * dz]);
    for (const [a, b, k] of [[outer, wide, side], [inner, near, -side]]) face(s, [at(-along, side * a, y), at(along, side * a, y), at(deep, side * b, up), at(-deep, side * b, up)], [-k * dz, 0, k * dx]);
  });
  /** The legs' inner side and depth at a height. */
  const legAt = (y: number) => {
    const i = Math.max(0, legs.findLastIndex((l) => l[0] <= y)), a = legs[i], b = legs[i + 1] ?? a, u = b[0] > a[0] ? (y - a[0]) / (b[0] - a[0]) : 0;
    return { inner: a[2] + (b[2] - a[2]) * u, along: a[3] + (b[3] - a[3]) * u };
  };
  for (const [low, high] of struts) {
    const { inner, along } = legAt((low + high) / 2), a = along * 0.7;
    for (const k of [-1, 1]) face(s, [at(k * a, -inner, low), at(k * a, inner, low), at(k * a, inner, high), at(k * a, -inner, high)], [k * dx, 0, k * dz]);
    level(a, -inner, inner, high, 1);
    level(a, -inner, inner, low, -1);
  }
  for (const [low, high] of crosses) {
    const a = legAt(low), b = legAt(high), deep = (a.along + b.along) * 0.3;
    for (const k of [-1, 1]) bar(s, at(0, -k * a.inner, low), at(0, k * b.inner, high), [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]): P => [p * deep * dx, q * BEAM, p * deep * dz]));
  }
  return s;
}

/** A suspension bridge's towers, anchorages, cables, hangers and girder. road: the deck's height at a place, where it is known. */
export function suspendedParts({ holds, apart, hangers, width, deep, split, towers, wall }: Suspended, road: (x: number, z: number) => number | undefined): DeckPart[] {
  /** The girder's top under the road. */
  const lid = THICK + 2 * UNDER;
  const parts: DeckPart[] = [], first = holds[0].at, last = holds[holds.length - 1].at, whole = Math.hypot(last[0] - first[0], last[1] - first[1]), dx = (last[0] - first[0]) / whole, dz = (last[1] - first[1]) / whole;
  /** Each girder, from side to side. */
  const girders: XY[] = split ? [[-width / 2, -split.gap / 2], [split.gap / 2, width / 2]] : [[-width / 2, width / 2]];
  /** The road's height there, or where it is next known towards the middle of the bridge; over a girder's middle, as there may be none between two. */
  const roadAt = (x0: number, z0: number, girder = girders[0]) => {
    const across = (girder[0] + girder[1]) / 2, x = x0 - across * dz, z = z0 + across * dx;
    const back = (x - first[0]) * dx + (z - first[1]) * dz > whole / 2 ? -2 : 2, near: number[] = [];
    for (let s = 0; near.length < 5 && Math.abs(s) < whole / 2; s += back) { const y = road(x + s * dx, z + s * dz); if (y !== undefined) near.push(y); }
    return near.sort((a, b) => a - b)[near.length >> 1] ?? 0;
  };
  for (const { at: [x, z], tower, block: sides } of holds) {
    if (tower !== undefined) parts.push({ x, z, wall, solid: towerSolid(towers[tower], dx, dz, roadAt(x, z) - deep - UNDER) });
    if (sides) { const solid: Solid = { points: [], triangles: [] }; pier(solid, 0, 0, Math.atan2(dz, dx), sides[0], sides[1], -DEEP, roadAt(x, z) - deep); parts.push({ x, z, solid }); }
  }
  holds.slice(0, -1).forEach(({ at: from, top, dip = 0, apart: wide = apart, bow = 0 }, n) => {
    const next = holds[n + 1], long = Math.hypot(next.at[0] - from[0], next.at[1] - from[1]), steps = Math.max(1, Math.round(long / hangers)), blocks = Math.ceil(long / BLOCK);
    const cable = (u: number) => top + (next.top - top) * u - 4 * dip * u * (1 - u), aside = (u: number) => (wide + ((next.apart ?? apart) - wide) * u) / 2 + 2 * bow * u * (1 - u), place = (u: number): XY => [from[0] + (next.at[0] - from[0]) * u, from[1] + (next.at[1] - from[1]) * u];
    for (let k = 0; k < blocks; k++) {
      const start = Math.round(k * steps / blocks), end = Math.round((k + 1) * steps / blocks), [x, z] = place((start + end) / 2 / steps), solid: Solid = { points: [], triangles: [] };
      const at = (i: number, across: number, y: number): P => { const [a, b] = place(i / steps); return [a - x - across * dz, y, b - z + across * dx]; };
      const under = girders.map((g) => Array.from({ length: end - start + 1 }, (_, i) => roadAt(...place((start + i) / steps), g)));
      for (let i = start; i < end; i++) {
        for (const side of [-1, 1]) {
          const c = side * aside(i / steps), r = CABLE * Math.SQRT2, y0 = under[side < 0 ? 0 : girders.length - 1][i - start];
          bar(solid, at(i, c, cable(i / steps)), at(i + 1, side * aside((i + 1) / steps), cable((i + 1) / steps)), [[-dz * r, 0, dx * r], [0, r, 0], [dz * r, 0, -dx * r], [0, -r, 0]]);
          if (i && cable(i / steps) - y0 > 2) bar(solid, at(i, side * apart / 2, y0 - THICK), at(i, c, cable(i / steps)), [0, 1, 2].map((q): P => [Math.cos(q * 2.0944) * HANGER, 0, Math.sin(q * 2.0944) * HANGER]));
        }
        girders.forEach(([a, b], g) => {
          const y0 = under[g][i - start], y1 = under[g][i - start + 1];
          for (const [t, side] of [[a, -1], [b, 1]]) face(solid, [at(i, t, y0 - deep), at(i + 1, t, y1 - deep), at(i + 1, t, y1 - lid), at(i, t, y0 - lid)], [-side * dz, 0, side * dx]);
          // Its underside, and its top, under the road and a little wider.
          for (const [low, up] of [[deep, -1], [lid, 1]]) face(solid, [at(i, a, y0 - low), at(i + 1, a, y1 - low), at(i + 1, b, y1 - low), at(i, b, y0 - low)], [0, up, 0]);
        });
        if (split && i && i % Math.round(split.beams / hangers) === 0) {
          const [a, b] = [girders[0][1], girders[1][0]], [p, q] = [under[0][i - start], under[1][i - start]], half = split.wide / 2 * steps / long;
          for (const k of [-1, 1]) face(solid, [at(i + k * half, a, p - deep), at(i + k * half, b, q - deep), at(i + k * half, b, q - lid), at(i + k * half, a, p - lid)], [k * dx, 0, k * dz]);
          for (const [low, up] of [[deep, -1], [lid, 1]]) face(solid, [at(i - half, a, p - low), at(i + half, a, p - low), at(i + half, b, q - low), at(i - half, b, q - low)], [0, up, 0]);
        }
      }
      // The girder's ends, where the bridge begins and ends.
      for (const [is, i, k] of [[n === 0 && start === 0, start, -1], [n === holds.length - 2 && end === steps, end, 1]] as const) if (is) {
        girders.forEach(([a, b], g) => {
          const y = under[g][i - start];
          face(solid, [at(i, a, y - deep), at(i, b, y - deep), at(i, b, y - lid), at(i, a, y - lid)], [k * dx, 0, k * dz]);
        });
      }
      parts.push({ x, z, wall, solid });
    }
  });
  return parts;
}

/**
 * A block that carries something, with a top of its own just under it: the game takes a point for inside when the first
 * face over it looks up (core citySolids.ts), and right over a pier is its deck's underside. top: the underside's height.
 */
function pier(s: Solid, x: number, z: number, turn: number, along: number, across: number, low: number, top: number) {
  const [c, d] = [Math.cos(turn), Math.sin(turn)], high = top - UNDER;
  block(s, x, z, turn, along, across, low, high);
  face(s, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): P => [x + a * along * c - b * across * d, high, z + a * along * d + b * across * c]), [0, 1, 0]);
}

/** The arches of one bridge, from their piers' feet to the deck: a part for each span. road: the deck's height at a place, where it is known. */
export function archParts(a: Arches, road: (x: number, z: number) => number | undefined): DeckPart[] {
  const long = Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]), dx = (a.to[0] - a.from[0]) / long, dz = (a.to[1] - a.from[1]) / long, turn = Math.atan2(dz, dx);
  const span = (long - a.pier) / a.spans, open = (span - a.pier) / 2, half = a.width / 2, STEPS = 12;
  /** The road's height so far along, or where it is next known towards the middle. */
  const roadAt = (s: number) => {
    for (const step = s < long / 2 ? 2 : -2; Math.abs(s - long / 2) > 2; s += step) { const y = road(a.from[0] + dx * s, a.from[1] + dz * s); if (y !== undefined) return y; }
    return road(a.from[0] + dx * s, a.from[1] + dz * s) ?? a.spring + open;
  };
  return Array.from({ length: a.spans }, (_, n) => {
    const s = a.pier / 2 + (n + 0.5) * span, solid: Solid = { points: [], triangles: [] }, top = roadAt(s) - a.crown;
    const at = (t: number, side: number, y: number): P => [t * dx - side * half * dz, y, t * dz + side * half * dx];
    /** Just inside the deck. */
    const deck = (t: number) => roadAt(s + t) - THICK + 0.3;
    const curve = Array.from({ length: STEPS + 1 }, (_, i): [number, number] => { const w = Math.PI * i / STEPS; return [-Math.cos(w) * open, a.spring + (top - a.spring) * Math.sin(w)]; });
    for (let i = 0; i < STEPS; i++) {
      const [[t0, y0], [t1, y1]] = [curve[i], curve[i + 1]], m = (t0 + t1) / 2;
      face(solid, [at(t0, -1, y0), at(t1, -1, y1), at(t1, 1, y1), at(t0, 1, y0)], [-m * dx, -top, -m * dz]);
      for (const side of [-1, 1]) face(solid, [at(t0, side, y0), at(t1, side, y1), at(t1, side, deck(t1)), at(t0, side, deck(t0))], [-side * dz, 0, side * dx]);
    }
    // Its pier at the start; the last one's at its end too.
    for (const t of n === a.spans - 1 ? [-span / 2, span / 2] : [-span / 2]) pier(solid, t * dx, t * dz, turn, a.pier / 2, half + 0.4, -DEEP, roadAt(s + t) - THICK);
    return { x: a.from[0] + dx * s, z: a.from[1] + dz * s, solid };
  });
}

/** Half of what the bars of a steel arch measure across: its chords, its columns and what is between the chords, m. */
const CHORD = 0.5, COLUMN = 0.35, WEB = 0.22;

/** A steel arch with its columns, the girder that they carry, and its pylons. road: the deck's height at a place, where it is known. */
export function steelArchParts({ from, to, apart, width, deep, ribs, pylons, wall }: SteelArch, road: (x: number, z: number) => number | undefined): DeckPart[] {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]), dx = (to[0] - from[0]) / long, dz = (to[1] - from[1]) / long;
  const last = 2 * ribs.length - 1, step = long / last, x = (from[0] + to[0]) / 2, z = (from[1] + to[1]) / 2, solid: Solid = { points: [], triangles: [] };
  const at = (s: number, across: number, y: number): P => [(s - long / 2) * dx - across * dz, y, (s - long / 2) * dz + across * dx];
  const roadAt = (s: number) => {
    for (let k = 0; k < long / 2; k++) for (const way of [k, -k]) { const y = road(from[0] + dx * (s + way), from[1] + dz * (s + way)); if (y !== undefined) return y; }
    return ribs[ribs.length - 1][1] + deep;
  };
  const joint = (i: number) => ribs[Math.min(i, last - i)], under = (s: number) => roadAt(s) - deep;
  /** A bar in a rib, from one place along the bridge and height to another. */
  const beam = (across: number, [s0, y0]: XY, [s1, y1]: XY, half: number) => {
    const l = Math.hypot(s1 - s0, y1 - y0), n = [-(y1 - y0) / l * half, (s1 - s0) / l * half];
    bar(solid, at(s0, across, y0), at(s1, across, y1), [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]): P => [p * half * -dz + q * n[0] * dx, q * n[1], p * half * dx + q * n[0] * dz]));
  };
  /** One from rib to rib. */
  const brace = (s0: number, y0: number, s1: number, y1: number) => bar(solid, at(s0, -apart / 2, y0), at(s1, apart / 2, y1), [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]): P => [p * WEB * dx, q * WEB, p * WEB * dz]));
  for (let i = 0; i <= last; i++) {
    const [low, high] = joint(i), s = i * step;
    for (const side of [-1, 1]) {
      const across = side * apart / 2;
      beam(across, [s, low], [s, under(s) + UNDER], COLUMN);
      if (i === 0 || i === last) { const [a, , b] = at(s, across, 0); pier(solid, a, b, Math.atan2(dz, dx), 1.2, 1.2, -DEEP, low); }
      if (i === last) continue;
      const [low1, high1] = joint(i + 1), s1 = s + step, middle = i === ribs.length - 1;
      beam(across, [s, low], [s1, low1], CHORD);
      beam(across, [s, high], [s1, high1], CHORD);
      // What is between them leans to the middle, where two cross.
      if (i < ribs.length) beam(across, [s, high], [s1, low1], WEB);
      if (i > ribs.length - 1 || middle) beam(across, [s, low], [s1, high1], WEB);
    }
    brace(s, low, s, low);
    brace(s, high, s, high);
    if (i < last) brace(s, joint(i)[0], s + step, joint(i + 1)[0]);
    if (i === last) continue;
    // The girder, up to the pylons at the ends.
    const a = i ? s : s - 2, b = i < last - 1 ? s + step : s + step + 2, ya = roadAt(a), yb = roadAt(b), half = width / 2, lid = THICK + 2 * UNDER;
    for (const side of [-1, 1]) face(solid, [at(a, side * half, ya - deep), at(b, side * half, yb - deep), at(b, side * half, yb - lid), at(a, side * half, ya - lid)], [-side * dz, 0, side * dx]);
    for (const [y, up] of [[deep, -1], [lid, 1]]) face(solid, [at(a, -half, ya - y), at(b, -half, yb - y), at(b, half, yb - y), at(a, half, ya - y)], [0, up, 0]);
  }
  return [{ x, z, wall, solid }, ...pylons.map((p): DeckPart => {
    const [px, pz] = p.at, near = roadAt((px - from[0]) * dx + (pz - from[1]) * dz);
    return { x: px, z: pz, wall: p.wall, solid: towerSolid(p.tower, dx, dz, near - deep - UNDER) };
  })];
}

/** A lower deck by itself, with no ground known under it, so without piers: those of the deck over it carry it. What the scan has of it goes from the grid. */
function lowerDeck(grid: ScanGrid, { line, width }: LowerDeck, west: number, south: number): ScanGrid {
  const { width: W, height: H, cell, top } = grid, own = new Float32Array(W * H).fill(NaN);
  for (let o = 0; o < own.length; o++) {
    const x = (o % W + 0.5) * cell + west, z = (Math.floor(o / W) + 0.5) * cell + south;
    let least = width / 2;
    for (let n = 0; n + 1 < line.length; n++) {
      const [[x0, z0, y0], [x1, z1, y1]] = [line[n], line[n + 1]], dx = x1 - x0, dz = z1 - z0, u = ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz), far = Math.hypot(x - x0 - u * dx, z - z0 - u * dz);
      if (u < -0.02 || u > 1.02 || far > least) continue; // the least bit past a bend, to leave no wedge there
      least = far;
      own[o] = y0 + (y1 - y0) * u;
    }
    if (Math.abs(top[o] - own[o]) < SAME) top[o] = NaN;
  }
  return { ...grid, top: own, hits: new Uint16Array(W * H) };
}

/**
 * Every bridge of a grid of decks. west, south: the area's corner, which the plan's arches are not counted from.
 * blockOf: which block a place is in (m from that corner), below 65535, or undefined where nothing is wanted; else those of BLOCK, of each bridge by itself.
 */
export function deckParts(grid: ScanGrid, { arches = [], suspended = [], steel = [], piers, lower = [] }: { arches?: readonly Arches[]; suspended?: readonly Suspended[]; steel?: readonly SteelArch[]; piers?: readonly XY[]; lower?: readonly LowerDeck[] }, { west, south }: { west: number; south: number }, triangulate: Triangulate, blockOf?: (x: number, z: number) => number | undefined): DeckPart[] {
  const { width: W, height: H, cell, top, sum, hits } = grid, parts: DeckPart[] = [], seen = new Uint8Array(W * H), has = (o: number) => top[o] === top[o];
  for (const deck of lower) parts.push(...deckParts(lowerDeck(grid, deck, west, south), {}, { west, south }, triangulate, blockOf));
  const own = arches.map((a) => ({ ...a, from: [a.from[0] - west, a.from[1] - south] as XY, to: [a.to[0] - west, a.to[1] - south] as XY }));
  const hung = suspended.map((b) => ({ ...b, holds: b.holds.map((h) => ({ ...h, at: [h.at[0] - west, h.at[1] - south] as XY })) }));
  const steels = steel.map((a) => ({ ...a, from: [a.from[0] - west, a.from[1] - south] as XY, to: [a.to[0] - west, a.to[1] - south] as XY, pylons: a.pylons.map((p) => ({ ...p, at: [p.at[0] - west, p.at[1] - south] as XY })) }));
  /** What stands on its own arches or towers needs no piers. */
  const lines = [...own, ...steels, ...hung.map(({ holds, width }) => ({ from: holds[0].at, to: holds[holds.length - 1].at, width }))];
  const arched = (x: number, z: number) => lines.some(({ from, to, width }) => {
    const dx = to[0] - from[0], dz = to[1] - from[1], long = Math.hypot(dx, dz), s = ((x - from[0]) * dx + (z - from[1]) * dz) / long;
    return s > -20 && s < long + 20 && Math.abs((x - from[0]) * dz - (z - from[1]) * dx) / long < width;
  });
  for (let first = 0; first < seen.length; first++) {
    if (seen[first] || !has(first)) continue;
    const cells = [first];
    seen[first] = 1;
    let left = W, right = 0, low = H, high = 0;
    for (let n = 0; n < cells.length; n++) {
      const o = cells[n], i = o % W, j = Math.floor(o / W);
      left = Math.min(left, i); right = Math.max(right, i); low = Math.min(low, j); high = Math.max(high, j);
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const q = o + b * W + a;
        if (i + a >= 0 && i + a < W && j + b >= 0 && j + b < H && !seen[q] && has(q)) { seen[q] = 1; cells.push(q); }
      }
    }
    if (cells.length * cell * cell < LEAST) continue;
    const pad = 3, i0 = left - pad, j0 = low - pad, w = right - left + 1 + 2 * pad, h = high - low + 1 + 2 * pad, across = Math.ceil(w * cell / BLOCK);
    const NOWHERE = 65535, blockAt = (i: number, j: number) => (blockOf ? blockOf((Math.floor(i) + i0 + 0.5) * cell, (Math.floor(j) + j0 + 0.5) * cell) ?? NOWHERE : Math.floor(j * cell / BLOCK) * across + Math.floor(i * cell / BLOCK));
    const roof = new Float32Array(w * h).fill(NaN);
    for (const o of cells) roof[(Math.floor(o / W) - j0) * w + o % W - i0] = top[o];
    const deck = fillHoles({ width: w, height: h, cell, roof }), on = (x: number, z: number) => deck[Math.floor(z / cell) * w + Math.floor(x / cell)];
    const whole = roofSolid({ width: w, height: h, cell, roof: deck, thick: THICK, block: Uint16Array.from(deck, (_, o) => blockAt(o % w, Math.floor(o / w))) }, triangulate);
    const blocks = new Map<number, Solid>(), of = (x: number, z: number) => {
      const k = blockAt(x / cell, z / cell);
      let s = blocks.get(k);
      if (!s) blocks.set(k, s = { points: [], triangles: [] });
      return s;
    };
    for (const t of whole.triangles) {
      const p = t.map((i) => whole.points[i]), s = of((p[0][0] + p[1][0] + p[2][0]) / 3, (p[0][2] + p[1][2] + p[2][2]) / 3), n = s.points.length;
      s.points.push(...p);
      s.triangles.push([n, n + 1, n + 2]);
    }

    // Piers: along the middle of the deck, square to it, from one end to the other.
    /** How far the deck goes from a place, both ways along a line. */
    const chord = (x: number, z: number, turn: number) => [1, -1].map((k) => { let r = 0; while (r < 80 && on(x + k * (r + cell) * Math.cos(turn), z + k * (r + cell) * Math.sin(turn)) > -Infinity) r += cell; return r; });
    const lengthwise = w > h, spots: { x: number; z: number; turn: number; half: number }[] = [];
    /** Its narrowest way over is the deck's width there. */
    const narrowest = (x: number, z: number) => {
      const all = Array.from({ length: 16 }, (_, k) => { const turn = k * Math.PI / 16; return { turn, ways: chord(x, z, turn) }; });
      return all.reduce((a, b) => (b.ways[0] + b.ways[1] < a.ways[0] + a.ways[1] ? b : a));
    };
    for (const [px, pz] of piers ?? []) {
      const x = px - west - i0 * cell, z = pz - south - j0 * cell;
      if (x < 0 || z < 0 || x >= w * cell || z >= h * cell || !(on(x, z) > -Infinity)) continue;
      const { turn, ways: [p, q] } = narrowest(x, z), aside = (p - q) / 2;
      spots.push({ x: x + aside * Math.cos(turn), z: z + aside * Math.sin(turn), turn, half: (p + q) / 2 });
    }
    for (let a = 0; a < (lengthwise ? w : h); a += 3) for (let b = 0; b < (lengthwise ? h : w); b++) {
      const x = ((lengthwise ? a : b) + 0.5) * cell, z = ((lengthwise ? b : a) + 0.5) * cell;
      if (!(on(x, z) > -Infinity) || spots.some((s) => Math.hypot(s.x - x, s.z - z) < PIER.apart)
        || piers?.some((p) => Math.hypot(p[0] - west - i0 * cell - x, p[1] - south - j0 * cell - z) < PIER.named)) continue;
      const { turn, ways: [p, q] } = narrowest(x, z);
      if (Math.abs(p - q) > 2 * cell || p + q < 2 || p + q > 70) continue;
      spots.push({ x, z, turn, half: (p + q) / 2 });
    }
    for (const { x, z, turn, half } of spots) {
      if (arched(x + i0 * cell, z + j0 * cell)) continue;
      // What is under it is what is beside it.
      const ground: number[] = [], i = Math.floor(x / cell) + i0, j = Math.floor(z / cell) + j0, r = Math.ceil((half + 15) / cell);
      for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
        const o = (j + b) * W + i + a;
        if (i + a >= 0 && i + a < W && j + b >= 0 && j + b < H && hits[o] && !has(o)) ground.push(sum[o] / hits[o]);
      }
      if (!ground.length) continue;
      const floor = ground.sort((a, b) => a - b)[ground.length >> 2], up = on(x, z) - THICK;
      if (up - floor > PIER.over) pier(of(x, z), x, z, turn, half * PIER.part, PIER.thick / 2, floor - DEEP, up);
    }
    for (const [k, s] of blocks) {
      if (k === NOWHERE) continue;
      const middle = (k: 0 | 2) => { const v = s.points.map((p) => p[k]); return (v.reduce((a, b) => Math.min(a, b)) + v.reduce((a, b) => Math.max(a, b))) / 2; }, x = middle(0), z = middle(2);
      parts.push({ x: x + i0 * cell, z: z + j0 * cell, solid: { points: s.points.map(([a, y, b]) => [a - x, y, b - z]), triangles: s.triangles } });
    }
  }
  const road = (x: number, z: number) => { const y = top[Math.floor(z / cell) * W + Math.floor(x / cell)]; return y === y ? y : undefined; };
  return [...parts, ...own.flatMap((a) => archParts(a, road)), ...steels.flatMap((a) => steelArchParts(a, road)), ...hung.flatMap((b) => suspendedParts(b, road))];
}

/**
 * Decks from what a scan has inside the outlines of bridges, where it does not mark them: without the
 * specks of water beside them (near: m) and what stands on them, narrower than twice `wide` (cars, lamps, trusses).
 * mixed: the scan marks no decks, so the cars are among its points. Taking off the specks makes one block of cars that
 * stand near each other, too wide to go: the road is then looked for again in the points themselves, less those under it.
 */
export function clearDecks(top: Float32Array, W: number, H: number, inside: Uint8Array, mixed = false, near = 3, wide = 6) {
  const pass = (from: Float32Array, step: number, r: number, best: (a: number, b: number) => number) => {
    const to = new Float32Array(from.length).fill(NaN);
    for (let o = 0; o < from.length; o++) {
      if (!inside[o]) continue;
      const at = step === 1 ? o % W : Math.floor(o / W), end = step === 1 ? W : H;
      for (let k = -r; k <= r; k++) if (at + k >= 0 && at + k < end) { const v = from[o + k * step]; if (v === v) to[o] = to[o] === to[o] ? best(to[o], v) : v; }
    }
    return to;
  };
  const both = (from: Float32Array, r: number, best: (a: number, b: number) => number) => pass(pass(from, 1, r, best), W, r, best);
  const clear = (from: Float32Array) => both(both(from, wide, Math.min), wide, Math.max), deck = clear(both(both(top, near, Math.max), near, Math.min));
  top.set(mixed ? clear(top.map((y, o) => (y < deck[o] - UNDER_ROAD ? NaN : y))) : deck);
}

/** Takes a scan's decks out of the outlines of another plan's bridges, with the strips left along them, narrower than `least` cells: a deck is a little wider than its outline. */
export function leaveOut(top: Float32Array, W: number, H: number, inside: Uint8Array, least = 9) {
  const has = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && top[j * W + i] === top[j * W + i];
  /** How many cells of deck there are in a row through a place, west to east or south to north: the fewer. */
  const width = (i: number, j: number) => Math.min(...[[1, 0], [0, 1]].map(([a, b]) => {
    let n = 1;
    for (const k of [1, -1]) for (let r = 1; r < least && has(i + k * r * a, j + k * r * b); r++) n++;
    return n;
  }));
  const strips: number[] = [];
  for (let o = 0; o < top.length; o++) if (inside[o]) top[o] = NaN;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!has(i, j) || width(i, j) >= least) continue;
    beside: for (let b = -least; b <= least; b++) for (let a = -least; a <= least; a++) {
      if (i + a >= 0 && j + b >= 0 && i + a < W && j + b < H && inside[(j + b) * W + i + a]) { strips.push(j * W + i); break beside; }
    }
  }
  for (const o of strips) top[o] = NaN;
}
