// Solids that fill their box only in part, for the physics (world.ts): a ball, or a stretch between
// two ends, each round or square-edged, that may narrow and shift on the way: a post, a cone, a bar, a
// piece of a fuselage, a swept wing. A round one may be hollow: a pipe, a tyre, a hoop, open all through. One is told by its distance from the middle, so it is hit where
// it is drawn, and stands for the two boxes or more that came near it.
// All in the box's own axes, from its middle. Allocation-free where a point is checked.
import { setVec, type Vec3 } from './math.ts';

/** One end of a stretch: its middle and half its size, along the two other axes in their order (x before y before z), m. */
export interface ShapeEnd { at: readonly [number, number]; half: readonly [number, number]; /** The hole's half size, of a hollow round one: both its ends have it. */ hole?: readonly [number, number] }
/** along: the axis it goes along (0 x, 1 y, 2 z), from ends[0] at the low side of the box to ends[1] at the high one. round: a circle or an ellipse across. */
export type SolidShape = { ball: true } | { ball?: undefined; along: 0 | 1 | 2; round?: boolean; ends: readonly [ShapeEnd, ShapeEnd] };

/** A stretch reaches this far past its ends, m: no gap where the next one goes on. */
export const SEAM = 1e-6;

/** The faces of a box, as ways out: a stretch has them too; a round one's side counts as the first across. */
const faceOf = (axis: number, high: boolean) => (axis === 1 ? (high ? 0 : 1) : axis === 0 ? (high ? 3 : 2) : high ? 5 : 4);
const TOP = 0, BOTTOM = 1;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where the stretch is at t of its way: its middle and half sizes across, and how they change over a metre. */
const across = { c: [0, 0], r: [0, 0], dc: [0, 0], dr: [0, 0] };
function cut(s: Exclude<SolidShape, { ball: true }>, long: number, t: number, hole = false) {
  const [a, b] = s.ends, from = hole ? a.hole! : a.half, to = hole ? b.hole! : b.half;
  for (let i = 0; i < 2; i++) {
    across.c[i] = lerp(a.at[i], b.at[i], t);
    across.r[i] = lerp(from[i], to[i], t);
    across.dc[i] = (b.at[i] - a.at[i]) / long;
    across.dr[i] = (to[i] - from[i]) / long;
  }
}

const gradient: Vec3 = [0, 0, 0];
/** How far out of a round shape a point is, as a share of its size there less 1 (below 0: inside); the way it grows into gradient, per m. hole: of its hole. */
function roundness(s: SolidShape, half: Vec3, p: Vec3, hole = false): number {
  if (s.ball) {
    const x = p[0] / half[0], y = p[1] / half[1], z = p[2] / half[2], far = Math.sqrt(x * x + y * y + z * z);
    if (far < 1e-9) setVec(gradient, 0, 1 / half[1], 0);
    else setVec(gradient, x / half[0] / far, y / half[1] / far, z / half[2] / far);
    return far - 1;
  }
  const k = s.along, i = k === 0 ? 1 : 0, j = k === 2 ? 1 : 2;
  cut(s, half[k] * 2, Math.max(0, Math.min(1, p[k] / half[k] / 2 + 0.5)), hole);
  const { c, r, dc, dr } = across, ri = Math.max(r[0], 1e-6), rj = Math.max(r[1], 1e-6);
  const u = (p[i] - c[0]) / ri, v = (p[j] - c[1]) / rj, far = Math.sqrt(u * u + v * v);
  if (far < 1e-9) { setVec(gradient, 0, 0, 0); gradient[i] = 1 / ri; return -1; }
  gradient[i] = u / ri / far;
  gradient[j] = v / rj / far;
  gradient[k] = -(u * (dc[0] + u * dr[0]) / ri + v * (dc[1] + v * dr[1]) / rj) / far;
  return far - 1;
}

const isHollow = (s: SolidShape) => !s.ball && !!s.ends[0].hole;

