// The component flight model for airplanes (docs/FLIGHT_MODEL.md): the wing, stabiliser and
// fin are split into panels that each feel their own airflow (prop wash included), plus
// fuselage drag, the motor and propeller, and the contacts. Built from a geometry spec, as on a kit box. Allocation-free per step.
import {
  AIRFOILS, coefficients, flapEffectiveness, liftSlope, type Airfoil, type AirfoilName,
} from './aero.ts';
import {
  contactForces, limitHit, contactResult, floatContacts, resetContactResult, stepWaterCrash, suspension, tricycleContacts, type Contact, type Suspension,
} from './contacts.ts';
import { airborneState, movingParts, parkedState, POSE_RATE, UNPOSE_RATE, type AircraftState, type FlightModel, type SpawnOptions } from './flightModel.ts';
import { Floats, type FloatsSpec } from './floats.ts';
import { flownRates, FULL_THROWS, shapeStick, type Controls, type StickRates } from './input.ts';
import {
  addScaled, crossInto, dot, magnitude, rotateInto, setVec, unrotateInto, vec3, type Vec3,
} from './math.ts';
import { mix, surfaces, type MixerSpec, type SurfaceName, type Surfaces } from './mixer.ts';
import {
  drive, ElectricPower, PistonPower, type BatterySpec, type MotorSpec, type PistonSpec, type PropDrive, type PropSpec,
} from './propulsion.ts';
import { airplaneInertia, integrate, type Body } from './rigidBody.ts';
import type { Air, World } from './world.ts';
import type { AssistLevel } from './assist.ts';
import { Stabiliser } from './stabiliser.ts';

const G = 9.81;
/** The parts the sticks move. */
const POSED = ['aileronLeft', 'aileronRight', 'elevator', 'rudder'] as const;
/** How hard the automatic brakes hold at idle, a share of full brake. */
const AUTO_BRAKE = 0.7;
/** Elevator trim: its full travel, as a share of the elevator stick; how fast a held trim
 *  control moves it (full travel in 4 s); how far off centre the control must be. */
const TRIM_MAX = 0.4;
const TRIM_RATE = 0.25;
const TRIM_DEAD = 0.1;
/** Spoilers up, unless the airplane has its own: the share of the wing's lift they spoil, and
 *  the drag coefficient they add. */
const SPOILER_LIFT = 0.4;
const SPOILER_DRAG = 0.08;
/** How far the spoiler panels stand up from the wing when fully raised, rad (drawn only). */
const SPOILER_ANGLE = 60 * Math.PI / 180;

/** A moving part of a surface: the fraction of the chord that moves, and its throw. */
export interface ControlSurface {
  chord: number;
  /** Full deflection, rad. */
  throw: number;
  /** Ailerons: the outer fraction of each half span they cover. Default 0.5. */
  span?: number;
}

/** Positions are body axes, metres from the centre of gravity: x right, y up, z forward. */
export interface SurfaceSpec {
  span: number;
  chord: number;
  /** The quarter-chord point at the root (centre line). */
  at: Vec3;
  /** Angle to the fuselage, rad, leading edge up. */
  incidence?: number;
  airfoil?: AirfoilName;
}

