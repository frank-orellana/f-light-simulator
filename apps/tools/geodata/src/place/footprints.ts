// Building outlines as boxes, for the places' own buildings (features.ts) and the streamed world's
// (openFreeMapBuildings.ts). An outline that is not a rectangle becomes a few boxes, each
// over its own part: the smallest rectangle around an L covers its yard and the neighbours in it. Then
// buildings that lie on one another, as public data has them, are told apart (separate).

import type { RoofShape } from './simCore.ts';

export type Point = [number, number];

/** x, z: its centre (m); the length, its longer side, runs along the heading (from +z towards +x). */
export interface Box { x: number; z: number; width: number; length: number; heading: number }

/** A box of a building: the walls' height, and a pitched roof's rise per metre of half its width; its shape, where it is not two slopes. */
export interface Part extends Box { eave: number; roof?: { slope: number; highest: number; shape?: RoofShape } }

/** One building's parts, the largest first; measured: its height is from the data, not a guess. */
export interface Footprint { parts: Part[]; measured: boolean }

/** How high a part's roof rises above its walls, m. */
export const rise = ({ width, roof }: Part) => (roof ? Math.min(roof.highest, width / 2 * roof.slope) : 0);

/** An outline filling this share of the rectangle around it is that rectangle. */
const FULL = 0.78;
/** The least side of a box, m. */
const LEAST_SIDE = 1.5;
/** The most boxes for a building, and the least empty ground, as a share of its outline, worth a cut: more for a large one (m²), such as a terminal. */
const LARGE = 1500, detail = (outline: number) => (outline < LARGE ? { most: 4, share: 0.14 } : { most: 12, share: 0.02 });
const size = (b: Box) => b.width * b.length;

const area = (points: readonly Point[]) => Math.abs(points.reduce((sum, [x, z], i) => {
  const [a, b] = points[(i + 1) % points.length];
  return sum + x * b - a * z;
}, 0)) / 2;

/** Convex hull (monotone chain), counter-clockwise. */
function hull(points: readonly Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

/** The box between these sides, along and across the heading: its length made the longer one. */
function boxOf(heading: number, a0: number, a1: number, c0: number, c1: number): Box {
  const sin = Math.sin(heading), cos = Math.cos(heading), a = (a0 + a1) / 2, c = (c0 + c1) / 2;
  const turned = c1 - c0 > a1 - a0, turn = heading + (turned ? Math.PI / 2 : 0);
  return {
    x: a * sin + c * cos, z: a * cos - c * sin,
    width: turned ? a1 - a0 : c1 - c0, length: turned ? c1 - c0 : a1 - a0,
    heading: ((turn % Math.PI) + Math.PI) % Math.PI, // a box looks the same turned half round
  };
}

/** The smallest rectangle around the points: one of its sides lies on a hull edge. */
export function rectangle(points: readonly Point[]): Box {
  const h = hull(points);
  let best: Box = { x: 0, z: 0, width: 0, length: 0, heading: 0 }, least = Infinity;
  for (let i = 0; i < h.length; i++) {
    const [ax, az] = h[i], [bx, bz] = h[(i + 1) % h.length];
    const heading = Math.atan2(bx - ax, bz - az), sin = Math.sin(heading), cos = Math.cos(heading);
    let a0 = Infinity, a1 = -Infinity, c0 = Infinity, c1 = -Infinity;
    for (const [x, z] of h) {
      const along = x * sin + z * cos, across = x * cos - z * sin;
      a0 = Math.min(a0, along); a1 = Math.max(a1, along);
      c0 = Math.min(c0, across); c1 = Math.max(c1, across);
    }
    if ((a1 - a0) * (c1 - c0) >= least) continue;
    least = (a1 - a0) * (c1 - c0);
    best = boxOf(heading, a0, a1, c0, c1);
  }
  return best;
}

/** The outline without the corners that lie within this many metres of the line past them. */
function simple(points: readonly Point[], near: number): Point[] {
  const out = [...points];
  for (;;) {
    let least = near, at = -1;
    for (let i = 0; i < out.length && out.length > 4; i++) {
      const [ax, az] = out[(i || out.length) - 1], [x, z] = out[i], [bx, bz] = out[(i + 1) % out.length];
      const long = Math.hypot(bx - ax, bz - az);
      const off = long ? Math.abs((bx - ax) * (z - az) - (bz - az) * (x - ax)) / long : Math.hypot(x - ax, z - az);
      if (off < least) { least = off; at = i; }
    }
    if (at < 0) return out;
    out.splice(at, 1);
  }
}

/** The part of an outline on the left of the line through (x, z) along (dx, dz). */
function side(points: readonly Point[], [x, z]: Point, [dx, dz]: Point): Point[] {
  const out: Point[] = [], left = (p: Point) => dx * (p[1] - z) - dz * (p[0] - x);
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length], s = left(p), t = left(q);
    // One on the line goes with the wall it ends: the other half's walls along the line are not this one's.
    if (s > 1e-9 || (s >= -1e-9 && (t > 1e-9 || left(points[(i || points.length) - 1]) > 1e-9))) out.push(p);
    if ((s > 1e-9 && t < -1e-9) || (s < -1e-9 && t > 1e-9)) out.push([p[0] + s / (s - t) * (q[0] - p[0]), p[1] + s / (s - t) * (q[1] - p[1])]);
  });
  return out;
}