/** Whether a point within the box is in the shape. */
export function inShape(s: SolidShape, half: Vec3, p: Vec3): boolean {
  if (s.ball || s.round) return roundness(s, half, p) < 0 && !(isHollow(s) && roundness(s, half, p, true) < 0);
  const k = s.along, i = k === 0 ? 1 : 0, j = k === 2 ? 1 : 2;
  cut(s, half[k] * 2, p[k] / half[k] / 2 + 0.5);
  return Math.abs(p[i] - across.c[0]) < across.r[0] && Math.abs(p[j] - across.c[1]) < across.r[1];
}

/**
 * The stretch of a line (o + t * u) that is inside the shape, as its lowest and highest t, into range;
 * false: it misses. Across a hollow one it is open from openLo to openHi (NaN: nowhere).
 */
export const range = { lo: 0, hi: 0, openLo: NaN, openHi: NaN };
export function lineThrough(s: SolidShape, half: Vec3, o: Vec3, u: Vec3): boolean {
  const hollow = isHollow(s) && lineIn(s, half, o, u, true), from = range.lo, to = range.hi;
  range.openLo = range.openHi = NaN;
  if (!lineIn(s, half, o, u, false)) return false;
  if (!hollow) return true;
  // In at one end of the hole or out at the other: only what is solid counts.
  if (from <= range.lo && to >= range.hi) return false;
  if (from <= range.lo) range.lo = to;
  else if (to >= range.hi) range.hi = from;
  else { range.openLo = from; range.openHi = to; }
  return true;
}

function lineIn(s: SolidShape, half: Vec3, o: Vec3, u: Vec3, hole: boolean): boolean {
  let lo = -Infinity, hi = Infinity;
  /** Keeps what is where a + b * t is above 0. */
  const keep = (a: number, b: number) => {
    if (Math.abs(b) < 1e-12) { if (a <= 0) hi = -Infinity; }
    else if (b > 0) lo = Math.max(lo, -a / b);
    else hi = Math.min(hi, -a / b);
  };
  // The sum of squares below 0: a t² + b t + c.
  let a = 0, b = 0, c = 0;
  if (s.ball) {
    for (let i = 0; i < 3; i++) { const h = half[i] * half[i]; a += u[i] * u[i] / h; b += 2 * o[i] * u[i] / h; c += o[i] * o[i] / h; }
    c -= 1;
  } else {
    const k = s.along, i = k === 0 ? 1 : 0, j = k === 2 ? 1 : 2;
    keep(half[k] + SEAM - o[k], -u[k]);
    keep(half[k] + SEAM + o[k], u[k]);
    cut(s, half[k] * 2, o[k] / half[k] / 2 + 0.5, hole);
    const { c: mid, r, dc, dr } = across;
    if (!s.round) {
      for (const [n, axis] of [[0, i], [1, j]]) for (const side of [-1, 1]) {
        keep(r[n] - side * (o[axis] - mid[n]), dr[n] * u[k] - side * (u[axis] - dc[n] * u[k]));
      }
    } else {
      // Both half sizes in one: r[1] = q * r[0] at either end (an ellipse that changes its form is taken as it is there).
      const q = r[1] / r[0] || 1;
      const x = o[i] - mid[0], dx = u[i] - dc[0] * u[k], y = (o[j] - mid[1]) / q, dy = (u[j] - dc[1] * u[k]) / q, d = dr[0] * u[k];
      a = dx * dx + dy * dy - d * d; b = 2 * (x * dx + y * dy - r[0] * d); c = x * x + y * y - r[0] * r[0];
    }
  }
  if (a > 1e-12) {
    const root = b * b - 4 * a * c;
    if (root <= 0) return false;
    lo = Math.max(lo, (-b - Math.sqrt(root)) / (2 * a));
    hi = Math.min(hi, (-b + Math.sqrt(root)) / (2 * a));
  } else if (s.ball || s.round) {
    // Steeper than its side, so inside but between the roots: on one side of them only, as nothing here is less than 0 wide.
    const root = b * b - 4 * a * c;
    if (a > -1e-12) keep(-c, -b);
    else if (root > 0) {
      const first = (-b + Math.sqrt(root)) / (2 * a), second = (-b - Math.sqrt(root)) / (2 * a);
      if (lo < first) hi = Math.min(hi, first);
      else lo = Math.max(lo, second);
    }
  }
  if (!(hi > lo)) return false;
  range.lo = lo; range.hi = hi;
  return true;
}