export interface AirplaneSpec {
  mass: number;
  /** Moments about x (pitch), y (yaw) and z (roll), kg·m². Missing: from the mass, span and length. */
  inertia?: Vec3;
  /** flap: on the inner span, up to the ailerons; moved by the flaps lever (aux). */
  wing: SurfaceSpec & { dihedral?: number; aileron: ControlSurface; flap?: Omit<ControlSurface, 'span'> & {
    /** Equivalent airspeed in m/s for full travel and zero travel, respectively. */
    speedLimits?: [number, number];
    /** The power-off glide, for the flap calls (mission/flapCalls.ts): its speed, m/s, and the glide
     *  ratio by notch of flaps, clean first; as many notches as ratios after it. */
    glide?: { speed: number; ratios: number[] };
  } };
  /** dihedral: a V-tail's angle from flat, rad; then the elevator is the ruddervators. */
  stabiliser: SurfaceSpec & { dihedral?: number; elevator: ControlSurface };
  /** at: quarter-chord point at the fin's base. None on a V-tail. */
  fin?: { height: number; chord: number; at: Vec3; rudder: ControlSurface };
  /** Fuselage box, for drag. frontDrag: its coefficient head on; default 0.5, a box's.
   *  ends: where the nose or propeller and the tail touch, along z. Missing: from the box, round the centre of gravity. */
  body: { length: number; width: number; height: number; frontDrag?: number; ends?: [nose: number, tail: number] };
  /**
   * at: the propeller's centre. The prop pulls along +z, turned by the mount's right thrust
   * and down thrust (rad), which kits use to cancel torque and the climb with power. An
   * electric motor (kv, …) or a piston engine (piston).
   */
  motor: (MotorSpec | { piston: PistonSpec }) & { at: Vec3; prop: PropSpec; rightThrust?: number; downThrust?: number };
  /** For an electric motor. */
  battery?: BatterySpec;
  /** Centre of gravity above the ground when parked. */
  gearHeight: number;
  /** Main wheels' distance apart; default 0.3 m (RC models). */
  gearTrack?: number;
  /** Where the nose wheel and the main wheels are, along z. Missing: from the body's ends. */
  axles?: [nose: number, main: number];
  /** A seaplane's floats, in the place of wheels. */
  floats?: FloatsSpec;
  /** How the controls reach the surfaces and the motor. Default: the normal setup. */
  mixer?: MixerSpec;
  /**
   * Spoilers or airbrake, fully up: the share of the wing's lift they spoil (0..1) and the
   * drag coefficient they add on the wing. Missing: the shared defaults (0.4 and 0.08).
   */
  spoilers?: { lift?: number; drag?: number };
}

interface Panel {
  at: Vec3;
  /** Unit vectors: lift side, leading edge direction, along the span (normal × chord). */
  normal: Vec3;
  chord: Vec3;
  span: Vec3;
  area: number;
  /** Along the span, m: for how much of it sits in the prop wash. */
  width: number;
  foil: Airfoil;
  /** Of the whole surface it belongs to. */
  aspect: number;
  incidence: number;
  control?: SurfaceName;
  /** Angle of attack added at full deflection, rad. */
  authority: number;
  isWing: boolean;
  /** With the flaps fully down: lift coefficient added, and profile drag added. */
  flapLift: number;
  flapDrag: number;
  /** Sits in the wing's downwash (the stabiliser). */
  inDownwash: boolean;
}

/** Share of the slipstream's twist the surfaces feel: the fuselage and wing roots block much
 *  of it where it is strongest. Tuned so torque still wins, a little, as on real planes. */
const SWIRL_EFFECT = 0.3;
/** Wing panels per half span: enough for roll damping, tip stall and spins. */
const WING_PANELS = 4;
/** Fuselage drag coefficients along the body axes: side on (x), top on (y), head on (z). */
const BODY_DRAG: Vec3 = [1, 1, 0.5];
/**
 * Flaps work as added camber: lift up and the stall at about the same angle of attack. Thin
 * airfoil theory gives twice the lift real flaps make at large deflections, hence the half.
 * Their profile drag: the moving part as a plate, across the flow by the sine of the angle.
 */
const FLAP_LIFT = 0.5;
const FLAP_DRAG = 1;

