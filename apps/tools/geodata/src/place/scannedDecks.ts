// Bridges out of a laser scan: a grid of their decks' heights becomes decks with an underside, piers
// where a deck is well above what is under it, and the arches that a plan names. For scanBuildings.ts.
import { fillHoles, roofSolid, type Detail } from './scannedRoofs.ts';
import type { ScanGrid } from './lidar.ts';
import type { LowerDeck } from './scanned.ts';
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
export interface DeckPart { x: number; z: number; solid: Solid }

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

/**
 * A block that carries something, with a top of its own just under it: the game takes a point for inside when the first
 * face over it looks up (core citySolids.ts), and right over a pier is its deck's underside. top: the underside's height.
 */
function pier(s: Solid, x: number, z: number, turn: number, along: number, across: number, low: number, top: number) {
  const [c, d] = [Math.cos(turn), Math.sin(turn)], high = top - UNDER;
  block(s, x, z, turn, along, across, low, high);
  face(s, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): P => [x + a * along * c - b * across * d, high, z + a * along * d + b * across * c]), [0, 1, 0]);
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
 * Every bridge of a grid of decks. west, south: the area's corner, which the plan's places are not counted from.
 * blockOf: which block a place is in (m from that corner), below 65535, or undefined where nothing is wanted; else those of BLOCK, of each bridge by itself.
 */
export function deckParts(grid: ScanGrid, { piers, lower = [], detail }: { piers?: readonly XY[]; lower?: readonly LowerDeck[]; /** How closely a deck is followed, if not as a roof is. */ detail?: Detail }, { west, south }: { west: number; south: number }, triangulate: Triangulate, blockOf?: (x: number, z: number) => number | undefined): DeckPart[] {
  const { width: W, height: H, cell, top, sum, hits } = grid, parts: DeckPart[] = [], seen = new Uint8Array(W * H), has = (o: number) => top[o] === top[o];
  for (const deck of lower) parts.push(...deckParts(lowerDeck(grid, deck, west, south), {}, { west, south }, triangulate, blockOf));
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
    const whole = roofSolid({ width: w, height: h, cell, roof: deck, thick: THICK, detail, block: Uint16Array.from(deck, (_, o) => blockAt(o % w, Math.floor(o / w))) }, triangulate);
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
    /** The plan's piers under this deck: those of a bridge beside it say nothing of its own. */
    const named = (piers ?? []).map(([x, z]) => [x - west - i0 * cell, z - south - j0 * cell]).filter(([x, z]) => x >= 0 && z >= 0 && x < w * cell && z < h * cell && on(x, z) > -Infinity);
    for (const [x, z] of named) {
      const { turn, ways: [p, q] } = narrowest(x, z), aside = (p - q) / 2;
      spots.push({ x: x + aside * Math.cos(turn), z: z + aside * Math.sin(turn), turn, half: (p + q) / 2 });
    }
    for (let a = 0; a < (lengthwise ? w : h); a += 3) for (let b = 0; b < (lengthwise ? h : w); b++) {
      const x = ((lengthwise ? a : b) + 0.5) * cell, z = ((lengthwise ? b : a) + 0.5) * cell;
      if (!(on(x, z) > -Infinity) || spots.some((s) => Math.hypot(s.x - x, s.z - z) < PIER.apart)
        || named.some((p) => Math.hypot(p[0] - x, p[1] - z) < PIER.named)) continue;
      const { turn, ways: [p, q] } = narrowest(x, z);
      if (Math.abs(p - q) > 2 * cell || p + q < 2 || p + q > 70) continue;
      spots.push({ x, z, turn, half: (p + q) / 2 });
    }
    for (const { x, z, turn, half } of spots) {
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
  return parts;
}

/** What is this much lower than all but a share of what is round it, m, is no road: a gap between ties, a girder's foot at the edge. */
const SPECK = { under: 0.5, share: 1 / 6 };
/** What is less than this over the ground or the water near it is that, or a lorry or a sign on it, seen past a deck's edge, m; the side of the blocks in which the lowest ground is looked for. flat: a deck that is mostly no more than this over it was not there when the scan was flown, m. */
const LOW = { over: 5, block: 20, flat: 1 };
/** Smaller than this, and with road lower by UNDER_ROAD on all sides, it stands on the road: a machine house in a truss, a sign, m². */
const HOUSE = 300;
/** More than this between two cells side by side is a step in a road, m. */
const STEP = 1.2;

/**
 * Decks from what a scan has inside the outlines of bridges, where it does not mark them: without the
 * specks of water beside them (near: m) and what stands on them, narrower than twice `wide` (cars, lamps, trusses).
 * ground: given where the scan marks no decks, so that cars and trusses are among its points. Taking off the specks makes one block of cars that
 * stand near each other, and of a truss a roof, too wide to go: the road is then looked for again in the points themselves, those seen
 * through a truss too, less the ground and the water under it and the gaps in it. A bridge that has more steps then keeps its first look.
 */
export function clearDecks(top: Float32Array, W: number, H: number, inside: Uint8Array, ground?: Pick<ScanGrid, 'sum' | 'hits'>, near = 3, wide = 6) {
  const pass = (from: Float32Array, step: number, r: number, best: (a: number, b: number) => number) => {
    const to = new Float32Array(from.length).fill(NaN);
    for (let o = 0; o < from.length; o++) {
      const at = step === 1 ? o % W : Math.floor(o / W), end = step === 1 ? W : H;
      for (let k = -r; k <= r; k++) if (at + k >= 0 && at + k < end) { const v = from[o + k * step]; if (v === v) to[o] = to[o] === to[o] ? best(to[o], v) : v; }
    }
    return to;
  };
  const both = (from: Float32Array, r: number, best: (a: number, b: number) => number) =>
    // Left out at the end alone: round a corner between two roads too, a cell sees all that is so near.
    pass(pass(from, 1, r, best), W, r, best).map((y, o) => (inside[o] ? y : NaN));
  const clear = (from: Float32Array) => both(both(from, wide, Math.min), wide, Math.max), deck = clear(both(both(top, near, Math.max), near, Math.min));
  if (!ground) { top.set(deck); return; }
  const low = lowest(ground, W, H), road = top.map((y, o) => (y < deck[o] - UNDER_ROAD && !(y > low(o) + LOW.over) ? NaN : y));
  top.set(smoother(withoutHouses(clear(withoutSpecks(road, W, H, wide)), W, H), deck, low, W, H));
}

/** Of two looks at the same decks, for each bridge the one with fewer steps; `road` where they have as many. On a narrow footbridge what is at its edges outweighs its deck. One that is mostly as low as the water keeps `road`: its first look is the water; one that is the water itself goes. */
function smoother(road: Float32Array, deck: Float32Array, low: (o: number) => number, W: number, H: number): Float32Array {
  const seen = new Uint8Array(road.length), has = (o: number) => road[o] === road[o];
  for (let first = 0; first < road.length; first++) {
    if (seen[first] || !has(first)) continue;
    const cells = [first];
    let more = 0;
    seen[first] = 1;
    for (let n = 0; n < cells.length; n++) {
      const o = cells[n], x = o % W, z = Math.floor(o / W);
      for (const [q, is] of [[o + 1, x < W - 1], [o + W, z < H - 1], [o - 1, x > 0], [o - W, z > 0]] as const) {
        if (!is || !has(q)) continue;
        if (Math.abs(road[q] - road[o]) > STEP) more++;
        if (Math.abs(deck[q] - deck[o]) > STEP) more--;
        if (!seen[q]) { seen[q] = 1; cells.push(q); }
      }
    }
    if (cells.filter((o) => road[o] < low(o) + LOW.flat).length > cells.length / 2) for (const o of cells) road[o] = NaN;
    else if (more > 0 && cells.filter((o) => deck[o] > low(o) + LOW.over).length > cells.length / 2) for (const o of cells) road[o] = deck[o];
  }
  return road;
}

/** The lowest ground or water near a cell; NaN where there is none. */
function lowest({ sum, hits }: Pick<ScanGrid, 'sum' | 'hits'>, W: number, H: number): (o: number) => number {
  const w = Math.ceil(W / LOW.block), h = Math.ceil(H / LOW.block), lows = new Float32Array(w * h).fill(Infinity);
  const blockOf = (o: number) => [Math.floor(o % W / LOW.block), Math.floor(Math.floor(o / W) / LOW.block)];
  hits.forEach((n, o) => { if (n) { const [i, j] = blockOf(o), b = j * w + i; lows[b] = Math.min(lows[b], sum[o] / n); } });
  return (o) => {
    const [i, j] = blockOf(o);
    let low = Infinity;
    for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) low = Math.min(low, lows[b * w + a]);
    return low < Infinity ? low : NaN;
  };
}

