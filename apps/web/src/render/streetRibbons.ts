// The streets' lines as flat ribbons on the ground, in square tiles. No Babylon here: tested by
// itself (test/streetRibbons.test.ts). Drawn by streets.ts.
import { type DeckTops, FALL, followingRoads, ON, type Road, roadOf } from '@f-light/core/deckRoads';
import type { Street } from '@f-light/core/streetFile';
import { GroundTriangles, Laid, type GroundPart, type OnGround } from './onGround.ts';
import { ribbonOf, type Cut, type Place, type Stretch } from './ribbon.ts';
import { Seams } from './seams.ts';

/**
 * of: the street it is a piece of; of one that the map has on a bridge it is drawn only where there is a deck (roadsOnDecks). unpaved: half the width of a dirt
 * road, m. deck: it lies on a deck, so high at each end; bank: it is one (core deckRoads.ts), so high at each end; neither: on the ground.
 * hangs: a bank in the air, from deck to deck.
 */
export interface StreetStretch extends Painted { of: Street; deck?: Heights; bank?: Heights; hangs?: boolean }
interface Painted extends Stretch { unpaved?: number }
type Heights = readonly [from: number, to: number];
/** No longer stretch, m: each is in one tile. */
const LONGEST = 60;
/** Each point more than 5 cm from the one kept before. */
function withoutShort(points: Street['points']): Place[] {
  const kept: Place[] = [];
  for (const p of points) if (!kept.length || Math.hypot(p[0] - kept[kept.length - 1][0], p[1] - kept[kept.length - 1][1]) > 0.05) kept.push(p);
  return kept;
}