function buildPanels(spec: AirplaneSpec): Panel[] {
  const panels: Panel[] = [];
  const { wing, stabiliser: stab, fin } = spec;
  const dihedral = wing.dihedral ?? 0;
  const foil = (name?: AirfoilName) => AIRFOILS[name ?? 'symmetric'];

  const half = (surface: SurfaceSpec, count: number, tilt: number, isWing: boolean,
    control: (distance: number, side: 1 | -1) => [SurfaceName, number] | undefined) => {
    const width = surface.span / 2 / count;
    for (const side of [1, -1] as const) {
      for (let i = 0; i < count; i++) {
        const d = (i + 0.5) * width; // from the root along the span
        const normal: Vec3 = [-side * Math.sin(tilt), Math.cos(tilt), 0];
        const chord: Vec3 = [0, 0, 1];
        const moving = control(d, side);
        panels.push({
          at: [side * d * Math.cos(tilt), surface.at[1] + d * Math.sin(tilt), surface.at[2]],
          normal, chord, span: crossInto(vec3(), normal, chord),
          area: width * surface.chord, width, foil: foil(surface.airfoil), aspect: surface.span / surface.chord,
          incidence: surface.incidence ?? 0,
          control: moving?.[0], authority: moving?.[1] ?? 0,
          isWing, flapLift: 0, flapDrag: 0, inDownwash: !isWing,
        });
      }
    }
  };
  const { aileron } = wing;
  const { elevator } = stab;
  const aileronFrom = wing.span / 2 * (1 - (aileron.span ?? 0.5));
  half(wing, WING_PANELS, dihedral, true, (d, side) => (d < aileronFrom ? undefined
    : [side > 0 ? 'aileronRight' : 'aileronLeft', flapEffectiveness(aileron.chord) * aileron.throw]));
  half(stab, 1, stab.dihedral ?? 0, false,
    (_, side) => [side > 0 ? 'tailRight' : 'tailLeft', flapEffectiveness(elevator.chord) * elevator.throw]);
  if (wing.flap) {
    const { chord, throw: angle } = wing.flap;
    for (const p of panels) {
      if (!p.isWing || p.control) continue; // the inner wing panels, before the ailerons
      p.flapLift = FLAP_LIFT * liftSlope(p.aspect) * flapEffectiveness(chord) * angle;
      p.flapDrag = FLAP_DRAG * chord * Math.sin(angle) ** 2;
    }
  }

  // The fin in two panels, one above the other. The fuselage acts as an end plate: it works
  // as half of a wing twice its height.
  if (!fin) return panels;
  const { rudder } = fin;
  for (let j = 0; j < 2; j++) {
    const normal: Vec3 = [1, 0, 0];
    const chord: Vec3 = [0, 0, 1];
    panels.push({
      at: [0, fin.at[1] + (j + 0.5) * fin.height / 2, fin.at[2]],
      normal, chord, span: crossInto(vec3(), normal, chord),
      area: fin.height / 2 * fin.chord, width: fin.height / 2, foil: AIRFOILS.symmetric, aspect: 2 * fin.height / fin.chord,
      incidence: 0, control: 'rudder', authority: flapEffectiveness(rudder.chord) * rudder.throw,
      isWing: false, flapLift: 0, flapDrag: 0, inDownwash: false,
    });
  }
  return panels;
}

// Scratch, reused every step (the simulation is single-threaded).
const airVelocity = vec3(), f = vec3(), arm = vec3(), fromProp = vec3();
const force = vec3(), moment = vec3(), worldForce = vec3();
const cf: [number, number] = [0, 0];
const out = surfaces();
const EMPTY_MIXER: MixerSpec = {};

export class ComponentAirplane implements FlightModel {
  state: AircraftState;
  private readonly spec: AirplaneSpec;
  private readonly panels: Panel[];
  private readonly body: Body;
  private readonly contacts: Contact[];
  private readonly spring: Suspension;
  private readonly wheelbase: number;
  private readonly floats?: Floats;
  private readonly bodyAreas: Vec3;
  private readonly bodyDrag: Vec3;
  private readonly wingAspect: number;
  private readonly touch = contactResult();
  private readonly power: PropDrive;
  /** The prop's spin axis is body z; -1 when it turns clockwise seen from behind. */
  private readonly spin: number;
  /** Unit vector the prop pulls along. */
  private readonly thrustLine: Vec3;
  /** Body-axis velocity through the air, kept for tests and instruments. */
  readonly airspeed = vec3();
  /** The assist level (assist.ts); acro, the sticks as they are, unless the session sets one. */
  assist: AssistLevel = 'acro';
  /** The radio's dual rates and expo on the sticks (the player's, from the aircraft's setup). */
  stickRates: StickRates = FULL_THROWS;
  /**
   * Brakes by themselves on the wheels at idle throttle, so landings and taxiing stop inside
   * short strips (the player's, from the aircraft's setup). Unset: in easy and trainer only.
   */
  autoBrake?: boolean;
  realistic = false;
  private readonly shaped: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  /** Elevator trim, -1..1 of TRIM_MAX: moved by the trim control (aux), kept when it centres. */
  trim = 0;
  private readonly stabiliser: Stabiliser;
  /** After pose: how far each of POSED is drawn from where the flight has it, rad; undefined when not at all. */
  private posed: number[] | undefined;
  private justPosed = false;

