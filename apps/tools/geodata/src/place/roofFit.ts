// The roofs over one box of a building, from a laser scan's points on it: how high its walls and its
// ridge are, which way the ridge runs, and which of the simulator's few roofs it is nearest to. Each kind
// is laid over the points both ways and the one that lies closest wins, a plain one unless another is
// clearly better: a tree over a corner, a chimney or a plane on the apron must not bend it. Where none
// lies well, the box is cut in two where that helps most, and so on, up to a few: wings and porches.
import type { Box } from './footprints.ts';
import type { RoofShape } from './simCore.ts';

/** Points, three numbers each: x, z and height, in the box's frame. */
export type Points = readonly number[];

export interface RoofFit {
  /** The box, its ridge along the length (a lean-to's high side at its +x): turned where the ridge runs the other way, so the length may be the shorter side. */
  box: Box;
  /** Above the ground: the walls' top, and the roof's highest line above that, m (0: flat). */
  eave: number; rise: number;
  shape?: RoofShape;
  /** How many points it is from, how far they are off it (the middle one), m, and the share that lie on it. */
  points: number; off: number; on: number;
}

/** What is left out along the walls, m: gutters, and what the outline is off by. */
const EDGE = 0.5;
/** A point this near the roof is on it, m; farther than FAR it counts no more than that. */
const ON = 0.3, FAR = 0.6;
/** The least that says anything: points, points a square metre, the share of the roof they cover and of them that lie on it. */
const LEAST = { points: 40, density: 1.5, cover: 0.7, on: 0.6 };
/** Walls and slopes that are believed: m, and rise per metre. An arch may stand on the ground. */
const LOWEST = 1.8, HIGHEST = 40, STEEPEST = 1.4;
/** A roof that rises less than this is flat, m. */
const LEAST_RISE = 0.2;
/** How much closer than a flat roof another must lie, and than a gable an arch, as a share; and at least this, m. */
const BETTER = 0.2, ROUNDER = 0.15, CLOSER = 0.015;
/** How far a ridge may be from the outline's middle, m: the outline is off by as much, so the box moves there. */
const MOST_OFF = 2;
/** A roof this close to its points needs no cut, m; where one roof would do, a cut must bring them this share closer. The least side of what is cut, m, and how often one is. */
const CLOSE = 0.08, CUT_BETTER = 0.35, LEAST_CUT = 2.2, CUTS = 3;
/** The least of the building's ground that its cut boxes must still stand on. */
const KEPT = 0.85;
/** The most of a building's ground that a corner of many small roofs may take, which is given the nearest one roof: the rest must not be lost for it. */
const ROUGH = 0.15;
/** The narrowest arch, m: over less, a dormer or a bent roof passes for one. */
const NARROWEST_ARCH = 5;
/** Points enough to try a cut with. */
const ENOUGH = 500;
/** Cells the ground covered is counted in, m. */
const CELL = 1;

const median = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];

/** Points on a box in its own axes, m from its middle, and their heights above the ground. */
interface Own { across: number[]; along: number[]; up: number[] }

/** c and k with c + k f(t) nearest to the heights, by the sum of distances: outliers hardly pull it. */
function lineThrough(f: Float64Array, h: readonly number[]): [c: number, k: number] {
  let c = 0, k = 0;
  for (let round = 0; round < 25; round++) {
    let w = 0, wf = 0, wh = 0, wff = 0, wfh = 0;
    for (let i = 0; i < h.length; i++) {
      const by = round ? 1 / Math.max(0.03, Math.abs(h[i] - c - k * f[i])) : 1;
      w += by; wf += by * f[i]; wh += by * h[i]; wff += by * f[i] * f[i]; wfh += by * f[i] * h[i];
    }
    const det = w * wff - wf * wf;
    k = det > 1e-9 * w * w ? (w * wfh - wf * wh) / det : 0;
    c = (wh - k * wf) / w;
  }
  return [c, k];
}

/** How high an arch is over t (-1..1 across it), of a rise that is this share of its half width: 0 at its walls, that share in the middle. */
function arch(t: number, steep: number) {
  const radius = (1 + steep * steep) / (2 * steep);
  return Math.sqrt(Math.max(0, radius * radius - t * t)) - radius + steep;
}

/** A roof laid over points: cost, how far they are off it on average, m; turns: quarter turns the box makes for it; moved: how far across its ridge. */
interface Laid { cost: number; eave: number; rise: number; shape?: RoofShape; turns: number; moved: number; at: (i: number) => number }

