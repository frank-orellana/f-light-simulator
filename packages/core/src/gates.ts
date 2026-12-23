// Gates to fly through, past or over, shared by training lessons and races (docs/RACING.md,
// "Gates"). A gate is a frame (where it stands, which way it faces) and a pass region in its
// own plane; one crossing test serves every kind.
import type { Structure } from './map.ts';
import type { Vec3 } from './math.ts';

export type GateKind = 'square' | 'arch' | 'ring' | 'pole' | 'bar' | 'checkpoint' | 'startFinish';
/** Pole: pass on its left or right, seen flying along the gate's heading. Bar: over or under it. */
export type GateSide = 'left' | 'right' | 'above' | 'below';

export interface Gate {
  kind: GateKind;
  /** World metres: the middle of its bottom edge (where it stands), so resizing keeps it there. */
  position: Vec3;
  /** The direction to fly through it, rad: 0 is +z (north), positive turns towards +x. */
  heading: number;
  /** Tilt, rad: positive faces it upwards (fly up through it); -PI/2 is a dive gate. */
  pitch?: number;
  /** Turn about its facing, rad: positive moves its top to the right, seen flying through. */
  roll?: number;
  /**
   * Square, arch, checkpoint, start/finish: inner width. Ring: inner diameter. Bar: its
   * length. Pole: unused.
   */
  width: number;
  /**
   * Square, arch, checkpoint, start/finish: inner height. Ring: unused (the diameter). Bar:
   * the bar's height above position. Pole: its height.
   */
  height: number;
  /** Pole and bar only: which side to pass on. Default: pole right, bar above. */
  side?: GateSide;
  /** Pole and bar only: how far from the pole or bar a pass still counts, m. */
  reach?: number;
  /**
   * Pole and bar only: how much farther than the drawn gate a pass counts. A pole counts up
   * to this many times its height (default POLE_EXTEND); a bar counts this many times its
   * length past each end (default BAR_EXTEND). 0: only beside the drawn pole or bar.
   */
  extend?: number;
}

/** How far beside a pole or over a bar a pass counts, when the gate does not say. */
export const POLE_REACH = 30;
export const BAR_REACH = 20;
/** A 3 m pole counts a pass on its side up to 9 m up, as if it were 9 m tall. */
export const POLE_EXTEND = 3;
/** A 3 m bar counts a pass over it 6 m past each end, as if it were 15 m long. */
export const BAR_EXTEND = 2;
/**
 * A crossing of the gate's plane outside its region counts as a miss within this many times
 * half the region's larger side from its middle (training's forgiving gates: 5 radii).
 */
export const MISS_FACTOR = 5;

export interface GateCrossing {
  result: 'passed' | 'missed';
  /** Where in the move the plane was crossed, 0 (prev) to 1 (curr): for timing inside a step. */
  t: number;
  /** The crossing point in the gate's plane: u to its right, v up from position. */
  u: number;
  v: number;
}

export interface CrossOptions {
  /** Only crossings along the heading count (default true). */
  directional?: boolean;
  /** Report crossings near the region but outside it as 'missed' (default false). */
  forgiving?: boolean;
  /** Fly it against its heading (a course that takes a gate the other way). */
  reverse?: boolean;
}

/** The gate's axes in world space: right (u), up (v) and normal (its facing). */
export function gateAxes(gate: Pick<Gate, 'heading' | 'pitch' | 'roll'>): { right: Vec3; up: Vec3; normal: Vec3 } {
  const sh = Math.sin(gate.heading), ch = Math.cos(gate.heading);
  const sp = Math.sin(gate.pitch ?? 0), cp = Math.cos(gate.pitch ?? 0);
  const normal: Vec3 = [sh * cp, sp, ch * cp];
  const right0: Vec3 = [ch, 0, -sh];
  const up0: Vec3 = [-sh * sp, cp, -ch * sp];
  const roll = gate.roll ?? 0;
  if (roll === 0) return { right: right0, up: up0, normal };
  const sr = Math.sin(roll), cr = Math.cos(roll);
  return {
    right: [right0[0] * cr - up0[0] * sr, right0[1] * cr - up0[1] * sr, right0[2] * cr - up0[2] * sr],
    up: [up0[0] * cr + right0[0] * sr, up0[1] * cr + right0[1] * sr, up0[2] * cr + right0[2] * sr],
    normal,
  };
}

