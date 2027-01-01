// A hand-made bridge at its true height. Those of Boston's own model that no survey is behind are metres off a laser
// scan of their decks (the Longfellow 2 to 5 m too low, the Tobin tilted by 25 m); the surveyed ones agree to 0.2 m.
// scanBridgeHeights.ts measures by how much, here and there along each (scans/boston-bridges.heights.json).
import { readFileSync } from 'node:fs';
import { Faces } from './faces.ts';

/** Where a bridge was measured: m east and north of its middle, how much higher its deck is than the model's, and the model's deck there, m from the sea. */
export type Measured = readonly (readonly [east: number, north: number, off: number, deck: number])[];
export interface BridgeHeights { name: string; lat: number; lon: number; at: Measured }

/** A deck is with the beams under it at least this deep, m: all of it moves as one. */
const DEEP = 3;
/** The side of the parts that a bridge is looked at in, how far round one its ground is looked for, m, and the share of the way up to the deck that is still its foot. */
const PART = 20, GROUND = 150, STANDS = 1 / 3;
/** A long bridge is cut across every so often, m, where an edge would else be off by more than this; a corner this near a cut is on it. */
const EVERY = 60, BENDS = 0.3, NEAR = 0.05;
type Point = readonly [number, number, number];
/** A corner between two others: how much of the way from the first to the second. */
type Between = readonly [a: number, b: number, share: number];
/** How far a measurement reaches before the next ones count as much, m. */
const REACH = 15;
/** Decks at other heights are others: a metre up or down counts as this many along, for the first few. */
const APART = 6, FEW = 6;

let known: Record<string, BridgeHeights> | undefined;
/** The measured bridges, by the model's id. */
export const bridgeHeights = () => known ??= JSON.parse(readFileSync(new URL('../../scans/boston-bridges.heights.json', import.meta.url), 'utf8')) as Record<string, BridgeHeights>;

function between(at: Measured, x: number, y: number, z: number): { off: number; deck: number } {
  let sum = 0, off = 0, deck = 0;
  for (const [east, north, o, d] of at) {
    const w = 1 / ((east - x) ** 2 + (north - z) ** 2 + (APART * Math.min(FEW, Math.abs(d - y))) ** 2 + REACH ** 2) ** 2;
    sum += w;
    off += w * o;
    deck += w * d;
  }
  return { off: off / sum, deck: deck / sum };
}

/**
 * A bridge moved to where the scan has its decks: the heights (m) of its corners (east, height, north of its middle), and
 * its triangles, cut across the bridge where the long ones must bend. Corners after the given ones are between two (`added`).
 * All of the bridge moves as its deck does, a road under it and its trusses too. Only what stands on the ground or
 * in the water stays there: it is stretched, up to the lowest that the bridge hangs.
 */