const between = (a: Place, b: Place, t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const cutAt = (from: Cut, to: Cut, t: number): Cut => ({ left: between(from.left, to.left, t), right: between(from.right, to.right, t) });
export const middle = ({ left, right }: Cut): [number, number] => between(left, right, 0.5);

/** A cut with only these shares of its left and right half. */
const narrowed = (cut: Cut, [left, right]: readonly [number, number]): Cut => ({ left: between(middle(cut), cut.left, left), right: between(middle(cut), cut.right, right) });

const isSkipped = ({ from, to }: Stretch, skip: (x: number, z: number) => boolean) => skip(...middle(cutAt(from, to, 0.5))) || skip(...middle(from)) || skip(...middle(to));
const keyAt = ({ from, to }: Stretch, side: number) => { const [x, z] = middle(cutAt(from, to, 0.5)); return `${Math.floor(x / side)},${Math.floor(z / side)}`; };

/** The streets as if all were on the ground, by the tile of side metres ("i,j") that each stretch's middle is in; not where skip says. */
export function streetTiles(streets: readonly Street[], side: number, skip: (x: number, z: number) => boolean): Map<string, StreetStretch[]> {
  const tiles = new Map<string, StreetStretch[]>();
  for (const of of streets) {
    const { points, width_m, unpaved } = of;
    for (const piece of ribbonOf(withoutShort(points), width_m / 2)) {
      const [ax, az] = middle(piece.from), [bx, bz] = middle(piece.to), n = Math.ceil(Math.hypot(bx - ax, bz - az) / LONGEST);
      for (let k = 0; k < n; k++) {
        const stretch: StreetStretch = { from: cutAt(piece.from, piece.to, k / n), to: cutAt(piece.from, piece.to, (k + 1) / n), of };
        if (isSkipped(stretch, skip)) continue;
        if (unpaved) stretch.unpaved = width_m / 2;
        const key = keyAt(stretch, side), tile = tiles.get(key);
        if (tile) tile.push(stretch);
        else tiles.set(key, [stretch]);
      }
    }
  }
  return tiles;
}

/** On a straight piece a deck's road is laid in one as far as it is this straight from the side too, m. */
const BENT = 0.2;
/** A road lies on those of a deck's triangles that are no farther than this from its height, m, and a metre beside its middle by so much more: a deck leans in a bend. */
const LEVEL = { near: 0.6, leans: 0.06 };
/** A bank begins so far under the deck's edge, m. */
const UNDER = 0.02;

/**
 * The stretches of the streets that have a deck under any of them, in tile "i,j" and by the street: on the decks, on the ground, and on banks between the two (core
 * deckRoads.ts). Streets near by belong in it too: one is followed from the next. A part of the work at each step.
 */
export function* roadsOnDecks(streets: readonly Street[], decks: DeckTops, land: (x: number, z: number) => number, side: number, key: string, skip: (x: number, z: number) => boolean): Generator<undefined, Map<Street, StreetStretch[]>> {
  const out = new Map<Street, StreetStretch[]>(), roads: (Road & { of: Street })[] = [];
  for (const of of streets) {
    const points = withoutShort(of.points);
    if (points.length > 1) roads.push({ ...roadOf({ points, bridge: of.bridge }), of });
    if (roads.length % STEP === STEP - 1) yield;
  }
  yield;
  yield* followingRoads(roads, decks, land);
  for (const road of roads) if (road.follows) out.set(road.of, stretchesOf(road, road.of, decks).filter((s) => keyAt(s, side) === key && !isSkipped(s, skip)));
  return out;
}

function stretchesOf({ places, corners }: Road, of: Street, decks: DeckTops): StreetStretch[] {
  const out: StreetStretch[] = [], half = of.width_m / 2, at: number[] = [];
  /** The banks that begin narrower than the street: the first stretch of each, which way it goes down, and the shares of its halves there. */
  const widening: { at: number; way: 1 | -1; wide: readonly [number, number] }[] = [];
  places.forEach(({ x, z }, i) => { const c = corners[at.length]; if (c && c[0] === x && c[1] === z) at.push(i); });
  const isAt = (cut: Cut, c: number) => { const [x, z] = middle(cut); return Math.hypot(x - corners[c][0], z - corners[c][1]) < 1e-3; };
  /** Of places on a deck: those where it is no road of its own. */
  const paints = places.map(({ x, z, y, on }) => on === ON.deck && !decks.isRoad(x, z, y));
  /** How much of the way from a cut's middle to its left and right ends the deck of this height goes. */
  const reachOf = (cut: Cut, y: number) => [cut.left, cut.right].map((end) => {
    const has = (t: number) => decks.at(...between(middle(cut), end, t)).some((top) => Math.abs(top - y) < LEVEL.near + LEVEL.leans * half * t);
    if (has(1)) return 1;
    let on = 0, off = 1;
    for (let k = 0; k < 6; k++) { const t = (on + off) / 2; if (has(t)) on = t; else off = t; }
    return on;
  });
  let c = 0;
  for (const piece of ribbonOf(corners, half)) {
    const { from, to } = piece;
    if (c + 1 >= corners.length || !isAt(from, c) || !isAt(to, c + 1)) { // the wedge outside a bend
      const { on, y, hangs } = places[at[c]];
      if (on === ON.deck) { if (paints[at[c]]) out.push({ ...piece, of, deck: [y, y] }); }
      else if (on === ON.bank) out.push({ ...piece, of, bank: [y, y], hangs });
      else if (on === ON.ground) out.push({ ...piece, of });
      continue;
    }
    const first = at[c], last = at[++c], start = places[first].along, long = places[last].along - start;
    const part = (a: number, b: number) => ({ from: cutAt(from, to, a / long), to: cutAt(from, to, b / long), of });
    for (let i = first; i < last;) {
      const p = places[i], a = p.along - start;
      let j = i + 1;
      if (p.on === places[j].on) {
        // As far as it goes on so.
        const fits = (n: number) => p.on === ON.ground || places.slice(i + 1, n).every((q) => Math.abs(q.y - p.y - (places[n].y - p.y) * (q.along - p.along) / (places[n].along - p.along)) < BENT);
        while (j < last && places[j + 1].on === p.on && paints[j + 1] === paints[i] && places[j + 1].along - p.along <= LONGEST && fits(j + 1)) j++;
        const q = places[j], piece = part(a, q.along - start), heights: Heights = [p.y, q.y];
        if (p.on === ON.ground) out.push(piece);
        else if (p.on === ON.deck) { if (paints[i] && paints[j]) out.push({ ...piece, deck: heights }); }
        else if (p.on === ON.bank) out.push({ ...piece, bank: heights, hangs: p.hangs });
        i = j;
        continue;
      }
      const q = places[j], isPainted = paints[i] || paints[j], b = q.along - start, whole = part(a, b), deck = p.on === ON.deck ? p : q.on === ON.deck ? q : undefined, other = deck === p ? q : p, { hangs } = other;
      i = j;
      if (!deck) {
        if (p.on !== ON.nothing && q.on !== ON.nothing) out.push({ ...whole, bank: [p.y, q.y], hangs: p.hangs || q.hangs });
        else if (p.on !== ON.bank && q.on !== ON.bank) out.push(whole);
        continue;
      }
      if (isPainted) out.push({ ...whole, deck: [deck.y, deck.y] });
      if (other.on === ON.nothing) continue;
      if (other.on === ON.ground) out.push(whole);
      if (!isPainted || (other.on === ON.ground && Math.abs(deck.y - other.y) > FALL)) continue;
      // From the deck's edge, and from so far before it that a slanting end leaves no corner open.
      let on = 0, off = 1;
      for (let k = 0; k < 6; k++) {
        const t = (on + off) / 2;
        if (decks.at(deck.x + (other.x - deck.x) * t, deck.z + (other.z - deck.z) * t).some((y) => Math.abs(y - deck.y) < LEVEL.near)) on = t; else off = t;
      }
      if (on > 0.95 && !hangs) continue; // it goes on under the ground
      const edge = deck === p ? a + on * (b - a) : b - on * (b - a), y = deck.y - UNDER;
      // No wider than the deck is, or it would stand out beside its end. A slanting end is whole further in.
      const inside = deck === p ? edge - half : edge + half, cut = (d: number) => cutAt(from, to, d / long);
      const [one, two] = [inside, 2 * inside - edge].map((d) => reachOf(cut(d), deck.y)), wide = hangs ? [1, 1] as const : [Math.max(one[0], two[0]), Math.max(one[1], two[1])] as const;
      const flat = { from: narrowed(cut(Math.min(edge, inside)), wide), to: narrowed(cut(Math.max(edge, inside)), wide), of, bank: [y, y] as const, hangs };
      if (deck === p) out.push(flat, { ...part(edge, b), bank: [y, other.y], hangs });
      else out.push({ ...part(a, edge), bank: [other.y, y], hangs }, flat);
      if (Math.min(...wide) < 1) widening.push({ at: out.length - (deck === p ? 1 : 2), way: deck === p ? 1 : -1, wide });
    }
  }
  // And from there on wider, up to the street's own width where the bank ends.
  for (const { at, way, wide } of widening) {
    let end = at, long = 0, gone = 0;
    const longOf = ({ from, to }: Stretch) => { const [ax, az] = middle(from), [bx, bz] = middle(to); return Math.hypot(bx - ax, bz - az); };
    for (; out[end]?.bank && out[end].bank![0] !== out[end].bank![1]; end += way) long += longOf(out[end]);
    for (let i = at; i !== end; i += way) {
      const s = out[i], next = gone + longOf(s), by = (d: number) => [wide[0] + (1 - wide[0]) * d / long, wide[1] + (1 - wide[1]) * d / long] as const;
      out[i] = { ...s, from: narrowed(s.from, by(way > 0 ? gone : next)), to: narrowed(s.to, by(way > 0 ? next : gone)) };
      gone = next;
    }
  }
  return out;
}

/** A tile's streets reach out of it by half a stretch, and half their width, m. */
export const OUT = LONGEST / 2 + 15;

/** So many stretches are laid at a time, for a slow phone to keep to its frame. */
const STEP = 16;

/** Written over by each square, one at a time: thousands are in a long flight. */
const found = new GroundTriangles(new Seams()), laid = new Laid(true);

/** The ground's triangles under the streets of tile i, j, good until the next call; a part of the ground at each step. */
export function* groundUnder(parts: readonly GroundPart[], i: number, j: number, side: number): Generator<undefined, GroundTriangles> {
  found.begin(i * side - OUT, j * side - OUT, (i + 1) * side + OUT, (j + 1) * side + OUT);
  for (const part of parts) if (found.add(part)) yield;
  found.sort();
  yield;
  return found;
}

/**
 * A dirt road's corners have a normal shorter than 1, for the shader to know it by and to soften its edges: this long in its middle,
 * and by so much longer or shorter at its right and left edge. The light goes by a normal's way only.
 */
export const DIRT = { middle: 0.5, edge: 0.25 };

/**
 * The normals of a road on a deck or on a bank are this long: decks are drawn ahead of the ground (streets.ts), so this has to come further still. Between a dirt
 * road's and 1, as the graphics card keeps no longer ones.
 */
export const RAISED = { deck: 0.85, bank: 0.92 };
/** A bank's sides go this far into the ground, m; those of one that hangs so far down, where there is more room than `FREE` under it. */
const DEEP = 1, THICK = 1.2, FREE = 2.5;

/** The length of a dirt road's normals at a place. */
function dirtLength({ from, to }: Stretch, half: number): (x: number, z: number) => number {
  const { left: [ax, az], right } = from, length = (off: number) => DIRT.middle + DIRT.edge * Math.max(-1, Math.min(1, off / half));
  // The wedge outside a bend (ribbon.ts) starts in the road's middle.
  if (Math.hypot(right[0] - ax, right[1] - az) < 1.5 * half) return (x, z) => length(Math.hypot(x - ax, z - az));
  const [cx, cz] = middle(from), [dx, dz] = middle(to), far = Math.hypot(dx - cx, dz - cz) || 1;
  return (x, z) => length(((x - cx) * (dz - cz) - (z - cz) * (dx - cx)) / far);
}

/** Lays stretches on the ground's triangles, cut along their edges, lifted lift metres; positions from (x0, z0). In steps of STEP stretches. */
export function* layRibbons(stretches: readonly Painted[], x0: number, z0: number, ground: GroundTriangles, lift: number): Generator<undefined, OnGround> {
  laid.begin(x0, z0, lift);
  yield* lay(stretches, ground);
  return laid.take();
}
/** The same with roads on decks, whose tops these are, and on banks, which go down into the land. */
export function* layRoads(stretches: readonly StreetStretch[], x0: number, z0: number, ground: GroundTriangles, lift: number, tops: GroundTriangles, land: (x: number, z: number) => number): Generator<undefined, OnGround> {
  laid.begin(x0, z0, lift);
  // First, as of two streets over each other the first is drawn (streets.ts, the stencil): a bank hides the ground's under it.
  for (const [i, { from, to, deck, bank, hangs }] of stretches.entries()) {
    const { left: [ax, az], right: [bx, bz] } = from, { left: [dx, dz], right: [cx, cz] } = to;
    const first = laid.size;
    if (deck) {
      const [px, pz] = middle(from), [qx, qz] = middle(to), ux = qx - px, uz = qz - pz, long = ux * ux + uz * uz || 1, size = Math.sqrt(long);
      const on = (y: number, x: number, z: number) => {
        const t = Math.max(0, Math.min(1, ((x - px) * ux + (z - pz) * uz) / long)), beside = Math.abs((x - px) * uz - (z - pz) * ux) / size;
        return Math.abs(y - deck[0] - (deck[1] - deck[0]) * t) < LEVEL.near + LEVEL.leans * beside;
      };
      laid.triangle(tops, ax, az, bx, bz, dx, dz, on);
      laid.triangle(tops, bx, bz, cx, cz, dx, dz, on);
    } else if (bank) {
      const [y0, y1] = bank, free = hangs && [[ax, az, y0], [bx, bz, y0], [cx, cz, y1], [dx, dz, y1]].some(([x, z, y]) => y - land(x, z) > FREE), low = (x: number, z: number, y: number) => (free ? y - THICK : Math.min(y, land(x, z) - DEEP));
      laid.piece([ax, y0, az], [bx, y0, bz], [cx, y1, cz], [dx, y1, dz]);
      laid.piece([bx, low(bx, bz, y0), bz], [cx, low(cx, cz, y1), cz], [cx, y1, cz], [bx, y0, bz]);
      laid.piece([dx, low(dx, dz, y1), dz], [ax, low(ax, az, y0), az], [ax, y0, az], [dx, y1, dz]);
      if (free) laid.piece([ax, y0 - THICK, az], [dx, y1 - THICK, dz], [cx, y1 - THICK, cz], [bx, y0 - THICK, bz]);
    }
    if (deck || bank) laid.lengthen(first, () => (deck ? RAISED.deck : RAISED.bank));
    if (i % STEP === STEP - 1) yield;
  }
  yield* lay(stretches.filter((s) => !s.deck && !s.hangs), ground);
  return laid.take();
}
function* lay(stretches: readonly Painted[], ground: GroundTriangles): Generator<undefined, void> {
  for (const [i, stretch] of stretches.entries()) {
    const { from: { left: fl, right: fr }, to: { left: tl, right: tr }, unpaved } = stretch, first = laid.size;
    laid.triangle(ground, fl[0], fl[1], fr[0], fr[1], tl[0], tl[1]);
    laid.triangle(ground, fr[0], fr[1], tr[0], tr[1], tl[0], tl[1]);
    if (unpaved) laid.lengthen(first, dirtLength(stretch, unpaved));
    if (i % STEP === STEP - 1) yield;
  }
}
