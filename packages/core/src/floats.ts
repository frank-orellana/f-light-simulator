// A seaplane's two floats: each cut across into sections that feel the water where they are. Buoyancy holds
// them up at rest; moving, the wedge of the bottom pushes water down and rises onto it (planing); before that
// their own waves hold them back most (the hump). The floats' keels are contacts too (contacts.ts), for land
// and the bottom of shallow water. Allocation-free per step.
import type { AircraftState } from './flightModel.ts';
import { addScaled, crossInto, rotateInto, setVec, unrotateInto, vec3, type Vec3 } from './math.ts';
import { touch, type World } from './world.ts';

const G = 9.81, WATER = 1000; // kg/m³

/** Both floats, in body axes from the centre of gravity, m. */
export interface FloatsSpec {
  /** Between the floats' middles. */
  track: number;
  /** The keel's lowest point, at the step, below the centre of gravity. */
  keel: number;
  /** Along z: the bow, the step (behind it the bottom starts again, higher) and the stern. */
  bow: number;
  step: number;
  stern: number;
  beam: number;
  /** From the keel to the deck. */
  height: number;
}

/** The bottom's V: how far it rises from the keel, rad. */
const DEADRISE = 0.38;
/** Sections before and behind the step. */
const FORE = 6, AFT = 5;
/** The bow curves up from this share of the forebody, by this share of the height at its end. */
const CURVE = 0.5;
export const BOW_RISE = 0.55;
/** Behind the step the keel starts this much higher (of the beam), and rises at this angle. */
const STEP_RISE = 0.09, AFT_RISE = 0.15;
/** Water a V bottom pushes down along with it, of what a flat one as wide does. */
const PUSHED = 0.95;
const FRICTION = 0.003;
/** The waves' drag, at most this share of what buoyancy holds up, at HUMP (m/s for a float 1 m long, as its root); past it, it leaves them behind. */
const WAVES = 0.2, HUMP = 2.6;
/** What stops it bobbing, N·s/m for each m² in the water. */
const BOBBING = 900;
/** Sideways: a plate's drag, and a keel's lift. */
const BROADSIDE = 1, KEEL = 1.2;
/** Water rudders, one behind each float: m² for each m² of length by beam; full turn, rad; lift for each rad. */
const RUDDER = 0.013, RUDDER_TURN = 0.5, RUDDER_LIFT = 2.5;
/** It breaks when it meets the water sinking faster than this, sliding sideways faster, or going faster digs a bow in: under its deck, or at all when fast, nose down (m/s). */
const HARD = 3.6, SIDEWAYS = 6, DUG_IN = 7, BOW_FIRST = 18;

interface Section {
  z: number;
  length: number;
  beam: number;
  /** The keel here, above the step's; and how it slopes, up towards the bow. */
  rise: number;
  slope: number;
  /** From the keel here to the deck. */
  height: number;
  /** Nothing ahead of it in the same water: the bow, and just behind the step. */
  first: boolean;
}

function sections({ bow, step, stern, beam, height }: FloatsSpec): Section[] {
  const list: Section[] = [];
  for (let i = 0; i < FORE; i++) { // from the bow back
    const length = (bow - step) / FORE, t = 1 - (i + 0.5) / FORE, bend = Math.max(0, (t - CURVE) / (1 - CURVE));
    const rise = BOW_RISE * height * bend * bend;
    list.push({
      z: step + t * (bow - step), length, beam: beam * (1 - 0.5 * bend * bend), rise,
      slope: 2 * BOW_RISE * height * bend / ((1 - CURVE) * (bow - step)), height: height - rise, first: i === 0,
    });
  }
  for (let i = 0; i < AFT; i++) {
    const length = (step - stern) / AFT, t = (i + 0.5) / AFT, back = t * (step - stern);
    const rise = STEP_RISE * beam + AFT_RISE * back;
    list.push({ z: step - back, length, beam: beam * (1 - 0.6 * t * t), rise, slope: -AFT_RISE, height: height - rise, first: i === 0 });
  }
  return list;
}

/** The part of a section under water, m², its keel `depth` under. */
function area({ beam, height }: Section, depth: number) {
  const d = Math.min(depth, height), chine = beam / 2 * Math.tan(DEADRISE);
  return d < chine ? d * d / Math.tan(DEADRISE) : beam * (d - chine / 2);
}

export interface FloatForces {
  force: Vec3; // world axes
  moment: Vec3; // body axes
  /** A float is in the water. */
  wet: boolean;
  crashed: boolean;
}

// Scratch, reused every step (the simulation is single-threaded).
const p = vec3(), at = vec3(), v = vec3(), f = vec3(), down = vec3(), turned = vec3(), arm = vec3();
const hit = touch();
const NONE = -1e9;

export class Floats {
  readonly out: FloatForces = { force: vec3(), moment: vec3(), wet: false, crashed: false };
  /** The centre of gravity's height above still water, floating at rest. */
  readonly rest: number;
  private readonly sections: Section[];
  private readonly wasWet = [false, false];
  private readonly rudder: number;
  private readonly hump: number;
  readonly spec: FloatsSpec;