  constructor(spec: AirplaneSpec) {
    this.spec = spec;
    this.panels = buildPanels(spec);
    const { wing, stabiliser, body } = spec;
    this.body = { mass: spec.mass, inertia: spec.inertia ?? airplaneInertia(spec.mass, wing.span, body.length) };
    const shape = {
      span: wing.span,
      tipY: wing.at[1] + wing.span / 2 * Math.sin(wing.dihedral ?? 0),
      rootY: wing.at[1],
      nose: body.ends?.[0] ?? body.length / 2,
      tail: body.ends?.[1] ?? Math.min(-body.length / 2, stabiliser.at[2] - 0.75 * stabiliser.chord),
      gearHeight: spec.gearHeight,
      gearTrack: spec.gearTrack,
      axles: spec.axles,
    };
    if (spec.floats) this.floats = new Floats(spec.floats, spec.mass);
    this.contacts = spec.floats ? floatContacts(shape, spec.floats) : tricycleContacts(shape);
    this.spring = suspension(spec.mass, 3);
    this.wheelbase = this.contacts[0].at[2] - this.contacts[1].at[2];
    this.bodyAreas = [body.length * body.height, body.length * body.width, body.width * body.height];
    this.bodyDrag = [BODY_DRAG[0], BODY_DRAG[1], body.frontDrag ?? BODY_DRAG[2]];
    this.wingAspect = wing.span / wing.chord;
    this.stabiliser = new Stabiliser(wing.span);
    const { motor, battery } = spec;
    if (!('piston' in motor) && !battery) throw new Error('An electric motor needs a battery');
    this.power = 'piston' in motor ? new PistonPower(motor.piston, motor.prop) : new ElectricPower(motor, motor.prop, battery!);
    this.spin = spec.motor.prop.turns === 'counterclockwise' ? 1 : -1;
    const { rightThrust = 0, downThrust = 0 } = spec.motor;
    this.thrustLine = [Math.sin(rightThrust), -Math.sin(downThrust), Math.cos(rightThrust) * Math.cos(downThrust)];
    this.state = this.parked([0, 0, 0], 0);
  }

  private wheelRest() { return this.spec.gearHeight - this.spec.mass * G / (3 * this.spring.stiffness); }
  restHeight(afloat = false): number { return afloat && this.floats ? this.floats.rest : this.wheelRest(); }

  private parked(at: Vec3, heading: number, afloat?: boolean): AircraftState {
    this.power.reset();
    return { ...parkedState(at, heading, this.restHeight(afloat)), power: this.power.state, parts: movingParts() };
  }

  reset(at: Vec3, heading = 0, spawn?: SpawnOptions) {
    resetContactResult(this.touch);
    setVec(this.airspeed, 0, 0, 0);
    this.stabiliser.reset();
    this.posed = undefined;
    this.justPosed = false;
    this.floats?.reset();
    this.trim = 0;
    if (spawn?.agl && spawn.agl > 0) {
      const speed = spawn.speed ?? 0;
      this.power.reset();
      if (speed > 0) {
        // Warm-start the propeller to cruise spin so airborne lessons do not start with prop braking.
        for (let i = 0; i < 60; i++) this.power.step(0.55, speed, 1.225, 1 / 240);
      }
      this.state = { ...airborneState(at, heading, spawn.agl, speed), power: this.power.state, parts: movingParts() };
      return;
    }
    this.state = this.parked(at, heading, spawn?.afloat);
  }