/** The nearest roof to the points on a box of these sides. isWhole: not cut, so its ridge may be off its middle, and it may be an arch. */
function layRoof(width: number, length: number, { across, along, up }: Own, isWhole: boolean): Laid {
  const n = up.length;
  const lay = (roof: Omit<Laid, 'cost'>): Laid => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Math.min(FAR, Math.abs(up[i] - roof.at(i)));
    return { ...roof, cost: sum / n };
  };
  const middle = median([...up]), flat = lay({ eave: middle, rise: 0, turns: 0, moved: 0, at: () => middle });
  let slanted: Laid | undefined, round: Laid | undefined;
  for (const [turn, list, half] of [[0, across, width / 2], [1, along, length / 2]] as const) {
    const t = Float64Array.from(list, (v) => v / half), [c, k] = lineThrough(t, up);
    const gable = (moved: number) => {
      const f = t.map((v) => 1 - Math.abs(v - moved / half)), [eave, rise] = lineThrough(f, up);
      return lay({ eave, rise, turns: turn, moved, at: (i) => eave + rise * f[i] });
    };
    // Turned by a quarter, what was the box's +z is its +x; by two more, the other side is.
    const roofs = [lay({ eave: c - Math.abs(k), rise: 2 * Math.abs(k), shape: 'lean', turns: turn + (k < 0 ? 2 : 0), moved: 0, at: (i) => c + k * t[i] }), gable(0)];
    if (isWhole && roofs[1].cost > CLOSE) for (let by = 0.25; by <= Math.min(MOST_OFF, half / 3); by += 0.25) roofs.push(gable(by), gable(-by));
    for (const roof of roofs) {
      if (roof.rise < LEAST_RISE || roof.rise > STEEPEST * (roof.shape ? 2 * half : half)) continue;
      if (!slanted || roof.cost < slanted.cost) slanted = roof;
    }
    if (isWhole && 2 * half >= NARROWEST_ARCH) for (let steep = 0.3; steep <= 1.001; steep += 0.05) {
      const over = t.map((v) => half * arch(v, steep)), low = median(up.map((v, i) => v - over[i]));
      const roof = lay({ eave: low, rise: steep * half, shape: 'round', turns: turn, moved: 0, at: (i) => low + over[i] });
      if (!round || roof.cost < round.cost) round = roof;
    }
  }
  const beats = (a: Laid | undefined, b: Laid, share: number): a is Laid => !!a && a.cost < (1 - share) * b.cost && a.cost < b.cost - CLOSER;
  const best = beats(slanted, flat, BETTER) ? slanted : flat;
  return beats(round, best, ROUNDER) ? round : best;
}

/** The box that `width` by `length` about (across, along) of this one is. */
const boxIn = (box: Box, across: number, along: number, width: number, length: number): Box => {
  const sin = Math.sin(box.heading), cos = Math.cos(box.heading);
  return { x: box.x + across * cos + along * sin, z: box.z - across * sin + along * cos, width, length, heading: box.heading };
};

/** The points within a box, less its edge. */
function pointsOn(box: Box, points: Points, ground: number, edge = EDGE): Own {
  const sin = Math.sin(box.heading), cos = Math.cos(box.heading), own: Own = { across: [], along: [], up: [] };
  for (let i = 0; i < points.length; i += 3) {
    const dx = points[i] - box.x, dz = points[i + 1] - box.z, across = dx * cos - dz * sin, along = dx * sin + dz * cos;
    if (Math.abs(across) > box.width / 2 - edge || Math.abs(along) > box.length / 2 - edge) continue;
    own.across.push(across); own.along.push(along); own.up.push(points[i + 2] - ground);
  }
  return own;
}

/** How many cells of a box have points, by column across it and by row along it, and in all. */
function coverOf({ width, length }: Box, { across, along }: Own, edge: number) {
  const w = width - 2 * edge, l = length - 2 * edge, cols = Math.max(1, Math.round(w / CELL)), rows = Math.max(1, Math.round(l / CELL));
  const seen = new Uint8Array(cols * rows), byCol = new Array<number>(cols).fill(0), byRow = new Array<number>(rows).fill(0);
  let all = 0;
  for (let i = 0; i < across.length; i++) {
    const c = Math.min(cols - 1, Math.floor((across[i] / w + 0.5) * cols)), r = Math.min(rows - 1, Math.floor((along[i] / l + 0.5) * rows));
    if (seen[r * cols + c]) continue;
    seen[r * cols + c] = 1; byCol[c]++; byRow[r]++; all++;
  }
  return { cols, rows, byCol, byRow, share: all / cols / rows };
}

/** A box less the strips along its sides that have hardly a point: what is cut off a building may be part yard. */
function trimmed(box: Box, points: Points, ground: number): Box {
  const own = pointsOn(box, points, ground, 0), { cols, rows, byCol, byRow } = coverOf(box, own, 0);
  const span = (list: number[], of: number, long: number): [number, number] => {
    const most = Math.max(...list), full = (n: number) => n >= 0.5 * most && n >= 0.2 * of;
    const from = list.findIndex(full), to = list.length - 1 - [...list].reverse().findIndex(full);
    return from < 0 ? [-long / 2, long / 2] : [from / list.length * long - long / 2, (to + 1) / list.length * long - long / 2];
  };
  const [a, b] = span(byCol, rows, box.width), [c, d] = span(byRow, cols, box.length);
  return boxIn(box, (a + b) / 2, (c + d) / 2, b - a, d - c);
}