/** Heights without the few that are lower than what is round them: one would lower all of the road near it. */
function withoutSpecks(from: Float32Array, W: number, H: number, r: number): Float32Array {
  return from.map((y, o) => {
    if (Number.isNaN(y)) return y;
    const x = o % W, z = Math.floor(o / W);
    let all = 0, lower = 0;
    for (let b = Math.max(0, z - r); b <= Math.min(H - 1, z + r); b++) for (let a = Math.max(0, x - r); a <= Math.min(W - 1, x + r); a++) {
      const v = from[b * W + a];
      if (v === v) { all++; if (v <= y + SPECK.under) lower++; }
    }
    return lower < all * SPECK.share ? NaN : y;
  });
}

/** What stands on the road and is too wide to go as a car does takes the road's height beside it; one on top of another, from the top down. */
function withoutHouses(deck: Float32Array, W: number, H: number): Float32Array {
  let gone = false;
  const seen = new Uint8Array(deck.length);
  for (let first = 0; first < deck.length; first++) {
    if (seen[first] || Number.isNaN(deck[first])) continue;
    const cells = [first], rim: number[] = [];
    let higher = false;
    seen[first] = 1;
    for (let n = 0; n < cells.length; n++) {
      const o = cells[n], x = o % W, z = Math.floor(o / W);
      for (const [q, is] of [[o - 1, x > 0], [o + 1, x < W - 1], [o - W, z > 0], [o + W, z < H - 1]] as const) {
        if (!is || Number.isNaN(deck[q])) continue;
        if (Math.abs(deck[q] - deck[o]) <= UNDER_ROAD) { if (!seen[q]) { seen[q] = 1; cells.push(q); } } else if (deck[q] < deck[o]) rim.push(deck[q]); else higher = true;
      }
    }
    if (higher || !rim.length || cells.length > HOUSE) continue;
    const road = rim.sort((a, b) => a - b)[rim.length >> 1];
    for (const o of cells) deck[o] = road;
    gone = true;
  }
  return gone ? withoutHouses(deck, W, H) : deck;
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
