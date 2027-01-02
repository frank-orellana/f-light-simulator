// The bridge decks that a city's own model and our plans (scans/) lack, out of the laser scans that mark theirs (class 17): for every city of
// cityScans.ts by one rule. Ours stand first: a scan's deck ends where one of ours begins, at its height. For cities.ts.
import { overlaps, scansOf } from './cityScans.ts';
import type { CityPart, CityReader } from './cityTiles.ts';
import type { Look } from './cityWalls.ts';
import { elevation } from './elevation.ts';
import { bridgeOutlines } from './libraryBridges.ts';
import { mark, type ScanGrid } from './lidar.ts';
import { compact } from './scannedBlocks.ts';
import { clearDecks, deckParts, leaveOut } from './scannedDecks.ts';
import type { Detail } from './scannedRoofs.ts';
import { scannedBuildings, solidOf } from './scanned.ts';
import { MARK, readSeen, type Frame, type Seen } from './scanSeen.ts';
import { geoToLocal, localToGeo, tileBounds, tileRect, type CityId, type GeoPoint, type TileKey } from './simCore.ts';
import { heights } from './solid.ts';
import { mercatorPixel } from './tiles.ts';
import { triangulate } from './triangulate.ts';
import { findRoofs, groundUnder, RULES, within } from './unmarkedRoofs.ts';

/** A tile is looked at this far over its edge, m. */
export const OVER = 30;
/** A tile with its edge in cells of 1 m: every tool that looks at a city's tiles asks for the same, so that its scan is read once. */
export function frameOf(tile: TileKey): Frame {
  const b = tileBounds(tile), origin = { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2, elevation: 0 };
  const r = tileRect(origin, tile), x0 = Math.floor(r.x0) - OVER, z0 = Math.floor(r.z0) - OVER;
  return { origin, x0, z0, width: Math.ceil(r.x1) + OVER - x0, height: Math.ceil(r.z1) + OVER - z0, cell: 1 };
}

const RULE = {
  /** A deck this much over one of ours is another, m: a road fits between them. */
  over: 5,
  /** How far apart the points of one deck lie at most, m; the slot between two roads is as wide. */
  near: 1,
  /** What is left beside ours is its edge, if it is narrower than this, and anything narrower than `least` is a wall, a pipe or a sign, m. */
  beside: 9, least: 3,
  /** A deck high over another is no narrower than twice this, m: a railway's track on its beam. */
  track: 2,
  /** It lies under ours by so much where they meet, so that no gap shows and the two do not flicker; and comes to its own height within `blend`, m. Ours is another road
   * beside it if it is further off than `same`, m. */
  under: 0.05, blend: 25, same: 1.5,
};

/**
 * What goes on unmarked from a marked deck: no further than `off` from the height it has come to, which changes by `steep` a metre at most; `over` the ground; and narrower
 * than `wide`, or it is a roof beside the road, m. stands: how it is found, as the roofs that a scan does not mark, but narrow ones too.
 */
const ON_FROM = { off: 1.2, steep: 0.08, over: 3, wide: 24, stands: { ...RULES, tree: 36, wide: 2, share: 0, least: 36, arm: Infinity, side: Infinity } };
/**
 * The heights of a scan's decks, NaN: none. Scans mark them by halves: of a railway's track the middle alone, of a ramp nothing but its end. What is unmarked, built and narrow, and goes
 * on from a marked deck at its height, is the same deck; over another one too.
 */