  constructor(spec: FloatsSpec, mass: number) {
    this.spec = spec;
    this.sections = sections(spec);
    const length = spec.bow - spec.stern;
    this.rudder = RUDDER * length * spec.beam;
    this.hump = HUMP * Math.sqrt(length);
    // How deep it floats: twice as much under holds more, so halve towards it.
    let low = 0, high = spec.height;
    for (let i = 0; i < 40; i++) {
      const draft = (low + high) / 2;
      const held = this.sections.reduce((sum, s) => sum + 2 * WATER * s.length * area(s, Math.max(0, draft - s.rise)), 0);
      if (held < mass) low = draft; else high = draft;
    }
    this.rest = spec.keel - low;
  }

  reset() { this.wasWet.fill(false); }

  /** The water's height over a float's end, or NONE where there is none (land, a pier, or far below). */
  private surface(s: AircraftState, x: number, z: number, world: World) {
    rotateInto(p, s.orientation, setVec(at, x, -this.spec.keel, z));
    addScaled(p, s.position, 1);
    if (world.touchAt(p, hit).depth < -2) return NONE;
    p[1] -= 2; // what is above the ground does not say what that is made of
    const { depth, normal, surface, waterDepth } = world.touchAt(p, hit);
    return surface === 'water' && waterDepth > 0 && depth > 0 ? p[1] + depth / normal[1] : NONE;
  }

  /** What the water does to both floats, into `out`. steer: the water rudders, -1..1, right positive. */
  step(s: AircraftState, steer: number, world: World): FloatForces {
    const { out, spec } = this, q = s.orientation;
    setVec(out.force, 0, 0, 0);
    setVec(out.moment, 0, 0, 0);
    out.wet = out.crashed = false;
    unrotateInto(down, q, setVec(down, 0, 1, 0)); // up, in body axes
    for (let side = 0; side < 2; side++) {
      const x = (side ? 1 : -1) * spec.track / 2;
      const ahead = this.surface(s, x, spec.bow, world), behind = this.surface(s, x, spec.stern, world);
      let wet = false, pushed = 0;
      for (let i = 0; i < this.sections.length; i++) {
        const c = this.sections[i];
        if (c.first) pushed = 0;
        const share = (c.z - spec.stern) / (spec.bow - spec.stern);
        const level = ahead === NONE || behind === NONE ? (share > 0.5 ? ahead : behind) : behind + (ahead - behind) * share;
        setVec(at, x, c.rise - spec.keel, c.z);
        rotateInto(p, q, at);
        const depth = level - s.position[1] - p[1];
        if (depth <= 0) { pushed = 0; continue; }
        crossInto(v, s.rates, at);
        rotateInto(turned, q, v);
        const sinking = -(s.velocity[1] + turned[1]);
        unrotateInto(turned, q, s.velocity);
        addScaled(v, turned, 1); // the section's own speed, body axes
        if (!wet && !this.wasWet[side] && sinking > HARD) out.crashed = true;
        wet = true;
        const under = area(c, depth), width = Math.min(c.beam / 2, depth / Math.tan(DEADRISE));
        const buoyancy = WATER * G * under * c.length;
        const plan = 2 * width * c.length, along = v[2], fast = Math.abs(along);
        addScaled(setVec(f, 0, 0, 0), down, Math.max(0, buoyancy + BOBBING * plan * sinking));
        // Planing: the water each section pushes down, more than the one ahead of it did.
        const mass = PUSHED * WATER * Math.PI / 2 * width * width, into = c.slope * along - v[1];
        const widening = depth < c.beam / 2 * Math.tan(DEADRISE) ? 2 * mass / depth * Math.max(0, sinking) * c.length : 0;
        const planing = into > 0 ? into * (Math.max(0, along) * Math.max(0, mass - pushed) + widening) : 0;
        pushed = mass;
        f[1] += planing;
        f[2] -= planing * c.slope;
        // Back along it: skin friction, then its waves.
        const skin = plan / Math.cos(DEADRISE) + 2 * c.length * Math.max(0, Math.min(depth, c.height) - c.beam / 2 * Math.tan(DEADRISE));
        const pace = fast / this.hump, swell = pace < 1 ? pace ** 3 : 1 / (pace * pace);
        f[2] -= Math.sign(along) * (0.5 * WATER * FRICTION * skin * fast * fast + WAVES * buoyancy * swell);
        const flank = Math.min(depth, c.height) * c.length;
        f[0] -= 0.5 * WATER * flank * v[0] * (BROADSIDE * Math.abs(v[0]) + KEEL * fast);
        if (i === this.sections.length - 1) f[0] -= Math.sign(along) * 0.5 * WATER * this.rudder * Math.min(1, depth / 0.2) * RUDDER_LIFT * RUDDER_TURN * steer * fast * fast;
        if (Math.abs(v[0]) > SIDEWAYS || (i === 0 && fast > (depth > c.height ? DUG_IN : BOW_FIRST))) out.crashed = true;
        addScaled(out.moment, crossInto(arm, at, f), 1);
        rotateInto(turned, q, f);
        addScaled(out.force, turned, 1);
      }
      this.wasWet[side] = wet;
      if (wet) out.wet = true;
    }
    return out;
  }
}
