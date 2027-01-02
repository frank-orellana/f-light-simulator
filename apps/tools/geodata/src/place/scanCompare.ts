// Holds our tiles (ourGround.ts) against a laser scan (scanSeen.ts) and says what differs, by what one would see from 300 m: for scanPlaces.ts.
// Trees, cranes, cars, ships and planes are not ours to have: what light passes, what is narrow and what stands on water does not count.
import { extent, type Ours } from './ourGround.ts';
import { MARK, type Seen } from './scanSeen.ts';
import { findRoofs, groundUnder, RULES, within } from './unmarkedRoofs.ts';

/**
 * missing: a building of the scan that we lack; extra: ours where the scan has bare ground or water; height: both, at other heights; hole: a deck of the
 * scan that ours stops short of; no deck: one that we lack altogether; deck: ours at another height; lies: ours flat on the water or the ground, under the scan's;
 * step: an edge across ours where the scan's is smooth; hangs: a piece of ours that touches nothing; ground: ours at another height.
 */
export type FaultKind = 'missing' | 'extra' | 'height' | 'hole' | 'no deck' | 'deck' | 'lies' | 'step' | 'hangs' | 'ground';
export interface Fault {
  kind: FaultKind;
  /** Its middle, m from the frame's origin; its size from above, m and m². */
  x: number; z: number; wide: number; long: number; area: number;
  /** How much too high ours is there, m (less than 0: too low); of what one of the two lacks, how high the other's stands. */
  off: number;
  /** The middle heights there, m from the sea, where there are any. */
  ours?: number; scan?: number;
  /** What of it one sees from 300 m, m², counted double or more where it looks broken. */
  score: number;
  /** Why it may be a change of the place and not our fault. */
  changed?: string;
}

const LIMITS = {
  /** Narrower than twice this is not seen from 300 m, m; of a building that is there but too low or high; of decks, whose edges are lanes, and of the ground. */
  half: 3, offHalf: 2.5, deckHalf: 2, groundHalf: 8,
  /** Lower than this, m, neither; a deck's surface is flown along, so less counts. */
  tall: 3, deck: 1.5,
  /** An edge across a deck, m: from, and how long it is at least. */
  step: 0.5, stepLong: 5,
  /** Ours and the scan's edges lie this far apart at most, m: outlines are drawn by the eaves or by the walls. */
  apart: 2,
  /** What is lower than this over the ground is the ground, m. */
  bare: 1.5,
  /** Nothing that grows here is as tall, m. */
  tree: 36,
};
/** How we find what stands in a scan: as scanBuildings.ts, but narrow arms, decks and roofs of every shape too. */
const STANDS = { ...RULES, tree: LIMITS.tree, wide: LIMITS.half, share: 0, least: 36, arm: Infinity, side: Infinity };
/** What weighs in the score: a broken bridge shows more than a house that is 4 m too low, and a hill's shape hardly. */
const WEIGHT: Record<FaultKind, number> = { missing: 1, extra: 1, height: 1, hole: 3, 'no deck': 1.5, deck: 1.5, lies: 2, step: 2, hangs: 3, ground: 0.1 };
/** Ships are shorter than this, m, or lie along the shore. */
const SHIP = 60;
/** A bridge is often built again within so many years: ours are today's. */
const OLD = 8;
/** What may have changed since the scan counts this much. */
const CHANGED = 0.25;
/** How far apart the two ends of our deck may be, from a place in the gap, m. */
const GAP = 20;

const middleOf = (v: number[]) => (v.length ? v.sort((a, b) => a - b)[v.length >> 1] : NaN);

/** What the comparison looks at, for pictures and words too. */
export interface Compared {
  faults: Fault[];
  /** The scan's ground, under what stands there too, and its roofs and decks, NaN: none. */
  ground: Float32Array; stands: Float32Array;
}

/** The roofs and decks of a scan, m from the sea, NaN: none. */
export function standsIn(scan: Seen): Float32Array {
  const stands = findRoofs(scan, STANDS);
  // What the scan marks itself needs no finding.
  for (let o = 0; o < stands.length; o++) if (scan.marks[o] & (MARK.building | MARK.deck) && scan.top[o] === scan.top[o]) stands[o] = scan.top[o];
  tidy(stands, scan);
  return stands;
}