  /** The share of a panel's width inside the prop's slipstream (a cylinder behind the prop). */
  private inWash(p: Panel, prop: Vec3, radius: number) {
    setVec(fromProp, p.at[0] - prop[0], p.at[1] - prop[1], p.at[2] - prop[2]);
    if (fromProp[2] >= 0) return 0; // in front of the prop
    const across = dot(fromProp, p.normal);
    if (Math.abs(across) >= radius) return 0;
    const half = Math.sqrt(radius * radius - across * across);
    const along = dot(fromProp, p.span);
    const overlap = Math.min(along + p.width / 2, half) - Math.max(along - p.width / 2, -half);
    return Math.max(0, overlap) / p.width;
  }

  pose({ roll, pitch, yaw }: Controls, dt: number) {
    const parts = this.state.parts!, before = POSED.map((name) => parts[name]);
    this.setSurfaces(mix({ roll, pitch, yaw, throttle: 0 }, this.spec.mixer ?? EMPTY_MIXER, out));
    const k = Math.exp(-POSE_RATE * dt);
    POSED.forEach((name, i) => { parts[name] += (before[i] - parts[name]) * k; });
    this.justPosed = true;
  }

  /** The drawn surfaces, from the mixer's shares of their throws. */
  private setSurfaces(share: Surfaces) {
    const parts = this.state.parts!, { wing, stabiliser, fin } = this.spec;
    parts.aileronLeft = share.aileronLeft * wing.aileron.throw;
    parts.aileronRight = share.aileronRight * wing.aileron.throw;
    parts.elevator = (share.tailLeft + share.tailRight) / 2 * stabiliser.elevator.throw;
    parts.rudder = fin ? share.rudder * fin.rudder.throw : 0;
  }

  /** The first moments of flight after pose: the drawn surfaces ease from where they were to where they now are. */
  private easeFromPose(dt: number) {
    const parts = this.state.parts!, off = this.posed!, k = Math.exp(-UNPOSE_RATE * dt);
    let left = 0;
    for (let i = 0; i < POSED.length; i++) {
      parts[POSED[i]] += off[i];
      off[i] *= k;
      left = Math.max(left, Math.abs(off[i]));
    }
    if (left < 1e-3) this.posed = undefined;
  }