/** The pass region's bounds in the gate's plane: [uMin, uMax, vMin, vMax]. */
export function gateRegion(gate: Gate): [number, number, number, number] {
  const half = gate.width / 2;
  switch (gate.kind) {
    case 'ring': return [-half, half, 0, gate.width];
    case 'pole': {
      const reach = gate.reach ?? POLE_REACH;
      const top = gate.height * Math.max(1, gate.extend ?? POLE_EXTEND);
      return gate.side === 'left' ? [-reach, 0, 0, top] : [0, reach, 0, top];
    }
    case 'bar': {
      const long = half + gate.width * Math.max(0, gate.extend ?? BAR_EXTEND);
      return gate.side === 'below'
        ? [-long, long, 0, gate.height]
        : [-long, long, gate.height, gate.height + (gate.reach ?? BAR_REACH)];
    }
    default: return [-half, half, 0, gate.height];
  }
}

function inRegion(gate: Gate, u: number, v: number) {
  if (gate.kind === 'ring') {
    const r = gate.width / 2;
    return u * u + (v - r) * (v - r) <= r * r;
  }
  const [u0, u1, v0, v1] = gateRegion(gate);
  return u >= u0 && u <= u1 && v >= v0 && v <= v1;
}

/**
 * Whether the move prev -> curr crosses the gate: through its region ('passed'), or near it
 * when forgiving ('missed'); null if neither. A segment test, so fast aircraft never tunnel
 * through a gate between two steps.
 */
export function gateCrossing(prev: Vec3, curr: Vec3, gate: Gate, options: CrossOptions = {}): GateCrossing | null {
  const { directional = true, forgiving = false, reverse = false } = options;
  const { right, up, normal } = gateAxes(gate);
  const p = gate.position;
  const sign = reverse ? -1 : 1;
  const d0 = sign * ((prev[0] - p[0]) * normal[0] + (prev[1] - p[1]) * normal[1] + (prev[2] - p[2]) * normal[2]);
  const d1 = sign * ((curr[0] - p[0]) * normal[0] + (curr[1] - p[1]) * normal[1] + (curr[2] - p[2]) * normal[2]);
  const forward = d0 < 0 && d1 >= 0;
  const backward = !directional && d0 > 0 && d1 <= 0;
  if (!forward && !backward) return null;

  const denom = d0 - d1;
  const t = Math.abs(denom) > 1e-9 ? d0 / denom : 0.5;
  const x = prev[0] + (curr[0] - prev[0]) * t - p[0];
  const y = prev[1] + (curr[1] - prev[1]) * t - p[1];
  const z = prev[2] + (curr[2] - prev[2]) * t - p[2];
  const u = x * right[0] + y * right[1] + z * right[2];
  const v = x * up[0] + y * up[1] + z * up[2];
  if (inRegion(gate, u, v)) return { result: 'passed', t, u, v };
  if (!forgiving || !forward) return null;
  const [u0, u1, v0, v1] = gateRegion(gate);
  const du = u - (u0 + u1) / 2, dv = v - (v0 + v1) / 2;
  const missReach = MISS_FACTOR * Math.max(u1 - u0, v1 - v0) / 2;
  return du * du + dv * dv <= missReach * missReach ? { result: 'missed', t, u, v } : null;
}

/** The middle of the gate's pass region, in world metres (where a guide line goes through). */
export function gateMiddle(gate: Gate): Vec3 {
  const { right, up } = gateAxes(gate);
  const [u0, u1, v0, v1] = gateRegion(gate);
  // Beside a pole or over a bar, aim a little way out rather than the middle of the reach.
  // Beside a pole, at half its drawn height: a pass counts far higher, but the guide stays by it.
  const u = gate.kind === 'pole' ? Math.sign(u0 + u1) * Math.min(3, (u1 - u0) / 2) : (u0 + u1) / 2;
  const v = gate.kind === 'pole' ? gate.height / 2
    : gate.kind === 'bar' && gate.side !== 'below' ? v0 + Math.min(3, (v1 - v0) / 2) : (v0 + v1) / 2;
  const p = gate.position;
  return [p[0] + right[0] * u + up[0] * v, p[1] + right[1] * u + up[1] * v, p[2] + right[2] * u + up[2] * v];
}