export function wholeDecks(seen: Pick<Seen, 'width' | 'height' | 'cell' | 'top' | 'marks' | 'sum' | 'hits' | 'above' | 'through'> & { deck: Float32Array }): Float32Array {
  const { width: W, height: H, top, marks, deck } = seen, n = W * H, built = findRoofs(seen, ON_FROM.stands), ground = groundUnder(seen), is = new Uint8Array(n), at = new Float32Array(n), cells: number[] = [];
  const open = (o: number) => built[o] === built[o] && !(marks[o] & (MARK.building | MARK.water)) && top[o] - ground(o) > ON_FROM.over;
  /** From the marked ones over all that `may` be one. 1: as marked, 2: what is unmarked. */
  const grow = (may: (o: number) => boolean) => {
    is.fill(0);
    cells.length = 0;
    for (let o = 0; o < n; o++) if (deck[o] === deck[o]) { is[o] = 1; at[o] = deck[o]; cells.push(o); }
    for (let k = 0; k < cells.length; k++) {
      const o = cells[k], i = o % W, from = at[o];
      // Two cells on, as not every cell has a point.
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
        const q = o + b * W + a, far = Math.hypot(a, b) * ON_FROM.steep;
        if (i + a < 0 || i + a >= W || q < 0 || q >= n || is[q] === 2 || (is[q] && !(top[q] - deck[q] > RULE.over)) || !(Math.abs(top[q] - from) < ON_FROM.off) || !may(q)) continue;
        is[q] = 2;
        at[q] = Math.min(from + far, Math.max(from - far, top[q]));
        cells.push(q);
      }
    }
  };
  grow(open);
  const own = within(within(is.map((v) => (v === 2 ? 1 : 0)), 1, W, H, 1), 0, W, H, 1).map((v) => 1 - v);
  const roof = within(within(own, 0, W, H, ON_FROM.wide / 2).map((v) => 1 - v), 1, W, H, ON_FROM.wide / 2 + 2);
  grow((o) => !roof[o] && open(o));
  return deck.map((y, o) => (is[o] === 2 ? top[o] : y));
}

/** The decks of a scan's grid that `ours` (the heights of our bridges, NaN: none) lacks. all: its decks (wholeDecks). off: where none is wanted, whatever its height.
 * below: gets the roads that go on under those, which the scan could not see. */
export function lackingDecks({ width: W, height: H }: Pick<Seen, 'width' | 'height'>, all: Float32Array, ours: Float32Array, off?: Uint8Array, below?: Float32Array): Float32Array {
  const deck = all.map((y) => Math.round(10 * y) / 10), has = (o: number) => deck[o] === deck[o];
  const is = () => Uint8Array.from(deck, (_, o) => (has(o) ? 1 : 0));
  // Cells between its points too, but no wider than it is.
  const inside = within(within(is(), 1, W, H, RULE.near), 0, W, H, RULE.near).map((v) => 1 - v), over = deck.slice();
  clearDecks(deck, W, H, inside, undefined, RULE.near);
  // A narrow road high over a wide one is no lorry on it.
  clearDecks(over, W, H, inside, undefined, RULE.near, RULE.track);
  for (let o = 0; o < deck.length; o++) if (over[o] - deck[o] > RULE.over) {
    if (below && !off?.[o] && ours[o] !== ours[o]) below[o] = deck[o];
    deck[o] = over[o];
  }
  const taken = ours.map((y, o) => (off?.[o] || deck[o] - y < RULE.over ? 1 : 0)) as unknown as Uint8Array, whole = deck.slice();
  leaveOut(deck, W, H, Uint8Array.from(taken), RULE.beside);
  const core = within(within(is(), 0, W, H, RULE.least / 2).map((v) => 1 - v), 1, W, H, RULE.least / 2);
  for (let o = 0; o < deck.length; o++) if (!core[o]) deck[o] = NaN;

  // From where it meets ours: how much higher ours is there, less and less along the deck.
  const from = new Float32Array(W * H).fill(NaN), far = new Float32Array(W * H), edge: number[] = [], beside = (o: number) => [o % W ? o - 1 : -1, o % W < W - 1 ? o + 1 : -1, o - W, o + W < W * H ? o + W : -1].filter((q) => q >= 0);
  for (let o = 0; o < deck.length; o++) if (has(o)) {
    const by = beside(o).filter((q) => taken[q] && !has(q) && Math.abs(ours[q] - whole[o]) < RULE.same);
    if (by.length) { from[o] = by.reduce((sum, q) => sum + ours[q], 0) / by.length - whole[o] - RULE.under; edge.push(o); }
  }
  const met = new Map(edge.flatMap((o) => beside(o).filter((q) => taken[q] && Math.abs(ours[q] - whole[o]) < RULE.same).map((q) => [q, ours[q] - RULE.under] as const)));
  for (let n = 0; n < edge.length; n++) for (const q of beside(edge[n])) if (has(q) && from[q] !== from[q] && far[edge[n]] < RULE.blend) { from[q] = from[edge[n]]; far[q] = far[edge[n]] + 1; edge.push(q); }
  for (const o of edge) deck[o] += from[o] * (1 - far[o] / RULE.blend);
  for (const [q, y] of met) deck[q] = y; // a metre on, under ours
  return deck;
}