  /**
   * The panels' lift and drag, added to `force` and `moment` (body axes). A method of its own, with
   * its arithmetic written out: inside step, V8 no longer inlines the vector helpers, and boxes
   * every number that goes in or out of them (pnpm alloc).
   */
  private panelForces(vb: Vec3, air: Air, spoilers: number) {
    const s = this.state, w = s.rates, prop = this.spec.motor.at;
    const { washSpeed, washRadius } = this.power;
    const swirl = this.spin * this.power.washSwirl * SWIRL_EFFECT;
    const halfRho = 0.5 * air.density;
    // Wing first, so the stabiliser knows the wing's lift for the downwash.
    let wingLift = 0, wingArea = 0, stall = 0;
    for (let i = 0; i < this.panels.length; i++) {
      const p = this.panels[i], at = p.at, along = p.span, n = p.normal, chord = p.chord;
      // The panel's velocity through the air.
      let ux = w[1] * at[2] - w[2] * at[1] + vb[0];
      let uy = w[2] * at[0] - w[0] * at[2] + vb[1];
      let uz = w[0] * at[1] - w[1] * at[0] + vb[2];
      const share = washSpeed > 0 ? this.inWash(p, prop, washRadius) : 0;
      if (share > 0) {
        // The slipstream: faster air from ahead, twisting the way the prop turns.
        uz += washSpeed * share;
        ux += swirl * fromProp[1] * share;
        uy -= swirl * fromProp[0] * share;
      }
      const across = -(ux * along[0] + uy * along[1] + uz * along[2]); // spanwise flow makes no lift
      ux += along[0] * across; uy += along[1] * across; uz += along[2] * across;
      const v2 = ux * ux + uy * uy + uz * uz;
      if (v2 < 1e-4) continue;
      const speed = Math.sqrt(v2);
      let alpha = Math.atan2(-(ux * n[0] + uy * n[1] + uz * n[2]), ux * chord[0] + uy * chord[1] + uz * chord[2]) + p.incidence;
      if (p.control) alpha += p.authority * out[p.control];
      if (p.inDownwash && wingArea > 0) alpha -= 2 * (wingLift / wingArea) / (Math.PI * this.wingAspect);
      coefficients(alpha, p.foil, p.aspect, cf, p.flapLift * out.flap);
      cf[1] += p.flapDrag * out.flap;
      if (p.isWing && spoilers) {
        cf[0] *= 1 - (this.spec.spoilers?.lift ?? SPOILER_LIFT) * spoilers;
        cf[1] += (this.spec.spoilers?.drag ?? SPOILER_DRAG) * spoilers;
      }
      if (p.isWing) {
        wingLift += cf[0] * p.area; wingArea += p.area;
        stall = Math.max(stall, Math.abs(alpha) / p.foil.stall);
      }
      const qS = halfRho * v2 * p.area, up = qS * cf[0] / speed, back = -qS * cf[1] / speed;
      // Lift: perpendicular to the airflow, along u × span. Drag: along u.
      const fx = (uy * along[2] - uz * along[1]) * up + ux * back;
      const fy = (uz * along[0] - ux * along[2]) * up + uy * back;
      const fz = (ux * along[1] - uy * along[0]) * up + uz * back;
      force[0] += fx; force[1] += fy; force[2] += fz;
      moment[0] += at[1] * fz - at[2] * fy;
      moment[1] += at[2] * fx - at[0] * fz;
      moment[2] += at[0] * fy - at[1] * fx;
    }
    s.stall = stall;
  }