interface Piece { points: Point[]; box: Box }
const piece = (points: Point[]): Piece => ({ points, box: rectangle(points) });

interface Cut { gain: number; halves: [Piece, Piece] }
/**
 * The cut in two that saves the most empty ground in the rectangles around: from an inner corner, on
 * along a wall or between the two. ahead: counting the next cut of each half too, as a U's first saves nothing.
 */
function cut({ points, box }: Piece, ahead = false): Cut | undefined {
  const turn = Math.sign(points.reduce((sum, [x, z], i) => {
    const [a, b] = points[(i + 1) % points.length];
    return sum + x * b - a * z;
  }, 0));
  let best: Cut | undefined;
  points.forEach((p, i) => {
    const before = points[(i || points.length) - 1], after = points[(i + 1) % points.length];
    const way = (from: Point, to: Point): Point => {
      const long = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      return [(to[0] - from[0]) / long, (to[1] - from[1]) / long];
    };
    const a = way(before, p), b = way(p, after);
    if ((a[0] * b[1] - a[1] * b[0]) * turn > -0.05) return; // an outer corner, or none to speak of
    for (const along of [a, b, way(b, a)]) {
      const one = side(points, p, along), other = side(points, p, [-along[0], -along[1]]);
      if (one.length < 3 || other.length < 3 || Math.min(area(one), area(other)) < 1) continue;
      const halves: [Piece, Piece] = [piece(one), piece(other)];
      let gain = size(box) - size(halves[0].box) - size(halves[1].box);
      if (ahead) for (const half of halves) gain += 0.9 * (cut(half)?.gain ?? 0); // a cut that saves it now comes first
      gain += 1e-3 * Math.abs(size(halves[0].box) - size(halves[1].box)); // of two alike, the one that keeps the long part whole
      if (gain > (best?.gain ?? 0)) best = { gain, halves };
    }
  });
  return best;
}

/**
 * The outline as boxes, the largest first: one for a plain building, two or three for an L or a U,
 * which do not overlap; those of a bent one each run its own part's way. It is cut in two from its
 * inner corners, where that saves the most empty ground, until little is left to save.
 */
export function boxes(points: readonly Point[]): Box[] {
  const whole = area(points), first = piece([...points]);
  if (whole >= FULL * size(first.box)) return [first.box];
  const { most, share } = detail(whole);
  const pieces = [piece(simple(points, whole < LARGE ? 0.4 : 0.8))];
  const least = share * whole;
  const next = (p: Piece) => {
    const now = cut(p);
    return now && now.gain > least ? now : cut(p, true);
  };
  const cuts = [next(pieces[0])];
  while (pieces.length < most) {
    let at = -1;
    cuts.forEach((c, i) => { if (c && c.gain > (cuts[at]?.gain ?? least)) at = i; });
    if (at < 0) break;
    const { halves } = cuts[at]!;
    pieces.splice(at, 1, ...halves);
    cuts.splice(at, 1, ...halves.map(next));
  }
  const out = pieces.map((p) => p.box).filter((b) => b.width >= LEAST_SIDE).sort((a, b) => size(b) - size(a));
  return out.length ? out : [first.box];
}