/** A box's roof, whether or not it is good enough. */
interface Tried { box: Box; laid: Laid; own: Own }
function tried(box: Box, points: Points, ground: number, isWhole: boolean): Tried | undefined {
  if (Math.min(box.width, box.length) < 2 * EDGE + 0.8) return undefined;
  const own = pointsOn(box, points, ground);
  return own.up.length < 10 ? undefined : { box, own, laid: layRoof(box.width, box.length, own, isWhole) };
}

/** A tried roof as it goes in the file; undefined: its points say too little, or (unless it may be rough) lie too far off it. */
function believed({ box, laid, own }: Tried, rough = false): RoofFit | undefined {
  const n = own.up.length, ground = (box.width - 2 * EDGE) * (box.length - 2 * EDGE);
  if (n < LEAST.points || n < LEAST.density * ground || coverOf(box, own, EDGE).share < LEAST.cover) return undefined;
  const off = own.up.map((v, i) => Math.abs(v - laid.at(i))), on = off.filter((d) => d < ON).length / n;
  if (!rough && on < LEAST.on || laid.eave < (laid.shape === 'round' ? -LEAST_RISE : LOWEST) || laid.eave + laid.rise > HIGHEST) return undefined;
  const sideways = laid.turns % 2 === 1, { x, z } = boxIn(box, sideways ? 0 : laid.moved, sideways ? laid.moved : 0, 1, 1);
  return {
    box: { x, z, width: sideways ? box.length : box.width, length: sideways ? box.width : box.length, heading: (box.heading + laid.turns * Math.PI / 2) % (2 * Math.PI) },
    eave: Math.max(0, laid.eave), rise: laid.rise, ...(laid.shape && { shape: laid.shape }), points: n, off: median(off), on,
  };
}

/** The two boxes of the cut that brings the points closest to their roofs, and how far off they are then, m. */
function bestCut(box: Box, points: Points, ground: number): { parts: Box[]; cost: number } | undefined {
  const own = pointsOn(box, points, ground, 0).up.length, step = 3 * Math.max(1, Math.floor(own / ENOUGH)), some: number[] = [];
  const near = Math.hypot(box.width, box.length) / 2;
  for (let i = 0, n = 0; i < points.length; i += 3) {
    if (Math.abs(points[i] - box.x) < near && Math.abs(points[i + 1] - box.z) < near && 3 * n++ % step === 0) some.push(points[i], points[i + 1], points[i + 2]);
  }
  const all = pointsOn(box, some, ground, 0).up.length;
  let best: { parts: Box[]; cost: number } | undefined;
  for (const lengthways of [false, true]) {
    const long = lengthways ? box.length : box.width;
    for (let at = LEAST_CUT; at <= long - LEAST_CUT; at += 0.5) {
      const parts = [[-long / 2, at - long / 2], [at - long / 2, long / 2]].map(([from, to]) => trimmed(
        lengthways ? boxIn(box, 0, (from + to) / 2, box.width, to - from) : boxIn(box, (from + to) / 2, 0, to - from, box.length), points, ground));
      let sum = 0, n = 0, under = 0;
      for (const part of parts) {
        const roof = tried(part, some, ground, false);
        if (!roof) { n = 0; break; }
        sum += roof.laid.cost * roof.own.up.length;
        n += roof.own.up.length;
        under += pointsOn(part, some, ground, 0).up.length;
      }
      if (!n) continue;
      const bare = 1 - Math.min(1, under / all), cost = (1 - bare) * sum / n + bare * FAR; // what no box is under counts as far off
      if (!best || cost < best.cost) best = { parts, cost };
    }
  }
  return best;
}

/**
 * The roofs over a box, from the points on it (others are passed over), `ground` high where it stands:
 * one, or a few side by side where it is not one building's plain roof, the largest first. None where the
 * points say too little, or no plain roofs lie near most of them.
 */
export function fitRoofs(box: Box, points: Points, ground: number, cuts = CUTS): RoofFit[] {
  const whole = tried(box, points, ground, cuts === CUTS);
  if (!whole) return [];
  const one = believed(whole);
  // Of a piece, its nearest roof at least: whether the building can do with that is seen at the end.
  const alone = one ?? (cuts < CUTS ? believed(whole, true) : undefined), asOne = alone ? [alone] : [];
  if (one && whole.laid.cost <= CLOSE || !cuts) return asOne;
  const cut = bestCut(box, points, ground);
  if (cut && cut.cost < (one ? 1 - CUT_BETTER : 1) * whole.laid.cost) {
    const parts = cut.parts.map((part) => fitRoofs(part, points, ground, cuts - 1));
    const size = (list: RoofFit[]) => list.reduce((sum, { box: b }) => sum + b.width * b.length, 0), all = parts.flat();
    const stands = size(all), rough = size(all.filter((p) => p.on < LEAST.on)), most = one ? 0 : cuts < CUTS ? 1 : ROUGH, full = box.width * box.length * coverOf(box, pointsOn(box, points, ground, 0), 0).share;
    if (parts.every((p) => p.length) && stands >= KEPT * full && rough <= most * stands) return all.sort((a, b) => b.box.width * b.box.length - a.box.width * a.box.length);
  }
  return asOne;
}