/** scanYear: of the scan; modelYear: of the city's own model. The open map's buildings are today's. */
export function compare(scan: Seen, ours: Ours, { scanYear, modelYear }: { scanYear?: number; modelYear?: number } = {}): Compared {
  const { width: W, height: H, cell } = scan, n = W * H, L = LIMITS, k = (m: number) => m / cell;
  const under = groundUnder(scan), ground = new Float32Array(n).map((_, o) => under(o));
  const stands = standsIn(scan);
  const mask = (is: (o: number) => unknown) => { const out = new Uint8Array(n); for (let o = 0; o < n; o++) if (is(o)) out[o] = 1; return out; };
  /** Without what is narrower than twice r, m. */
  const wide = (is: Uint8Array, r: number) => { const core = within(is, 0, W, H, k(r)).map((v) => 1 - v), back = within(core, 1, W, H, k(r)); return is.map((v, o) => v & back[o]); };
  const near = (is: Uint8Array, r: number) => within(is, 1, W, H, k(r));

  const top = ours.roof.map((y, o) => (y === y && !(ours.deck[o] > y) ? y : ours.deck[o])), { land } = ours;
  // Some scans take low bridges and flat roofs for the ground.
  for (let o = 0; o < n; o++) if (top[o] === top[o] && stands[o] !== stands[o] && scan.hits[o] && ground[o] - land[o] > L.tall) stands[o] = ground[o];
  const has = near(mask((o) => top[o] - land[o] > L.bare || ours.pier[o]), L.apart), deckIs = mask((o) => ours.deck[o] === ours.deck[o] && !ours.pier[o]);
  // Where the scan sees to the ground or the water, and nothing stands. Water often gives no light back at all.
  const seen = mask((o) => (scan.hits[o] || scan.high[o] === scan.high[o]) && !(scan.high[o] - ground[o] > L.bare));
  const something = mask((o) => scan.high[o] - ground[o] > L.bare), bySeen = near(seen, L.apart), dark = mask((o) => scan.high[o] !== scan.high[o] && !scan.hits[o] && ours.wet[o]);
  const bare = mask((o) => stands[o] !== stands[o] && (seen[o] || (!something[o] && (bySeen[o] || dark[o]))));

  const faults: Fault[] = [];
  const add = (kind: FaultKind, is: Uint8Array, offOf: (o: number) => number, least: number, more: (cells: number[]) => Partial<Fault> | undefined = () => ({})) => {
    for (const cells of pieces(is, W, H)) {
      const area = cells.length * cell ** 2;
      if (area < least) continue;
      const own = more(cells);
      if (!own) continue;
      const size = extent(cells.map((o) => ({ x: scan.x0 + (o % W + 0.5) * cell, z: scan.z0 + (Math.floor(o / W) + 0.5) * cell }))), off = middleOf(cells.map(offOf).filter((v) => v === v));
      const some = (of: Float32Array) => { const v = middleOf(cells.map((o) => of[o]).filter((y) => y === y)); return v === v ? v : undefined; };
      faults.push(scored({ kind, ...size, area, off, ours: some(top) ?? some(land), scan: some(stands) ?? some(ground), score: 0, ...own }));
    }
  };
  const share = (cells: readonly number[], is: (o: number) => unknown) => cells.reduce((m, o) => m + (is(o) ? 1 : 0), 0) / cells.length;
  const older = scanYear && modelYear && scanYear < modelYear, bridges = scanYear && scanYear < new Date().getFullYear() - OLD ? { changed: 'bridges are today\'s' } : {};

  // What the scan has and we don't. On water it is a ship, unless the scan calls it a bridge or ours reaches it.
  const lack = wide(mask((o) => stands[o] - ground[o] > L.tall && stands[o] - land[o] > L.tall && !has[o]), L.half), byDeck = near(deckIs, 2 * L.apart);
  // A gap in our deck where the scan's road runs on from one end to the other; some scans call the road ground there.
  const ends = (o: number, d: number, y: number) => { for (let q = o + d, i = 1; i <= k(GAP) && q >= 0 && q < n; q += d, i++) if (deckIs[q]) return Math.abs(ours.deck[q] - y) < 1.5; return false; };
  const beside = near(mask((o) => top[o] === top[o]), 1), gap = wide(mask((o) => {
    const y = stands[o] === stands[o] ? stands[o] : scan.hits[o] ? ground[o] : NaN;
    return !beside[o] && y - land[o] > L.tall && [1, W, W + 1, W - 1].some((d) => ends(o, d, y) && ends(o, -d, y));
  }), L.half);
  add('hole', gap, (o) => land[o] - (stands[o] === stands[o] ? stands[o] : ground[o]), 4 * L.half ** 2);
  const kindOf = (cells: number[]) => {
    const deck = share(cells, (o) => scan.marks[o] & MARK.deck), edge = cells.filter((o) => byDeck[o]), level = middleOf(edge.map((o) => stands[o])), our = middleOf(edge.flatMap((o) => ourNear(o)));
    const joins = edge.length * cell >= 2 * L.half && Math.abs(level - our) < 2 && Math.abs(middleOf(cells.map((o) => stands[o])) - our) < 3;
    return joins ? 'hole' : deck > 0.3 || crosses(cells) ? 'no deck' : 'missing';
  };
  /** Over water from one shore to the other, or on over the grid's edge: a bridge, where the scan marks none. */
  const crosses = (cells: readonly number[]) => {
    if (cells.length * cell ** 2 < SHIP * 2 * L.half || share(cells, (o) => ours.wet[o]) < 0.3) return false;
    const point = (o: number) => ({ x: (o % W) * cell, z: Math.floor(o / W) * cell }), ends = cells.filter((o) => { const i = o % W; return !ours.wet[o] || i < 2 || i > W - 3 || o < 2 * W || o >= n - 2 * W; });
    return ends.length > 0 && extent(ends.map(point)).long > SHIP && extent(ends.map(point)).long > 0.8 * extent(cells.map(point)).long && ends.length < 0.7 * cells.length;
  };
  /** The height of our deck beside a cell. */
  const ourNear = (o: number) => { const r = Math.ceil(k(2 * L.apart)), out: number[] = []; for (const d of [-r, r, -r * W, r * W]) if (o + d >= 0 && o + d < n && deckIs[o + d]) out.push(ours.deck[o + d]); return out; };
  for (const kind of ['missing', 'hole', 'no deck'] as const) add(kind, lack, (o) => ground[o] - stands[o], 4 * L.half ** 2, (cells) => {
    if (share(cells, (o) => gap[o]) > 0.3) return undefined;
    if (kindOf(cells) !== kind || (kind === 'missing' && share(cells, (o) => ours.wet[o] || scan.marks[o] & MARK.water) > 0.5)) return undefined;
    if (kind === 'no deck') return bridges;
    // Close woods look flat from above, but light gets through about half of them, and a quarter at most at a roof's edges.
    if (kind === 'missing' && cells.reduce((m, o) => m + scan.through[o] / Math.max(1, scan.above[o]), 0) / cells.length > 0.35) return undefined;
    // The scan saw it; the open map, newer, doesn't know it: it may be gone.
    return kind === 'missing' && scanYear && share(cells, (o) => ours.mapped[o] === ours.mapped[o]) < 0.2 ? { changed: 'not on today\'s open map' } : {};
  });

  // What we have and the scan doesn't.
  const more = wide(mask((o) => top[o] - land[o] > L.tall && bare[o] && !ours.pier[o] && top[o] - ground[o] > L.tall), L.half);
  add('extra', more, (o) => top[o] - land[o], 4 * L.half ** 2, (cells) => {
    if (share(cells, (o) => ours.mapped[o] === ours.mapped[o]) > 0.5) return { changed: 'on today\'s open map' };
    if (share(cells, (o) => deckIs[o]) > 0.5) return bridges;
    return older ? { changed: `the city's model is of ${modelYear}` } : {};
  });

  // Both, at other heights.
  const off = (o: number) => top[o] - stands[o], both = (o: number) => top[o] === top[o] && stands[o] === stands[o] && !ours.pier[o];
  // A deck of ours flat on the water where the scan has water, or flat on anything under the scan's.
  const lies = (o: number) => top[o] - land[o] < L.bare && (stands[o] - ground[o] > L.tall || (ours.wet[o] && bare[o]));
  for (const sign of [1, -1]) {
    add('height', wide(mask((o) => both(o) && !deckIs[o] && sign * off(o) > L.tall), L.offHalf), off, 4 * L.half ** 2, (cells) => {
      // As tall as the open map has it: built since.
      if (share(cells, (o) => Math.abs(ours.mapped[o] - top[o]) < L.tall) > 0.5) return { changed: 'as tall as on today\'s open map' };
      return older && sign > 0 ? { changed: `the city's model is of ${modelYear}` } : {};
    });
    add('deck', wide(mask((o) => both(o) && deckIs[o] && !lies(o) && sign * off(o) > L.deck), L.deckHalf), off, 8 * L.deckHalf ** 2);
  }
  add('lies', wide(mask((o) => deckIs[o] && lies(o)), L.deckHalf), (o) => (stands[o] - ground[o] > L.tall ? off(o) : 0), 8 * L.deckHalf ** 2);

  // Edges across a deck that the scan hasn't; some scans take a low bridge for the ground.
  const paved = (o: number) => (stands[o] === stands[o] ? stands[o] : ground[o]);
  /** Whether the scan is level within so much for 4 m either way: where one road ends over another, its edge and ours lie a metre or two apart. */
  const even = (o: number, d: number, within: number) => {
    let low = Infinity, high = -Infinity;
    for (let q = o - 4 * d; q <= o + 4 * d; q += d) if (q >= 0 && q < n) { const y = paved(q); low = Math.min(low, y); high = Math.max(high, y); }
    return high - low < within;
  };
  const r = Math.max(1, Math.round(k(1))), edge = mask((o) => {
    if (!deckIs[o]) return false;
    for (const d of [r, r * W]) {
      const a = o - 2 * d, e = o + 2 * d;
      if (a < 0 || e >= n || !deckIs[a] || !deckIs[o - d] || !deckIs[o + d] || !deckIs[e]) continue;
      const q = ours.deck, jump = Math.abs(q[o + d] - q[o - d]);
      if (jump > L.step && Math.abs(q[a] - q[o - d]) < 0.15 && Math.abs(q[e] - q[o + d]) < 0.15 && even(o, d, jump / 3)) return true;
    }
    return false;
  });
  add('step', edge, (o) => { const d = [r, r * W].map((v) => Math.abs(ours.deck[o + v] - ours.deck[o - v])); return Math.max(...d.filter((v) => v === v)); }, L.stepLong * cell, () => ({}));
  for (let i = faults.length - 1; i >= 0; i--) if (faults[i].kind === 'step' && faults[i].long < L.stepLong) faults.splice(i, 1);

  for (const p of ours.loose) {
    const i = Math.floor((p.x - scan.x0) / cell), j = Math.floor((p.z - scan.z0) / cell);
    if (i < 0 || j < 0 || i >= W || j >= H) continue;
    const s = stands[j * W + i];
    faults.push(scored({ kind: 'hangs', x: p.x, z: p.z, wide: p.wide, long: p.long, area: p.area, off: p.over, ours: p.y, ...(s === s && { scan: s }), score: 0 }));
  }

  // The ground itself, where the scan saw it and nothing of ours is on it.
  const side = (o: number) => land[o] - ground[o], hit = near(mask((o) => scan.hits[o]), 2);
  for (const sign of [1, -1]) add('ground', wide(mask((o) => hit[o] && !has[o] && !ours.wet[o] && sign * side(o) > L.tall), L.groundHalf), side, 4 * L.groundHalf ** 2);
  return { faults: faults.sort((a, b) => b.score - a.score), ground, stands };
}