// --- Buildings on one another ------------------------------------------------------------

const corners = ({ x, z, width, length, heading }: Box): Point[] => {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => {
    const across = i * width / 2, along = j * length / 2;
    return [x + along * sin + across * cos, z + along * cos - across * sin];
  });
};

/** The ground two boxes share, m². */
export function shared(a: Box, b: Box): number {
  let out = corners(a);
  const by = corners(b);
  for (let i = 0; i < 4 && out.length; i++) {
    const [px, pz] = by[i], [qx, qz] = by[(i + 1) % 4], from = out;
    const side = ([x, z]: Point) => (qx - px) * (z - pz) - (qz - pz) * (x - px);
    out = [];
    from.forEach((p, k) => {
      const q = from[(k + 1) % from.length], s = side(p), t = side(q);
      if (s >= 0) out.push(p);
      if (s * t < 0) out.push([p[0] + s / (s - t) * (q[0] - p[0]), p[1] + s / (s - t) * (q[1] - p[1])]);
    });
  }
  return out.length > 2 ? area(out) : 0;
}

/** Cuts from the box the end or side the other covers; false where that would lose much more than is covered. */
function trim(box: Box, other: Box): boolean {
  const turn = other.heading - box.heading;
  if (Math.abs(Math.sin(2 * turn)) > 0.12) return false; // only square to it, or nearly
  const sin = Math.sin(box.heading), cos = Math.cos(box.heading), dx = other.x - box.x, dz = other.z - box.z;
  const along = dx * sin + dz * cos, across = dx * cos - dz * sin, same = Math.abs(Math.cos(turn)) > 0.7;
  const halfA = (same ? other.length : other.width) / 2, halfC = (same ? other.width : other.length) / 2;
  const L = box.length / 2, W = box.width / 2;
  const a0 = Math.max(-L, along - halfA), a1 = Math.min(L, along + halfA), c0 = Math.max(-W, across - halfC), c1 = Math.min(W, across + halfC);
  if (a1 <= a0 || c1 <= c0) return false;
  const covered = (a1 - a0) * (c1 - c0), NEAR = 0.05;
  const cuts = [
    ...(a0 <= -L + NEAR ? [[a1, L, -W, W]] : []), ...(a1 >= L - NEAR ? [[-L, a0, -W, W]] : []),
    ...(c0 <= -W + NEAR ? [[-L, L, c1, W]] : []), ...(c1 >= W - NEAR ? [[-L, L, -W, c0]] : []),
  ].filter(([p, q, r, s]) => Math.min(q - p, s - r) >= LEAST_SIDE)
    .sort((p, q) => (q[1] - q[0]) * (q[3] - q[2]) - (p[1] - p[0]) * (p[3] - p[2]));
  if (!cuts.length) return false;
  const [p, q, r, s] = cuts[0];
  if (size(box) - (q - p) * (s - r) - covered > 0.2 * size(box)) return false;
  const next = boxOf(box.heading, p, q, r, s);
  Object.assign(box, next, { x: box.x + next.x, z: box.z + next.z });
  return true;
}

/** Sets a box back a little on every side when a wall of it is in the plane of one of the other's: a tower on its block. */
function setBack(box: Box, other: Box): void {
  const BACK = 0.2, turn = other.heading - box.heading;
  if (Math.abs(Math.sin(2 * turn)) > 0.05 || Math.min(box.width, box.length) < 4) return;
  const sin = Math.sin(box.heading), cos = Math.cos(box.heading), dx = other.x - box.x, dz = other.z - box.z;
  const same = Math.abs(Math.cos(turn)) > 0.7, flush = (off: number, half: number, others: number) =>
    Math.min(Math.abs(off + others - half), Math.abs(off - others + half)) < BACK;
  if (flush(dx * sin + dz * cos, box.length / 2, (same ? other.length : other.width) / 2)
    || flush(dx * cos - dz * sin, box.width / 2, (same ? other.width : other.length) / 2)) {
    box.width -= 2 * BACK;
    box.length -= 2 * BACK;
  }
}

