// Bridges out of a laser scan: a grid of their decks' heights becomes decks with an underside, piers
// where a deck is well above what is under it, and the arches that a plan names. For scanBuildings.ts.
import { fillHoles, roofSolid } from './scannedRoofs.ts';
import type { ScanGrid } from './lidar.ts';
import type { Arches } from './scanned.ts';
import type { Solid } from './solid.ts';

/** A deck's own depth, m. */
const THICK = 1.6;
/** Decks smaller than this are left out, m². */
const LEAST = 80;
/** A pier's distance to the next one, its thickness, how much of the deck's width it takes, and the least height under a deck that has them, m. */
const PIER = { apart: 40, thick: 1.8, part: 0.75, over: 4 };
/** Piers go on under the ground or the water by this, m. */
const DEEP = 3;
/** The side of the blocks that a long bridge is cut into, m: a tile holds what is near its middle. */
const BLOCK = 300;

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
    for (const t of n === a.spans - 1 ? [-span / 2, span / 2] : [-span / 2]) block(solid, t * dx, t * dz, turn, a.pier / 2, half + 0.4, -DEEP, deck(t));
    return { x: a.from[0] + dx * s, z: a.from[1] + dz * s, solid };
  });
}

/** Every bridge of a grid of decks. west, south: the area's corner, which the plan's arches are not counted from. */
export function deckParts(grid: ScanGrid, arches: readonly Arches[], { west, south }: { west: number; south: number }, triangulate: Triangulate): DeckPart[] {
  const { width: W, height: H, cell, top, sum, hits } = grid, parts: DeckPart[] = [], seen = new Uint8Array(W * H), has = (o: number) => top[o] === top[o];
  const own = arches.map((a) => ({ ...a, from: [a.from[0] - west, a.from[1] - south] as XY, to: [a.to[0] - west, a.to[1] - south] as XY }));
  const arched = (x: number, z: number) => own.some(({ from, to, width }) => {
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
    const blockAt = (i: number, j: number) => Math.floor(j * cell / BLOCK) * across + Math.floor(i * cell / BLOCK);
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
    for (let a = 0; a < (lengthwise ? w : h); a += 3) for (let b = 0; b < (lengthwise ? h : w); b++) {
      const x = ((lengthwise ? a : b) + 0.5) * cell, z = ((lengthwise ? b : a) + 0.5) * cell;
      if (!(on(x, z) > -Infinity) || spots.some((s) => Math.hypot(s.x - x, s.z - z) < PIER.apart)) continue;
      // Its narrowest way over is the deck's width there.
      let best: { turn: number; ways: number[] } | undefined;
      for (let k = 0; k < 16; k++) { const turn = k * Math.PI / 16, ways = chord(x, z, turn); if (!best || ways[0] + ways[1] < best.ways[0] + best.ways[1]) best = { turn, ways }; }
      const [p, q] = best!.ways;
      if (Math.abs(p - q) > 2 * cell || p + q < 2 || p + q > 70) continue;
      spots.push({ x, z, turn: best!.turn, half: (p + q) / 2 });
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
      if (up - floor > PIER.over) block(of(x, z), x, z, turn, half * PIER.part, PIER.thick / 2, floor - DEEP, up + 0.5);
    }
    for (const s of blocks.values()) {
      const middle = (k: 0 | 2) => { const v = s.points.map((p) => p[k]); return (v.reduce((a, b) => Math.min(a, b)) + v.reduce((a, b) => Math.max(a, b))) / 2; }, x = middle(0), z = middle(2);
      parts.push({ x: x + i0 * cell, z: z + j0 * cell, solid: { points: s.points.map(([a, y, b]) => [a - x, y, b - z]), triangles: s.triangles } });
    }
  }
  const road = (x: number, z: number) => { const y = top[Math.floor(z / cell) * W + Math.floor(x / cell)]; return y === y ? y : undefined; };
  return [...parts, ...own.flatMap((a) => archParts(a, road))];
}

/**
 * Decks from what a scan has inside the outlines of bridges, where it does not mark them: without the
 * specks of water beside them (near: m) and what stands on them, narrower than twice `wide` (cars, lamps, trusses).
 */
export function clearDecks(top: Float32Array, W: number, H: number, inside: Uint8Array, near = 3, wide = 6) {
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
  top.set(both(both(both(both(top, near, Math.max), near, Math.min), wide, Math.min), wide, Math.max));
}