export function atTrueHeight(points: readonly (readonly [number, number, number])[], triangles: readonly (readonly [number, number, number])[], at: Measured) {
  // The lowest corner of each part of the bridge and of those round it, and the ground: the lowest of all that are not far.
  const lows = new Map<string, number>(), part = (v: number) => Math.floor(v / PART), key = (x: number, z: number) => `${part(x)},${part(z)}`;
  for (const [x, y, z] of points) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const k = `${part(x) + i},${part(z) + j}`;
      lows.set(k, Math.min(y, lows.get(k) ?? Infinity));
    }
  }
  const grounds = new Map<string, number>(), far = Math.ceil(GROUND / PART);
  const groundAt = (x: number, z: number) => {
    const k = key(x, z);
    let ground = grounds.get(k);
    if (ground === undefined) {
      ground = Infinity;
      for (let i = -far; i <= far; i++) for (let j = -far; j <= far; j++) ground = Math.min(ground, lows.get(`${part(x) + i},${part(z) + j}`) ?? Infinity);
      grounds.set(k, ground);
    }
    return ground;
  };
  /** Of what is at a place: the lowest there, if it is under the beams and stands on something. */
  const footAt = (x: number, y: number, z: number, deck: number) => {
    const low = Math.min(y, lows.get(key(x, z)) ?? Infinity), ground = Math.min(low, groundAt(x, z));
    return low < deck - DEEP - 1 && low - ground < (deck - ground) * STANDS ? low : undefined;
  };
  const there = points.map(([x, y, z]) => { const { off, deck } = between(at, x, y, z); return { off, deck, foot: footAt(x, y, z, deck) }; });
  /** How far the bridge reaches under its deck where it stands on nothing. */
  const deep = there.reduce((most, { deck, foot }, i) => (foot === undefined ? Math.max(most, deck - points[i][1]) : most), DEEP);
  const moved = (y: number, { off, deck, foot }: (typeof there)[number]) => {
    if (foot === undefined) return y + off;
    const under = Math.max(deck - deep, foot + 1);
    return y + off * Math.min(1, Math.max(0, (y - foot) / (under - foot)));
  };
  const all = [...points], heights = points.map(([, y], i) => moved(y, there[i])), added: Between[] = [];
  const between3 = ([a, b, share]: Between) => [0, 1, 2].map((k) => all[a][k] + (all[b][k] - all[a][k]) * share) as [number, number, number];
  const heightOf = ([x, y, z]: readonly number[]) => { const { off, deck } = between(at, x, y, z); return moved(y, { off, deck, foot: footAt(x, y, z, deck) }); };
  // Along the bridge: from its middle to the corner that is farthest from there, and on.
  const [ex, , ez] = points.reduce((most, p) => (Math.hypot(p[0], p[2]) > Math.hypot(most[0], most[2]) ? p : most), [0, 0, 0] as const), long = Math.hypot(ex, ez) || 1;
  const along = ([x, , z]: readonly number[]) => (x * ex + z * ez) / long;
  // What only stands under the bridge need not bend.
  const stretched = there.map(({ off }, i) => Math.abs(heights[i] - points[i][1] - off) > NEAR), cuts = new Set<number>();
  for (const [a, b, c] of triangles) {
    for (const edge of [[a, b], [b, c], [c, a]]) {
      if (edge.some((p) => stretched[p])) continue;
      // The way along the bridge, whichever way the triangle has it: an edge at a border is there one way only.
      const [p, q] = along(all[edge[0]]) < along(all[edge[1]]) ? edge : [edge[1], edge[0]], from = along(all[p]), to = along(all[q]);
      for (let n = Math.ceil((from + NEAR) / EVERY); n * EVERY < to - NEAR; n++) {
        const share = (n * EVERY - from) / (to - from);
        if (!cuts.has(n) && Math.abs(heightOf(between3([p, q, share])) - heights[p] - (heights[q] - heights[p]) * share) > BENDS) cuts.add(n);
      }
    }
  }
  let cut = triangles;
  for (const n of cuts) {
    const known = new Map<string, number>(), side = (p: number) => { const off = along(all[p]) - n * EVERY; return Math.abs(off) <= NEAR ? 0 : Math.sign(off); };
    /** Where an edge crosses, the same corner for each triangle at it. */
    const cross = (p: number, q: number) => {
      const [a, b] = p < q ? [p, q] : [q, p], k = `${a},${b}`, had = known.get(k);
      if (had !== undefined) return had;
      const from = along(all[a]), here: Between = [a, b, (n * EVERY - from) / (along(all[b]) - from)], corner = all.push(between3(here)) - 1;
      heights.push(heightOf(all[corner]));
      added.push(here);
      known.set(k, corner);
      return corner;
    };
    cut = cut.flatMap((t) => {
      const sides = t.map(side);
      if (!sides.includes(1) || !sides.includes(-1)) return [t];
      // Its corner alone on a side is seen as the first, or one that is on the cut.
      const first = sides.includes(0) ? sides.indexOf(0) : sides.findIndex((s) => sides.filter((o) => o === s).length === 1), [p, q, r] = [0, 1, 2].map((i) => t[(first + i) % 3]);
      if (sides.includes(0)) { const h = cross(q, r); return [[p, q, h], [p, h, r]] as const; }
      const g = cross(p, q), h = cross(p, r);
      return [[p, g, h], [g, q, r], [g, r, h]] as const;
    });
  }
  return { heights, triangles: cut, added };
}

/** A leg's foot goes on down by this, m, as a model's ends where its maker thought the ground is, not where ours is. */
const ON = 5;
/** The heights of a bridge's corners, m, with the feet of its legs farther down: into the ground that they end over. */
export function legsDown(points: readonly Point[], triangles: readonly (readonly [number, number, number])[]): number[] {
  const faces = new Faces(), feet = new Set<string>(), spot = (p: Point) => p.map((v) => Math.round(v / NEAR)).join(), flat = points.flat();
  faces.add(flat, triangles.flat());
  for (const t of triangles) {
    const middle = [0, 1, 2].map((k) => t.reduce((sum, i) => sum + points[i][k], 0) / 3) as [number, number, number];
    if (faces.leg(...middle)) for (const i of t) feet.add(spot(points[i]));
  }
  return points.map((p) => (feet.has(spot(p)) ? p[1] - ON : p[1]));
}