/**
 * Tells apart buildings that lie on one another (changing their parts): a part hidden in another
 * building goes, and of two that overlap, square to each other, the lower one is cut back. A tower
 * on a lower block stays, its walls out of the block's planes. A building left with no parts was hidden whole.
 */
export function separate(buildings: readonly Footprint[]): void {
  const CELL = 60, cells = new Map<string, Set<number>>();
  const each = (part: Part, reach: number, visit: (key: string) => void) => {
    const r = Math.hypot(part.width, part.length) / 2 + reach;
    for (let i = Math.floor((part.x - r) / CELL); i <= Math.floor((part.x + r) / CELL); i++) {
      for (let j = Math.floor((part.z - r) / CELL); j <= Math.floor((part.z + r) / CELL); j++) visit(`${i},${j}`);
    }
  };
  buildings.forEach((b, n) => {
    for (const part of b.parts) each(part, 0, (key) => {
      const cell = cells.get(key);
      if (cell) cell.add(n); else cells.set(key, new Set([n]));
    });
  });
  const near = (part: Part, own: number) => {
    const found = new Set<number>();
    each(part, 0, (key) => { for (const n of cells.get(key) ?? []) if (n !== own) found.add(n); });
    return [...found].sort((a, b) => a - b);
  };
  // Smallest first, so that of two nearly alike the larger stays.
  const order = buildings.flatMap((b, n) => b.parts.map((part) => ({ part, n }))).sort((a, b) => size(a.part) - size(b.part));
  for (const { part, n } of order) {
    const hidden = near(part, n).some((m) => {
      let covered = 0, top = Infinity;
      for (const other of buildings[m].parts) {
        const on = shared(part, other);
        if (on > 0.05 * size(part)) { covered += on; top = Math.min(top, other.eave); }
      }
      if (covered < 0.9 * size(part)) return false;
      // A guessed height says nothing of whether it stands out above the other.
      return !buildings[n].measured || part.eave <= top + 0.5;
    });
    if (hidden) buildings[n].parts.splice(buildings[n].parts.indexOf(part), 1);
  }
  buildings.forEach((b, n) => {
    for (const part of b.parts) for (const m of near(part, n)) {
      if (m < n) continue;
      for (const other of buildings[m].parts) {
        if (shared(part, other) < 0.1) continue;
        const first = part.eave !== other.eave ? part.eave < other.eave : size(part) < size(other);
        const [low, high] = first ? [part, other] : [other, part];
        if (trim(low, high) || trim(high, low)) continue;
        if (size(part) < size(other)) setBack(part, other); else setBack(other, part);
      }
    }
  });
}

/**
 * Runs the pitched roof of a wing on into the largest part it stands against, until its ridge
 * meets that roof's slope: it would end in a gable standing on the other's eaves.
 */
export function joinRoofs({ parts: [main, ...wings] }: Footprint): void {
  if (!main?.roof || main.roof.shape) return;
  const slope = rise(main) / (main.width / 2);
  for (const wing of wings) {
    if (!wing.roof || wing.roof.shape || slope <= 0 || Math.abs(Math.cos(wing.heading - main.heading)) > 0.1) continue;
    // From the wing's middle, how far the main part's near wall is, along the wing.
    const sin = Math.sin(wing.heading), cos = Math.cos(wing.heading);
    const to = (main.x - wing.x) * sin + (main.z - wing.z) * cos;
    const aside = Math.abs((main.x - wing.x) * cos - (main.z - wing.z) * sin);
    if (Math.abs(Math.abs(to) - main.width / 2 - wing.length / 2) > 0.5 || aside > main.length / 2) continue;
    const more = Math.min(main.width / 2, rise(wing) / slope), way = Math.sign(to);
    wing.x += way * more / 2 * sin;
    wing.z += way * more / 2 * cos;
    wing.length += more;
  }
}