  step(sticks: Controls, dt: number, world: World, time = 0) {
    const s = this.state;
    if (s.crashed) {
      if (s.inWater) stepWaterCrash(s, this.body, this.contacts, this.spring, world, this.touch, dt);
      return;
    }
    const q = s.orientation;
    const air = world.air(s.position, time);
    setVec(airVelocity, s.velocity[0] - air.wind[0], s.velocity[1] - air.wind[1], s.velocity[2] - air.wind[2]);
    const vb = unrotateInto(this.airspeed, q, airVelocity);
    // The radio's rates and expo come first, as on a real one: the receiver's gyro (the
    // stabiliser) sees the sticks as shaped.
    const shaped = this.shaped, r = flownRates(this.stickRates, sticks.aux?.rates);
    shaped.roll = shapeStick(sticks.roll, r.roll);
    // Trim: held off centre, the trim control moves it at TRIM_RATE; it adds to the stick.
    const trimRate = sticks.aux?.trim ?? 0;
    if (Math.abs(trimRate) > TRIM_DEAD) this.trim = Math.max(-1, Math.min(1, this.trim + trimRate * TRIM_RATE * dt));
    s.trim = this.trim;
    shaped.pitch = Math.max(-1, Math.min(1, shapeStick(sticks.pitch, r.pitch) + this.trim * TRIM_MAX));
    shaped.yaw = shapeStick(sticks.yaw, r.yaw);
    shaped.throttle = sticks.throttle;
    shaped.aux = sticks.aux;
    const wheels = s.position[1] - world.heightAt(s.position[0], s.position[2], s.position[1]) - this.wheelRest();
    const c = this.stabiliser.apply(this.assist, shaped, s, vb, dt, wheels, !!this.floats);
    setVec(force, 0, 0, 0);
    setVec(moment, 0, 0, 0);
    mix(c, this.spec.mixer ?? EMPTY_MIXER, out);
    const halfRho = 0.5 * air.density;
    const parts = s.parts!, { wing } = this.spec;
    if (this.realistic && wing.flap?.speedLimits && out.flap > 0) {
      const [full, up] = wing.flap.speedLimits;
      const speed = Math.sqrt(dot(vb, vb) * air.density / 1.225);
      out.flap = Math.min(out.flap, Math.max(0, (up - speed) / (up - full)));
    }
    const shown = this.justPosed ? POSED.map((name) => parts[name]) : undefined;
    this.setSurfaces(out);
    if (shown) {
      this.posed = shown.map((was, i) => was - parts[POSED[i]]);
      this.justPosed = false;
    }
    if (this.posed) this.easeFromPose(dt);
    parts.flap = wing.flap ? out.flap * wing.flap.throw : 0;
    const spoilers = Math.min(1, Math.max(0, c.aux?.spoilers ?? 0));
    parts.spoiler = spoilers * SPOILER_ANGLE;
    parts.throttle = Math.max(0, Math.min(1, out.throttle));
    parts.flapLever = Math.max(0, Math.min(1, out.flap));

    // Motor and propeller first: the panels behind it feel its wash.
    const prop = this.spec.motor.at;
    // Engine stop (aux): the motor off (no power), or the engine cut (below 0, PistonPower);
    // switched back, it runs again.
    const stopped = c.aux?.engineStop === 1 ? (this.power instanceof PistonPower ? -1 : 0) : undefined;
    parts.cutoff = stopped !== undefined;
    drive[0] = stopped ?? out.throttle; drive[1] = dot(vb, this.thrustLine); drive[2] = air.density; drive[3] = dt;
    this.power.turn();
    const { thrust } = this.power.state;
    parts.prop = (parts.prop + this.spin * this.power.omega * dt) % (2 * Math.PI);
    addScaled(force, this.thrustLine, thrust);
    setVec(f, this.thrustLine[0] * thrust, this.thrustLine[1] * thrust, this.thrustLine[2] * thrust);
    addScaled(moment, crossInto(arm, prop, f), 1);
    // The motor turns the prop one way and the airframe the other: torque roll.
    moment[2] -= this.spin * this.power.torque;
    // The spinning prop is a gyroscope: turning its axis pushes it at right angles.
    const h = this.spin * this.power.inertia * this.power.omega;
    moment[0] -= s.rates[1] * h;
    moment[1] += s.rates[0] * h;

    this.panelForces(vb, air, spoilers);

    // Fuselage drag along each body axis.
    for (let i = 0; i < 3; i++) force[i] -= halfRho * this.bodyDrag[i] * this.bodyAreas[i] * vb[i] * Math.abs(vb[i]);

    rotateInto(worldForce, q, force);
    worldForce[1] -= this.spec.mass * G;

    const groundSpeed = magnitude(s.velocity[0], s.velocity[2]);
    const steer = c.yaw * Math.atan(this.wheelbase / Math.max(4, groundSpeed));
    // Wheel braking: the brake control (aux) at any throttle, as much as it is pulled; at idle,
    // the automatic brakes (autoBrake), or full forward elevator as an old trick for sport/acro.
    const idle = out.throttle < 0.03;
    const auto = this.autoBrake ?? (!this.realistic && (this.assist === 'easy' || this.assist === 'trainer'));
    const held = c.aux?.parkingBrake === 1 ? 1 : Math.min(1, Math.max(0, c.aux?.brake ?? 0));
    const brake = Math.max(held, idle ? Math.max(auto ? AUTO_BRAKE : 0, !this.realistic && c.pitch < -0.5 ? 0.8 : 0) : 0);
    const touch = contactForces(s, this.contacts, this.spring, steer, world, this.touch, brake);
    limitHit(s, this.body, this.contacts, touch, worldForce, moment, dt);
    addScaled(worldForce, touch.force, 1);
    addScaled(moment, touch.moment, 1);

    const water = this.floats?.step(s, c.yaw, world);
    if (water) {
      addScaled(worldForce, water.force, 1);
      addScaled(moment, water.moment, 1);
    }

    integrate(s, this.body, worldForce, moment, dt);
    s.onGround = touch.onGround || !!water?.wet;
    if (touch.crashed || water?.crashed) { s.crashed = true; s.inWater = touch.inWater || !!water?.wet; }
  }
}