/** A road that goes on from a deck: no steeper than this a metre, where our ground lies more than this under it, m, and no further than this from the deck, m. */
const ON = { steep: 0.2, under: 0.15, far: 40 };
/**
 * Our ground is coarser than a bridge's end: it has a dip of some metres where the road comes onto it. There the deck goes on over the scan's ground, until ours has come up
 * to it. off: where one of ours is. Gives the cells it takes.
 */
export function ontoGround(deck: Float32Array, W: number, H: number, { sum, hits }: Pick<Seen, 'sum' | 'hits'>, ours: (o: number) => number, off: (o: number) => boolean): number[] {
  const on: number[] = [], far = new Map<number, number>();
  const ground = (o: number) => { // the middle of what is near, as not every cell has a point of it
    let all = 0, n = 0;
    for (const b of [-W, 0, W]) for (const a of [-1, 0, 1]) if (hits[o + b + a]) { all += sum[o + b + a] / hits[o + b + a]; n++; }
    return all / n;
  };
  const from = (o: number) => {
    const far1 = (far.get(o) ?? 0) + 1;
    if (far1 <= ON.far) for (const q of [o - 1, o + 1, o - W, o + W]) {
      if (deck[q] === deck[q] || q % W < 1 || q % W > W - 2 || q < W || q >= W * (H - 1) || off(q)) continue;
      const y = ground(q);
      if (Math.abs(y - deck[o]) <= ON.steep && y - ours(q) > ON.under) { deck[q] = y; far.set(q, far1); on.push(q); }
    }
  };
  for (let o = 0; o < deck.length; o++) if (deck[o] === deck[o] && !far.has(o)) from(o);
  for (let n = 0; n < on.length; n++) from(on[n]);
  return on;
}

