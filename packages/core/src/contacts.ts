// Points of the aircraft that can touch the ground: wheels, and hard points (wingtips, nose,
// tail, top). Each is a spring and damper against whatever solid it is in (terrain, a runway, a
// roof, a wall), with that surface's friction. A crash is a contact hitting or sliding harder
// than it can take, or touching water or a tree. Allocation-free per step.
import type { AircraftState } from './flightModel.ts';
import { BOW_RISE, type FloatsSpec } from './floats.ts';
import { integrate, REST_DEPTH, type Body } from './rigidBody.ts';
const G = 9.81;
import {
  addScaled, crossInto, dot, magnitude, rotateInto, setVec, unrotateInto, vec3, type Vec3,
} from './math.ts';
import { SURFACES, touch, type World } from './world.ts';

export interface Contact {
  /** Body axes, metres from the centre of gravity. */
  at: Vec3;
  /**
   * Wheels roll forward and grip sideways; a steered wheel turns with the rudder. A skid (a
   * drone's foot) grips every way. Each of them stands the aircraft on the ground.
   */
  wheel?: 'fixed' | 'steered' | 'skid';
  /** Crash when hitting the ground faster than this along its normal, m/s. */
  crashSpeed: number;
  /** Hard points: crash when sliding faster than this, m/s. Missing: scraping is harmless. */
  crashSlide?: number;
  /** Skids: the sliding speed below which their grip fades, m/s; default 0.05. Wider for a
   *  tall, narrow aircraft, whose grip would otherwise rock it at the fixed step. */
  slip?: number;
  /** A float's keel: water holds the float up (floats.ts), and only the bottom under it touches this. */
  floats?: boolean;
}

/** Where an RC airplane touches the ground, in body axes from the centre of gravity. */
export interface AirplaneShape {
  span: number;
  /** Wingtip height above the centre of gravity (wing position plus dihedral). */
  tipY: number;
  /** Wing root height above the centre of gravity; default tipY (no dihedral). */
  rootY?: number;
  /** Nose (propeller) and tail ends, along z. */
  nose: number;
  tail: number;
  /** Centre of gravity above the ground when parked. */
  gearHeight: number;
  /** Main wheels' distance apart; default 0.3 m. */
  gearTrack?: number;
  /** Nose and main wheels, along z; default from the nose and tail. */
  axles?: [nose: number, main: number];
}

/** Tricycle gear, plus the hard points that end a flight when they hit too hard. */
export function tricycleContacts({ span, tipY, rootY = tipY, nose, tail, gearHeight: h, gearTrack = 0.3, axles = [0.6 * nose, 0.16 * tail] }: AirplaneShape): Contact[] {
  const midY = (rootY + tipY) / 2;
  return [
    { at: [0, -h, axles[0]], wheel: 'steered', crashSpeed: 3 },
    { at: [-gearTrack / 2, -h, axles[1]], wheel: 'fixed', crashSpeed: 3 },
    { at: [gearTrack / 2, -h, axles[1]], wheel: 'fixed', crashSpeed: 3 },
    { at: [-span / 2, tipY, 0], crashSpeed: 1.5, crashSlide: 8 }, // wingtips
    { at: [span / 2, tipY, 0], crashSpeed: 1.5, crashSlide: 8 },
    { at: [0, 0, nose], crashSpeed: 1.5, crashSlide: 2 }, // nose and propeller
    { at: [0, -0.05, tail], crashSpeed: 2 }, // tail: scraping it is harmless
    { at: [0, 0.2, 0], crashSpeed: 0.5, crashSlide: 1 }, // top: upside down
    // Mid-wing, so a tree trunk between the tip and the fuselage is not passed through. On a
    // straight wing they are never lower than the tips, so landings are as before.
    { at: [-span / 4, midY, 0], crashSpeed: 1.5, crashSlide: 8 },
    { at: [span / 4, midY, 0], crashSpeed: 1.5, crashSlide: 8 },
  ];
}

/** A seaplane's: its floats' keels, from the bow to the stern, in the place of wheels. Metal, they slide on land. */
export function floatContacts(shape: AirplaneShape, { track, keel, bow, step, stern, height }: FloatsSpec): Contact[] {
  const keels = [-track / 2, track / 2].flatMap((x): Contact[] => [
    { at: [x, BOW_RISE * height - keel, bow], wheel: 'skid', crashSpeed: 3, floats: true },
    { at: [x, -keel, step + 0.5 * (bow - step)], wheel: 'skid', crashSpeed: 3, floats: true },
    { at: [x, -keel, step], wheel: 'skid', crashSpeed: 3, floats: true },
    { at: [x, 0.6 * height - keel, stern], wheel: 'skid', crashSpeed: 3, floats: true },
  ]);
  return [...keels, ...tricycleContacts(shape).filter((c) => !c.wheel)];
}