/** From 300 m and a little above: its face, and some of its top. */
function scored(f: Fault): Fault {
  const across = Math.min((f.wide + f.long) / 2, 150), high = Math.abs(f.off);
  const seen = f.kind === 'step' ? f.long * high : f.kind === 'hangs' || f.kind === 'lies' ? f.area : f.kind === 'height' || f.kind === 'deck' || f.kind === 'ground' ? across * high : across * Math.min(high, 30) + Math.min(f.area, 5000) / 4;
  return { ...f, score: Math.round(seen * WEIGHT[f.kind] * (f.changed ? CHANGED : 1)) };
}

/** Takes out what stands alone, a bird or a speck, and fills the cells between the scan's points from beside them. */
function tidy(stands: Float32Array, { width: W, hits, high }: Seen) {
  const was = stands.slice(), round = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
  for (let o = 0; o < was.length; o++) {
    if (was[o] === was[o]) { if (round.filter((d) => Math.abs(was[o + d] - was[o]) < 8).length < 2) stands[o] = NaN; }
    else if (!hits[o] && high[o] !== high[o]) { const by = round.map((d) => was[o + d]).filter((y) => y === y); if (by.length > 3) stands[o] = middleOf(by); }
  }
}

/** The cells of each piece of a mask that hangs together. */
function* pieces(is: Uint8Array, W: number, H: number): Generator<number[]> {
  const left = is.slice();
  for (let first = 0; first < left.length; first++) {
    if (!left[first]) continue;
    const cells = [first];
    left[first] = 0;
    for (const o of cells) {
      const i = o % W;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = o + b * W + a; if (i + a >= 0 && i + a < W && q >= 0 && q < W * H && left[q]) { left[q] = 0; cells.push(q); } }
    }
    yield cells;
  }
}