/** Our ground where `cells` are, from samples as far apart as the game's. */
const STEP = 4, ZOOM = 15;
/** At places east and north of an origin, m. */
export function groundAt(origin: GeoPoint): (x: number, z: number) => Promise<number> {
  const at = new Map<string, Promise<number>>();
  const sample = (i: number, j: number) => { const key = `${i}/${j}`; let y = at.get(key); if (!y) at.set(key, y = elevation(ZOOM, ...mercatorPixel(...localToGeo(origin, i * STEP, j * STEP), ZOOM))); return y; };
  return async (east, north) => {
    const x = east / STEP, z = north / STEP, i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j;
    const [a, b, c, d] = await Promise.all([sample(i, j), sample(i + 1, j), sample(i, j + 1), sample(i + 1, j + 1)]);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}
async function groundOf({ origin, x0, z0, width: W }: Frame, cells: readonly number[]): Promise<(o: number) => number> {
  const ground = groundAt(origin), ys = new Map<number, number>();
  for (const o of cells) ys.set(o, await ground(x0 + o % W + 0.5, z0 + Math.floor(o / W) + 0.5));
  return (o) => ys.get(o) ?? Infinity;
}

/** What the scans saw of a tile, the newest first (decks: of those that mark them, with `deck`); an older one where those before it saw nothing in a block of BLIND m. */
const BLIND = 20;
export async function seenOf(tile: TileKey, city: CityId, frame: Frame, decks = false): Promise<Seen | undefined> {
  let all: Seen | undefined;
  for (const { scan } of await scansOf(tileBounds(tile), city)) {
    if (decks && scan.some(overlaps)) continue; // it marks none
    const one = await readSeen(scan, frame, { decks }), { width: W, height: H } = frame;
    if (!all) { all = one; } else for (let v = 0; v < H; v += BLIND) for (let u = 0; u < W; u += BLIND) {
      const cells: number[] = [];
      for (let j = v; j < Math.min(H, v + BLIND); j++) for (let i = u; i < Math.min(W, u + BLIND); i++) cells.push(j * W + i);
      if (cells.some((o) => all!.hits[o] || all!.high[o] === all!.high[o])) continue;
      for (const o of cells) for (const k of ['high', 'top', 'sum', 'hits', 'above', 'through', 'marks', ...decks ? ['deck'] as const : []] as const) all[k]![o] = one[k]![o];
    }
    if (blindShare(all) < 0.02) break;
  }
  return all;
}
const blindShare = ({ width: W, height: H, high, hits }: Seen) => {
  let blind = 0, blocks = 0;
  for (let v = 0; v + BLIND <= H; v += BLIND) for (let u = 0; u + BLIND <= W; u += BLIND) {
    blocks++;
    let any = false;
    for (let j = v; j < v + BLIND && !any; j++) for (let o = j * W + u; o < j * W + u + BLIND; o++) if (hits[o] || high[o] === high[o]) { any = true; break; }
    if (!any) blind++;
  }
  return blind / blocks;
};

/** As the decks of our plans. */
const LOOK: Look = { facade: 'plain', wall: [184, 180, 171], roof: [146, 144, 140] };
/** As one sees it from 300 m: half the triangles of a roof looked at more closely, and the road no further off. fine: how far fewer triangles may be from those, m. */
const DETAIL: { detail?: Detail; fine?: number } = { detail: { fit: 0.5, least: 150, same: 0.4, level: 0.02, edge: 1.2 }, fine: 0.2 };
/** The side of the blocks that decks are cut into, m. */
const BLOCK = 300;
/** The decks that a tile lacks beside those of `own` (its bridges from every other source) and our plans' (a CityReader). look: as those beside them. */
export const lackingDecksOf = (city: CityId, own: CityReader, look = LOOK, { detail, fine } = DETAIL): CityReader => async function* (tile) {
  const frame = frameOf(tile), { origin, x0, z0, width: W, height: H, cell } = frame, seen = await seenOf(tile, city, frame, true);
  if (!seen?.marks.some((m) => m & MARK.deck)) return;
  const faces: [number, number, number][][] = [], add = ({ solid, centre }: Pick<CityPart, 'solid' | 'centre'>) => {
    const [x, z] = geoToLocal(origin, centre.lat, centre.lon);
    for (const t of solid.triangles) faces.push(t.map((i) => { const p = solid.points[i]; return [p[0] + x, p[1], p[2] + z]; }));
  };
  for await (const part of own(tile)) if (part.bridge) add(part);
  for (const s of scannedBuildings()) {
    if (!s.bridge) continue;
    const [x, z] = geoToLocal(origin, s.lat, s.lon);
    if (Math.abs(x) < W && Math.abs(z) < H) add({ solid: solidOf(s), centre: { ...s, elevation: 0 } });
  }
  const off = mark(bridgeOutlines(origin).map((ring) => ring.map(([x, z]) => [(x - x0) / cell, (z - z0) / cell] as const)), W, H);
  const ours = heights(faces, x0, z0, W, H, cell), below = new Float32Array(W * H).fill(NaN), top = lackingDecks(seen, wholeDecks({ ...seen, deck: seen.deck! }), ours, off, below), taken = (o: number) => !!off[o] || ours[o] === ours[o];
  // First as far as the road goes, then only where our ground is under it.
  ontoGround(top, W, H, seen, await groundOf(frame, ontoGround(top.slice(), W, H, seen, () => -Infinity, taken)), taken);
  const grid: ScanGrid = { ...seen, top, latAt: (z) => localToGeo(origin, 0, z)[0], lonAt: (x) => localToGeo(origin, x, 0)[1] };
  const r = tileRect(origin, tile), across = Math.ceil((r.x1 - r.x0) / BLOCK) + 1;
  // A metre over its edge, as the next tile's cells are not quite these.
  const blockOf = (x: number, z: number) => {
    const east = x + x0 - r.x0, north = z + z0 - r.z0;
    return east < -1 || north < -1 || east > r.x1 - r.x0 + 1 || north > r.z1 - r.z0 + 1 ? undefined : Math.floor(Math.max(0, north) / BLOCK) * across + Math.floor(Math.max(0, east) / BLOCK);
  };
  const at = { west: x0, south: z0 }, parts = deckParts(grid, { detail }, at, triangulate, blockOf);
  // Carried by the piers of the road that they go on from.
  parts.push(...deckParts({ ...grid, top: below, hits: new Uint16Array(W * H) }, { detail }, at, triangulate, blockOf));
  for (const { x, z, solid } of parts) {
    const [lat, lon] = localToGeo(origin, Math.min(r.x1 - 0.5, Math.max(r.x0 + 0.5, x + x0)), Math.min(r.z1 - 0.5, Math.max(r.z0 + 0.5, z + z0))), [cx, cz] = geoToLocal(origin, lat, lon);
    const moved = compact(solid);
    yield { solid: { ...moved, points: moved.points.map(([a, y, b]) => [a + x + x0 - cx, y, b + z + z0 - cz]) }, centre: { lat, lon, elevation: 0 }, lot: 0, look: () => look, error: 1, fine, bridge: true, loose: true };
  }
};