/** How hard the ground pushes back: per contact, N/m and N·s/m. */
export interface Suspension {
  stiffness: number;
  damping: number;
  /** What it holds up, kg. */
  mass: number;
}

/** Springs that hold the mass `restDepth` deep on `wheels` wheels, damped near critically. */
export function suspension(mass: number, wheels: number, restDepth = REST_DEPTH): Suspension {
  const stiffness = mass * 9.81 / (wheels * restDepth);
  return { mass, stiffness, damping: 1.4 * Math.sqrt(stiffness * mass / wheels) };
}

const SCRAPE = 0.5; // hard points sliding
/**
 * Hard points are the frame, not a sprung wheel: this many times stiffer (damped alike), so
 * they barely sink in. Softer, one hit at a few m/s took a drone through a gate's 12 cm bar,
 * and a drone on its side sank most of its width into the ground.
 */
const FRAME = 10;
/** Wheels roll on surfaces at least this level (normal's up part); steeper is a wall. */
const LEVEL = 0.7;
/** Below these speeds (m/s) friction fades to zero, so the aircraft can rest without jitter. */
const ROLL_SOFT = 0.2, GRIP_SOFT = 0.05;
/** Wheel braking friction added to fixed main wheels at full brake (0..1): ~0.35 g decel. */
const BRAKE_FRICTION = 0.35;

const soft = (v: number, width: number) => Math.max(-1, Math.min(1, v / width));

export interface ContactResult {
  force: Vec3; // world axes
  moment: Vec3; // body axes
  /** A wheel is touching. */
  onGround: boolean;
  crashed: boolean;
  /** A contact is in water. */
  inWater: boolean;
  /**
   * Per contact, where it last was outside everything (world axes), and whether that is
   * known: what it hits is left the way it came in (World.touchAt's from).
   */
  outside: Vec3[];
  known: boolean[];
  /** Per contact, how deep it was the step before, m: 0 outside, no number after a reset. */
  deep: number[];
  /** The most that a contact got deeper in this step, m. */
  deeper: number;
  /** What the springs hold at how deep they are now, and the water pushed down, J. */
  pressed: number;
  /** What those have taken from the aircraft and not given back yet, J (limitHit). */
  held: number;
}
export const contactResult = (): ContactResult =>
  ({ force: vec3(), moment: vec3(), onGround: false, crashed: false, inWater: false, outside: [], known: [], deep: [], deeper: 0, pressed: 0, held: Infinity });

export function resetContactResult(out: ContactResult) {
  setVec(out.force, 0, 0, 0);
  setVec(out.moment, 0, 0, 0);
  out.onGround = false;
  out.crashed = false;
  out.inWater = false;
  out.known.fill(false);
  out.deep.fill(NaN);
  out.held = Infinity;
}

/** A contact this far (m) from where it was last outside has lost track of the way it came in. */
const LOST = 1;

// Scratch vectors, reused every call (the simulation is single-threaded).
const p = vec3(), v = vec3(), along = vec3(), heading = vec3(), forward = vec3(), side = vec3();
const f = vec3(), fBody = vec3(), arm = vec3(), waterForce = vec3(), waterMoment = vec3();
const hit = touch();

// In water every contact stands for a share of the aircraft, which floats: a model's closed body
// weighs far less than the water it takes the place of, and a full-size one stays up for minutes. Its
// size is its farthest contact, m; larger aircraft take longer to stop, as the root of their size.
/** Held up by this many times its weight when all of it is under. */
const FLOAT = 3;
/** How deep a contact is before it pushes and drags in full: this share of the size, and at least the second, m. */
const WET = 0.15, WET_LEAST = 0.03;
/** Seconds for the water to take most of its speed, along the surface and up or down, for a size of 1 m. */
const SKIM = 0.5, PLUNGE = 0.15;
/** The water turns it nose down only this much of what its drag would: the hull rides up as it slows. */
const DIG = 0.3;

const sizes = new WeakMap<readonly Contact[], number>();
function sizeOf(contacts: readonly Contact[]) {
  let size = sizes.get(contacts);
  if (size === undefined) {
    size = contacts.reduce((most, c) => Math.max(most, magnitude(c.at[0], c.at[1], c.at[2])), 0);
    sizes.set(contacts, size);
  }
  return size;
}