/**
 * The smallest opening an aircraft must fit through, m; undefined when the gate does not
 * enclose it (beside a pole, over a bar).
 */
export function gateOpening(gate: Gate): number | undefined {
  switch (gate.kind) {
    case 'ring': case 'arch': return gate.width; // an arch is open at the top
    case 'pole': return undefined;
    case 'bar': return gate.side === 'below' ? gate.height : undefined;
    default: return Math.min(gate.width, gate.height);
  }
}

/** The thickness of a gate's frame, posts and bars, m: shared by the look and the solids. */
export function gateBeam(gate: Pick<Gate, 'width' | 'height'>): number {
  return Math.min(0.3, Math.max(0.06, 0.06 * Math.max(gate.width, gate.height)));
}
/** A pole's thickness, m. */
export const POLE_THICKNESS = 0.16;
/**
 * Solid boxes are at least this deep along the gate's facing, m: at the physics step a fast
 * aircraft moves about 0.2 m, and a thinner box could be stepped over.
 */
export const SOLID_DEPTH = 0.3;
/** Beams that make a ring's circle: their corners stand out from it by 2% of its radius. */
const RING_SIDES = 16;
/** A gate this far above the ground stands on legs. */
export const FLOATING = 0.2;

/**
 * What of the gate is solid, as boxes turned with it, the same size as it is drawn: a frame's
 * beams and posts (and legs under a level one that floats), a ring as a circle of short beams, a
 * pole, a bar and its posts. Checkpoints are never solid.
 * ground: the height of the ground under it, for the legs.
 */
export function gateSolids(gate: Gate, ground = gate.position[1]): Structure[] {
  const { width: w, height: h, heading, pitch = 0, roll = 0 } = gate;
  const { right, up } = gateAxes(gate);
  const [x, y, z] = gate.position;
  const beam = gateBeam(gate);
  const lift = y - ground;
  const floating = lift > FLOATING;
  const level = Math.abs(pitch) < 0.1 && Math.abs(roll) < 0.1;
  const out: Structure[] = [];
  // A box across u (its middle), from v0 to v1 up, thick across and `depth` along the facing;
  // turn: about its own middle, in the gate's plane.
  const add = (u: number, across: number, v0: number, v1: number, depth = Math.max(beam, SOLID_DEPTH), turn = 0) => {
    const v = (v0 + v1) / 2, middle = y + right[1] * u + up[1] * v;
    out.push({
      kind: 'building', surface: 'concrete', heading,
      x: x + right[0] * u + up[0] * v, z: z + right[2] * u + up[2] * v, width: across, length: depth,
      bottom: middle - (v1 - v0) / 2, top: middle + (v1 - v0) / 2,
      ...(pitch ? { pitch } : {}), ...(roll + turn ? { roll: roll + turn } : {}),
    });
  };
  const posts = (u: number) => [-u, u];
  switch (gate.kind) {
    case 'pole':
      add(0, POLE_THICKNESS, -1, h, Math.max(POLE_THICKNESS, SOLID_DEPTH));
      break;
    case 'bar':
      for (const u of posts(w / 2)) add(u, beam, -1, h);
      add(0, w + beam, h - beam / 2, h + beam / 2);
      break;
    case 'arch':
      for (const u of posts(w / 2 + beam / 2)) add(u, beam, -1, h);
      break;
    case 'square': case 'startFinish':
      add(0, w + 2 * beam, h, h + beam);
      for (const u of posts(w / 2 + beam / 2)) add(u, beam, floating ? -beam : -1, h);
      if (floating) {
        add(0, w + 2 * beam, -beam, 0);
        if (level) for (const u of posts(w / 2 + beam / 2)) add(u, beam * 0.6, -lift - 1, -beam);
      }
      break;
    case 'ring': {
      const r = (w + beam) / 2, side = 2 * (w / 2 + beam) * Math.tan(Math.PI / RING_SIDES);
      for (let i = 0; i < RING_SIDES; i++) {
        const a = (i / RING_SIDES) * 2 * Math.PI, v = w / 2 + Math.cos(a) * r;
        add(Math.sin(a) * r, side, v - beam / 2, v + beam / 2, undefined, a);
      }
      if (floating && level) add(0, beam * 0.6, -lift - 1, -beam);
      break;
    }
    default: // checkpoint
      break;
  }
  return out;
}