const came: Vec3 = [0, 0, 0], step: Vec3 = [0, 0, 0], inward: Vec3 = [0, 0, 0];
/** The way out last found: how far and which way. */
export const way = { depth: 0, normal: [0, 1, 0] as Vec3 };

/**
 * Whether p is in the shape: the face it leaves by, and way filled; -1 when it is not. As a box's
 * (world.ts, insideStructure): the way it came in from `from`, else the nearest, and none that is
 * covered. kerb: this near under a level top is on it.
 */
export function shapeWayOut(s: SolidShape, half: Vec3, p: Vec3, from: Vec3 | undefined, covered: number, kerb: number): number {
  if (!inShape(s, half, p)) return -1;
  const { normal } = way;
  if (s.ball || s.round) {
    const k = s.ball ? 0 : s.along, side = faceOf(k === 0 ? 1 : 0, false);
    let face = -1;
    const out = -roundness(s, half, p), steep = Math.hypot(gradient[0], gradient[1], gradient[2]), deep = out / steep;
    setVec(normal, gradient[0] / steep, gradient[1] / steep, gradient[2] / steep);
    way.depth = deep;
    const hollow = isHollow(s), hole = faceOf(k === 0 ? 1 : 0, true);
    if (!s.ball) {
      let into = Infinity;
      if (hollow) {
        const past = roundness(s, half, p, true), size = Math.hypot(gradient[0], gradient[1], gradient[2]);
        into = past / size;
        setVec(inward, -gradient[0] / size, -gradient[1] / size, -gradient[2] / size);
      }
      const low = p[k] + half[k], high = half[k] - p[k];
      if (from && !(from[k] > -half[k] && from[k] < half[k])) {
        // Past an end before: through that end if the way crosses it within the shape.
        const end = from[k] > 0 ? half[k] : -half[k], t = (end - from[k]) / (p[k] - from[k]);
        for (let i = 0; i < 3; i++) came[i] = from[i] + (p[i] - from[i]) * t;
        came[k] = end;
        face = roundness(s, half, came) >= 0 ? side : hollow && roundness(s, half, came, true) < 0 ? hole : faceOf(k, end > 0);
      } else if (from) face = hollow && roundness(s, half, from, true) < 0 ? hole : side;
      if (k === 1 && high <= kerb && face !== BOTTOM) face = TOP;
      if (face >= 0 && covered & (1 << face)) face = -1;
      if (face < 0) {
        let least = Infinity;
        for (const [f, d] of [[side, deep], [hole, into], [faceOf(k, true), high], [faceOf(k, false), low]]) if (!(covered & (1 << f)) && d < least) { least = d; face = f; }
      }
      if (hollow && face === hole) {
        setVec(normal, inward[0], inward[1], inward[2]);
        way.depth = into;
        return face;
      }
      if (face >= 0 && face !== side) {
        const up = face === faceOf(k, true);
        setVec(normal, 0, 0, 0);
        normal[k] = up ? 1 : -1;
        way.depth = up ? high : low;
        return face;
      }
      if (face < 0) face = side;
    } else face = side;
    if (from && !hollow) {
      // Past the middle of a thin one: back to where it came in, not on through the far side.
      for (let i = 0; i < 3; i++) step[i] = p[i] - from[i];
      if (step[0] * normal[0] + step[1] * normal[1] + step[2] * normal[2] > 0 && lineThrough(s, half, from, step) && range.lo > 0 && range.lo < 1) {
        for (let i = 0; i < 3; i++) came[i] = from[i] + step[i] * range.lo;
        roundness(s, half, came);
        const size = Math.hypot(gradient[0], gradient[1], gradient[2]);
        setVec(normal, gradient[0] / size, gradient[1] / size, gradient[2] / size);
        way.depth = -(normal[0] * step[0] + normal[1] * step[1] + normal[2] * step[2]) * (1 - range.lo);
      }
    }
    return face;
  }
  // Six planes: the two ends, and the four sides, which may lean.
  const k = s.along;
  cut(s, half[k] * 2, p[k] / half[k] / 2 + 0.5);
  const { c, r, dc, dr } = across;
  let best = -1, last = -1, least = Infinity, entered = -1, topDepth = NaN;
  for (let axis = 0, n = 0; axis < 3; axis++) {
    const end = axis === k;
    for (const side of SIDES) {
      const lean = end ? 0 : dc[n] * side + dr[n], tilt = Math.sqrt(1 + lean * lean);
      const d = (end ? half[k] - side * p[k] : r[n] - side * (p[axis] - c[n])) / tilt;
      const face = faceOf(axis, side > 0);
      if (face === TOP && lean === 0) topDepth = d;
      if (from) {
        const was = d + (side * (p[axis] - from[axis]) - (end ? 0 : lean * (p[k] - from[k]))) / tilt; // how deep it was there
        if (was <= 0) { const t = was / (was - d); if (t > last) { last = t; entered = face; } }
      }
      if (!(covered & (1 << face)) && d < least) { least = d; best = face; }
    }
    if (!end) n++;
  }
  if (topDepth <= kerb && entered !== BOTTOM && !(covered & (1 << TOP))) best = TOP;
  else if (entered >= 0 && !(covered & (1 << entered))) best = entered;
  if (best < 0) best = TOP;
  const axis = best < 2 ? 1 : best < 4 ? 0 : 2, side = best === TOP || best === 3 || best === 5 ? 1 : -1;
  setVec(normal, 0, 0, 0);
  if (axis === k) { normal[k] = side; way.depth = half[k] - side * p[k]; return best; }
  const n = axis === (k === 0 ? 1 : 0) ? 0 : 1, lean = dc[n] * side + dr[n], tilt = Math.sqrt(1 + lean * lean);
  normal[axis] = side / tilt;
  normal[k] = -lean / tilt;
  way.depth = (r[n] - side * (p[axis] - c[n])) / tilt;
  return best;
}
const SIDES = [-1, 1] as const;