/** Adds up every contact into `out`. steer: steered wheel angle (rad, positive right). brake: 0..1 on main wheels. */
export function contactForces(
  s: AircraftState, contacts: readonly Contact[], spring: Suspension, steer: number, world: World,
  out: ContactResult, brake = 0,
) {
  setVec(out.force, 0, 0, 0);
  setVec(out.moment, 0, 0, 0);
  out.onGround = false;
  out.crashed = out.inWater = false;
  out.deeper = out.pressed = 0;
  const q = s.orientation;
  while (out.outside.length < contacts.length) { out.outside.push(vec3()); out.known.push(false); out.deep.push(NaN); }
  for (let i = 0; i < contacts.length; i++) {
    const c = contacts[i], last = out.outside[i];
    rotateInto(p, q, c.at);
    addScaled(p, s.position, 1);
    const near = out.known[i] && magnitude(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < LOST;
    const touched = world.touchAt(p, hit, near ? last : undefined), n = touched.normal;
    // Whole, a seaplane is in the water without ditching.
    const depth = c.floats && !s.crashed && hit.surface === 'water' && touched.depth > 0 ? touched.depth - hit.waterDepth : touched.depth;
    if (depth <= 0) {
      setVec(last, p[0], p[1], p[2]);
      out.known[i] = true;
      out.deep[i] = 0;
      continue;
    }
    if (depth - out.deep[i] > out.deeper) out.deeper = depth - out.deep[i];
    out.deep[i] = depth;
    // Velocity of the point: the body's plus its rotation's.
    crossInto(v, s.rates, c.at);
    rotateInto(v, q, v);
    addScaled(v, s.velocity, 1);
    const vn = dot(v, n);
    if (hit.surface === 'water' && !(c.floats && !s.crashed)) {
      out.inWater = true;
      out.crashed = true;
      const size = sizeOf(contacts), share = spring.mass / contacts.length;
      const whole = Math.max(WET_LEAST, WET * size), wet = Math.min(1, depth / whole), slow = share * wet / Math.sqrt(size);
      setVec(f, -v[0] * slow / SKIM, FLOAT * share * G * wet - v[1] * slow / PLUNGE, -v[2] * slow / SKIM);
      out.pressed += FLOAT * share * G * (depth - wet * whole / 2);
      // The drag along the surface acts nearer the balance than the contact is.
      setVec(along, f[0], 0, f[2]);
      unrotateInto(fBody, q, along);
      crossInto(arm, setVec(p, c.at[0], c.at[1], c.at[2]), fBody);
      addScaled(out.moment, arm, DIG - 1);
      // In shallow water it rests on the bottom, hit.waterDepth below the surface.
      const seabed = depth - hit.waterDepth;
      if (seabed > 0) {
        const hard = c.wheel ? 1 : FRAME;
        out.pressed += hard * spring.stiffness * seabed * seabed / 2;
        const press = Math.max(0, hard * spring.stiffness * seabed - Math.sqrt(hard) * spring.damping * vn);
        addScaled(f, n, press);
        setVec(along, v[0], v[1], v[2]);
        addScaled(along, n, -vn);
        const slide = magnitude(along[0], along[1], along[2]);
        if (slide > 1e-9) addScaled(f, along, -SCRAPE * press * soft(slide, ROLL_SOFT) / slide);
      }
      addScaled(out.force, f, 1);
      unrotateInto(fBody, q, f);
      crossInto(arm, c.at, fBody);
      addScaled(out.moment, arm, 1);
      continue;
    }
    if (-vn > c.crashSpeed || hit.surface === 'tree') out.crashed = true;
    const hard = c.wheel ? 1 : FRAME;
    out.pressed += hard * spring.stiffness * depth * depth / 2;
    const press = Math.max(0, hard * spring.stiffness * depth - Math.sqrt(hard) * spring.damping * vn);
    setVec(along, v[0], v[1], v[2]);
    addScaled(along, n, -vn);
    setVec(f, n[0] * press, n[1] * press, n[2] * press);
    if (c.wheel === 'skid' && n[1] > LEVEL) {
      const slide = magnitude(along[0], along[1], along[2]);
      if (slide > 1e-9) addScaled(f, along, -(c.floats ? SCRAPE : SURFACES[hit.surface].grip) * press * soft(slide, c.slip ?? GRIP_SOFT) / slide);
      out.onGround = true;
    } else if (c.wheel && n[1] > LEVEL) {
      const { rolling, grip } = SURFACES[hit.surface];
      const angle = c.wheel === 'steered' ? steer : 0;
      rotateInto(heading, q, setVec(heading, Math.sin(angle), 0, Math.cos(angle)));
      setVec(forward, heading[0], heading[1], heading[2]);
      addScaled(forward, n, -dot(heading, n));
      const length = magnitude(forward[0], forward[1], forward[2]);
      if (length > 1e-6) {
        forward[0] /= length; forward[1] /= length; forward[2] /= length;
        crossInto(side, n, forward);
        const drag = rolling + (c.wheel === 'fixed' ? brake * BRAKE_FRICTION : 0);
        addScaled(f, forward, -drag * press * soft(dot(along, forward), ROLL_SOFT));
        addScaled(f, side, -grip * press * soft(dot(along, side), GRIP_SOFT));
      }
      out.onGround = true;
    } else {
      const slide = magnitude(along[0], along[1], along[2]);
      if (c.crashSlide !== undefined && slide > c.crashSlide) out.crashed = true;
      if (slide > 1e-9) addScaled(f, along, -SCRAPE * press * soft(slide, ROLL_SOFT) / slide);
    }
    addScaled(out.force, f, 1);
    unrotateInto(fBody, q, f);
    crossInto(arm, c.at, fBody);
    addScaled(out.moment, arm, 1);
  }
  return out;
}

/** Deeper than its own speed takes it, by this much, m, and the ground has moved: a finer piece of it was loaded. */
const GROUND_MOVED = 0.01;

/**
 * Makes a hit smaller where, over its whole step, it would give the aircraft more than the springs took from it: a fast one goes
 * deep into the ground in one step, and the force there, held for the step, threw it back faster than it came, or its friction
 * the other way than it slid. Landings are far from that and keep every bit of their forces.
 * force, moment: what else moves it this step, world and body axes.
 */
export function limitHit(s: AircraftState, body: Body, contacts: readonly Contact[], out: ContactResult, force: Vec3, moment: Vec3, dt: number) {
  if (out.pressed === 0) { out.held = 0; return; }
  const { force: F, moment: M } = out, v = s.velocity, w = s.rates, I = body.inertia, k = dt / 2 / body.mass, half = dt / 2;
  if (out.deeper > (magnitude(v[0], v[1], v[2]) + magnitude(w[0], w[1], w[2]) * sizeOf(contacts)) * dt + GROUND_MOVED) out.held = Infinity;
  const held = Math.min(out.held, out.pressed);
  // The work of the hit over the step, its speed the middle of before and after: work times its share, and more times the square of that.
  const work = (F[0] * (v[0] + force[0] * k) + F[1] * (v[1] + force[1] * k) + F[2] * (v[2] + force[2] * k)
    + M[0] * (w[0] + moment[0] * half / I[0]) + M[1] * (w[1] + moment[1] * half / I[1]) + M[2] * (w[2] + moment[2] * half / I[2])) * dt;
  const more = (dot(F, F) / body.mass + M[0] * M[0] / I[0] + M[1] * M[1] / I[1] + M[2] * M[2] / I[2]) * dt * half;
  out.held = held - work - more;
  if (!(out.held < 0)) return;
  const share = (Math.sqrt(work * work + 4 * more * held) - work) / (2 * more);
  F[0] *= share; F[1] *= share; F[2] *= share;
  M[0] *= share; M[1] *= share; M[2] *= share;
  out.held = 0;
}

/**
 * Continues integrating a crashed-in-water aircraft (engine dead, no control surfaces) so it
 * skims or plunges, comes up and floats, or rests on the bottom where that is shallow.
 */
export function stepWaterCrash(
  s: AircraftState, body: Body, contacts: readonly Contact[], spring: Suspension,
  world: World, out: ContactResult, dt: number,
) {
  setVec(waterForce, 0, -body.mass * G, 0);
  const t = contactForces(s, contacts, spring, 0, world, out);
  setVec(waterMoment, 0, 0, 0);
  limitHit(s, body, contacts, t, waterForce, waterMoment, dt);
  addScaled(waterForce, t.force, 1);
  // Gentle rotational water damping keeps the aircraft from spinning wildly.
  setVec(waterMoment, t.moment[0] - s.rates[0] * body.inertia[0] * 4,
    t.moment[1] - s.rates[1] * body.inertia[1] * 4,
    t.moment[2] - s.rates[2] * body.inertia[2] * 4);
  integrate(s, body, waterForce, waterMoment, dt);
  s.onGround = false;
}