/** The shape stretched along the box's axes. */
export function scaledShape(s: SolidShape, scale: Vec3): SolidShape {
  if (s.ball) return s;
  const i = s.along === 0 ? 1 : 0, j = s.along === 2 ? 1 : 2;
  const by = (v: readonly [number, number]) => [v[0] * scale[i], v[1] * scale[j]] as const;
  const end = ({ at, half, hole }: ShapeEnd): ShapeEnd => ({ at: by(at), half: by(half), ...(hole ? { hole: by(hole) } : {}) });
  return { ...s, ends: [end(s.ends[0]), end(s.ends[1])] };
}

/** The shape seen in a mirror across x. */
export function mirroredShape(s: SolidShape): SolidShape {
  if (s.ball) return s;
  if (s.along === 0) return { ...s, ends: [s.ends[1], s.ends[0]] };
  const end = (e: ShapeEnd): ShapeEnd => ({ ...e, at: [-e.at[0] + 0, e.at[1]] });
  return { ...s, ends: [end(s.ends[0]), end(s.ends[1])] };
}

/** A part of the shape's way, from share a to share b of it, in a box around that part alone. */
export function shapePiece(s: Exclude<SolidShape, { ball: true }>, a: number, b: number): SolidShape {
  const [from, to] = s.ends, mix = (a: readonly [number, number], b: readonly [number, number], t: number) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)] as const;
  const end = (t: number): ShapeEnd => ({ at: mix(from.at, to.at, t), half: mix(from.half, to.half, t), ...(from.hole && to.hole ? { hole: mix(from.hole, to.hole, t) } : {}) });
  return { ...s, ends: [end(a), end(b)] };
}
