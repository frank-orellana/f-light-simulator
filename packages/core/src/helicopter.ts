// A single main rotor helicopter with a tail rotor (docs/helicopter-physics-decision.md): blade
// element and momentum theory on one disc, its tip-path plane following the cyclic with a
// flapping lag, rotor rpm from its inertia and the torques on it, an engine or an electric
// motor through a one-way clutch, a governor, a tail rotor geared to the main one, fuselage
// drag and the tail's fin and stabiliser.
// Behaviours that come out of it: ground effect, translational lift, the main rotor's torque
// and the pedal that answers it, autorotation, rotor rpm decay and blade stall, the vortex
// ring state (an empirical inflow curve through it), low G on a teetering rotor and mast
// bumping. Numbers without a source are marked ESTIMATE and listed in
// docs/aircraft-open-questions.md.
//
// Body axes as everywhere: x right, y up, z forward. Body rates: a pitch up is negative about
// x, a yaw right positive about y (clockwise seen from above), a roll right negative about z.
import type { AssistLevel } from './assist.ts';
import { contactForces, limitHit, contactResult, resetContactResult, stepWaterCrash, suspension, type Contact, type Suspension } from './contacts.ts';
import { airborneState, movingParts, parkedState, POSE_RATE, UNPOSE_RATE, type AircraftState, type FlightModel, type RotorState, type SpawnOptions } from './flightModel.ts';
import { flownRates, FULL_THROWS, shapeStick, type Controls, type StickRates } from './input.ts';
import { addScaled, crossInto, dot, magnitude, rotateInto, setVec, unrotateInto, vec3, type Vec3 } from './math.ts';
import { EMPTY_CELL, FULL_CELL, type BatterySpec, type PowerState } from './propulsion.ts';
import { integrate, type Body } from './rigidBody.ts';
import type { World } from './world.ts';

const G = 9.81;
const DEG = Math.PI / 180;
const RPM = 2 * Math.PI / 60;
const SEA_LEVEL = 1.225;

/** One rotor's blades, for blade element theory. */
export interface BladeSpec {
  radius: number;
  blades: number;
  chord: number;
  /** Linear twist root to tip, rad (washout negative). */
  twist: number;
  /** Lift curve slope per rad, and profile drag coefficient. */
  liftSlope: number;
  drag: number;
  /** The highest blade loading (C_T/σ) before the blades stall. */
  stall: number;
}

export interface MainRotorSpec extends BladeSpec {
  /** Rotor speed at 100 %, rpm. */
  rpm: number;
  /** Blades and hub about the shaft, kg·m². */
  inertia: number;
  /** Seen from above. */
  turns: 'clockwise' | 'counterclockwise';
  /** Hub, body axes from the centre of gravity, m. */
  hub: Vec3;
  /** Moment on the mast per rad of disc tilt, N·m/rad: a stiff hub's (dampers, offset hinges);
   *  0 for a teetering rotor, which only tilts its thrust. */
  stiffness: number;
  /** A teetering rotor's flap stops, rad: the disc tilting this far from the mast is mast
   *  bumping, the end of the flight. */
  flapStop?: number;
  /** Lock number: how fast the disc follows the cyclic and the mast (blade aero over inertia). */
  lock: number;
  /** Blade pitch at 75 % radius, collective down and up, rad. A second range for 3D flying. */
  collective: [number, number];
  collective3d?: [number, number];
  /** Most disc tilt from the cyclic, rad. */
  cyclic: number;
}

export interface TailRotorSpec extends BladeSpec {
  /** Hub, body axes from the centre of gravity, m. */
  at: Vec3;
  /** Tail rotor turns per main rotor turn. */
  gear: number;
  /** Blade pitch range, rad. The pedal against the main rotor's torque (the left one if it
   *  turns counterclockwise) opens it. */
  pitch: [number, number];
}

/** A piston engine through a belt, a one-way (sprag) clutch and a gearbox. */
export interface PistonDriveSpec {
  kind: 'piston';
  /** Rated power at sea level, throttle open, W; and the most it is allowed (a derated
   *  engine's manifold pressure limit), W. Both at the governed rpm. */
  power: number;
  limit: number;
  /** Engine turns per rotor turn. */
  ratio: number;
  /** Crankshaft, flywheel and cooling fan, kg·m². */
  inertia: number;
  /** Throttle with the twist grip closed, 0..1. */
  idle: number;
  /** Throttle the correlator opens with the collective down and up, 0..1. */
  correlator: [number, number];
  /** Shaft power the gearboxes, belts and fan keep, a share. */
  losses: number;
}

/** A brushless motor through a pinion and a one-way bearing, on a lithium polymer pack. */
export interface ElectricDriveSpec {
  kind: 'electric';
  kv: number;
  resistance: number;
  /** Motor turns per rotor turn. */
  ratio: number;
  /** Bell and pinion, kg·m². */
  inertia: number;
  battery: BatterySpec;
  losses: number;
}

export interface HeliSpec {
  /** Flying, kg. */
  mass: number;
  /** About the body axes, kg·m²: x (pitch), y (yaw), z (roll). */
  inertia: Vec3;
  rotor: MainRotorSpec;
  tail: TailRotorSpec;
  drive: PistonDriveSpec | ElectricDriveSpec;
  /** The governor's rotor speed, a share of 100 %. */
  governed: number;
  /** Fuselage flat-plate drag areas, m²: from the side (x), from above (y), from the front (z). */
  drag: Vec3;
  /** The tail's horizontal stabiliser and vertical fin: where (body axes) and how big (m²). */
  stabiliser: { at: Vec3; area: number };
  fin: { at: Vec3; area: number };
  /**
   * Skids: track, front and back ends, and how far below the centre of gravity with nothing on their springs, which settle by
   * 2 cm (an RC one's by 4 mm): as much more than in the model, whose skids then stand on the ground.
   */
  skids: { height: number; track: number; front: number; back: number };
  /** Rotor speeds that warn, shares of 100 %: the low-rpm horn and the high-rpm alert. */
  warn: { low: number; high: number };
  /** RC: a flybarless unit and a heading-hold gyro always fly it; the assist level picks its
   *  modes. Full size: the assist level adds what a sim's helpers would. */
  flybarless?: boolean;
}

// ——— The rotor disc ———

/** Thrust and aerodynamic torque of a rotor, from its blades and the air through it. */
export interface RotorLoads {
  thrust: number;
  torque: number;
  /** Blade loading C_T/σ, and how far past the stall (0 below it). */
  loading: number;
  stalled: number;
}

const solidity = (b: BladeSpec) => b.blades * b.chord / (Math.PI * b.radius);
const discArea = (b: BladeSpec) => Math.PI * b.radius ** 2;
/** From this share of its speed a rotor holds its disc by its own turning. ESTIMATE */
const FREE = 0.2;
/** Induced power factor: a real rotor's tip losses and uneven inflow (Leishman, typical). */
const KAPPA = 1.15;
/**
 * The most a stalled blade drags: across the air it is a flat plate. Without an end to it, a rotor slowed in flight dragged by
 * the fourth power of the speed: it stopped within a tenth of a second and threw the helicopter into a spin without limit.
 */
const FLAT_PLATE = 1.3; // ESTIMATE

/**
 * What a rotor turns in, for loadsOf and downwashOf: its speed, rad/s, and pitch; the climb, edgewise and induced air, m/s;
 * the air's density; and the share of the downwash that the ground leaves. Left here, not passed: V8 makes an object, 16
 * bytes, of each fraction passed to a call that it does not inline, and two rotors ask 240 times a second (pnpm alloc).
 */
const turning = new Float64Array(7);
const OMEGA = 0, PITCH = 1, CLIMB_AIR = 2, EDGEWISE = 3, INDUCED = 4, DENSITY = 5, GROUND_LEFT = 6;
/** What downwashOf found, m/s. */
const downwash = new Float64Array(1);

/**
 * Blade element theory, uniform inflow. pitch: at 75 % radius, rad; omega: rad/s; climb: the
 * rotor's speed along its thrust axis (m/s, positive with the thrust); edgewise: the air's
 * speed across the disc; induced: the downwash through it, m/s.
 */
export function rotorLoads(
  b: BladeSpec, omega: number, pitch: number, climb: number, edgewise: number, induced: number,
  density: number, out: RotorLoads,
): RotorLoads {
  turning[OMEGA] = omega; turning[PITCH] = pitch; turning[CLIMB_AIR] = climb; turning[EDGEWISE] = edgewise; turning[INDUCED] = induced; turning[DENSITY] = density;
  loadsOf(b, out);
  return out;
}

/** rotorLoads, by what is in `turning`. */
function loadsOf(b: BladeSpec, out: RotorLoads) {
  const omega = turning[OMEGA], pitch = turning[PITCH], climb = turning[CLIMB_AIR], edgewise = turning[EDGEWISE], induced = turning[INDUCED], density = turning[DENSITY];
  const tip = Math.max(1, omega * b.radius), sigma = solidity(b);
  const mu = edgewise / tip, lambda = (climb + induced) / tip;
  const root = pitch - 0.75 * b.twist;
  const ct = sigma * b.liftSlope / 2 * (root * (1 / 3 + mu * mu / 2) + b.twist / 4 * (1 + mu * mu) - lambda / 2);
  // Past the stall, thrust stops growing and the blades drag far more: the rotor slows.
  const limit = b.stall * sigma;
  const over = Math.max(0, Math.abs(ct) / limit - 1);
  const thrustCoefficient = over > 0 ? Math.sign(ct) * limit : ct;
  const cd = Math.min(b.drag * (1 + 10 * over), FLAT_PLATE); // ESTIMATE
  const inducedTerm = induced * thrustCoefficient > 0 ? KAPPA : 1;
  const cq = thrustCoefficient * (climb + inducedTerm * induced) / tip + sigma * cd / 8 * (1 + 4.65 * mu * mu);
  const q = density * discArea(b) * tip * tip;
  out.thrust = q * thrustCoefficient;
  out.torque = q * b.radius * cq;
  out.loading = thrustCoefficient / sigma;
  out.stalled = over;
}

/**
 * The steady downwash (m/s) of a rotor giving this thrust: momentum theory with forward speed
 * (Glauert), and in a slow descent, where momentum theory fails, the empirical curve through
 * the vortex ring state (Leishman, Principles of Helicopter Aerodynamics, κ = 1.15, scaled to
 * 1 in the hover since κ is applied in the power), and the windmill brake state below it.
 * ground: the factor ground effect leaves (groundEffect()), 1 out of it.
 */
export function inducedVelocity(
  thrust: number, climb: number, edgewise: number, density: number, area: number, ground = 1,
) {
  turning[CLIMB_AIR] = climb; turning[EDGEWISE] = edgewise; turning[DENSITY] = density; turning[GROUND_LEFT] = ground;
  thrusts.thrust = thrust;
  downwashOf(thrusts, area);
  return downwash[0];
}
const thrusts = { thrust: 0 };

/** inducedVelocity at these loads' thrust, by what is in `turning`; left in `downwash`. */
function downwashOf(loads: { readonly thrust: number }, area: number) {
  const { thrust } = loads, climb = turning[CLIMB_AIR], edgewise = turning[EDGEWISE], density = turning[DENSITY], ground = turning[GROUND_LEFT];
  const sign = thrust < 0 ? -1 : 1;
  const hover = Math.sqrt(Math.abs(thrust) / (2 * density * area));
  if (hover < 1e-6) { downwash[0] = 0; return; }
  const x = sign * climb / hover, m = edgewise / hover;
  let axial: number;
  if (x >= 0) axial = -x / 2 + Math.sqrt(x * x / 4 + 1);
  else if (x <= -2) axial = -x / 2 - Math.sqrt(x * x / 4 - 1);
  else axial = (1.15 - 1.125 * x - 1.372 * x * x - 1.718 * x ** 3 - 0.655 * x ** 4) / 1.15;
  let v = axial;
  const w = Math.min(1, m / 1.5);
  if (w > 0) {
    // Glauert: v·√(m² + (x + v)²) = 1, by Newton from the axial answer.
    let a = Math.max(axial, 0.05);
    for (let i = 0; i < 8; i++) {
      const r = Math.sqrt(m * m + (x + a) ** 2);
      const slope = r + a * (x + a) / r;
      a = Math.max(0.01, a - (a * r - 1) / (Math.abs(slope) > 1e-6 ? slope : 1e-6));
    }
    v = (1 - w) * axial + w * a;
  }
  // Ground effect fades as forward speed blows the wake away (Cheeseman and Bennett's form).
  const g = 1 - (1 - ground) / (1 + m * m);
  downwash[0] = sign * hover * v * g;
}

/** Ground effect: the share of the downwash left with the hub this high above the ground. An
 *  empirical fit in Hayden's form, its constant set so the published hover ceilings hold (ESTIMATE). */
export function groundEffect(height: number, radius: number) {
  if (!(height > 0)) return 0.6;
  const r = 2 * radius / Math.max(height, 0.5 * radius);
  return Math.min(1, 1 / (0.9926 + GROUND_EFFECT * r * r));
}
const GROUND_EFFECT = 0.05; // ESTIMATE: Hayden's 0.0379 is on total power, ours on the downwash

/** Thrust, power and pitch of a rotor held steady: the pitch giving `thrust`, by bisection. */
export function trimRotor(
  b: BladeSpec, omega: number, thrust: number, climb: number, edgewise: number, density: number, ground = 1,
) {
  const loads: RotorLoads = { thrust: 0, torque: 0, loading: 0, stalled: 0 };
  const area = discArea(b);
  let low = -20 * DEG, high = 25 * DEG, induced = 0;
  for (let i = 0; i < 40; i++) {
    const pitch = (low + high) / 2;
    induced = 0;
    for (let k = 0; k < 60; k++) {
      rotorLoads(b, omega, pitch, climb, edgewise, induced, density, loads);
      induced = 0.5 * induced + 0.5 * inducedVelocity(loads.thrust, climb, edgewise, density, area, ground);
    }
    if (loads.thrust < thrust) low = pitch; else high = pitch;
  }
  return { pitch: (low + high) / 2, power: loads.torque * omega, torque: loads.torque, induced, loads };
}

/** Shaft power (W) to hover at this weight and air density, main and tail rotors, losses
 *  included, at the governed rpm; skids `skidHeight` above the ground, or out of ground effect. */
export function hoverPower(spec: HeliSpec, mass: number, density: number, skidHeight = Infinity) {
  const { rotor, tail } = spec;
  const omega = rotor.rpm * RPM * spec.governed;
  const height = skidHeight + spec.skids.height + rotor.hub[1];
  const ground = Number.isFinite(height) ? groundEffect(height, rotor.radius) : 1;
  const main = trimRotor(rotor, omega, mass * G / (1 - DOWNLOAD), 0, 0, density, ground);
  const arm = magnitude(tail.at[0], tail.at[2]);
  const anti = trimRotor(tail, omega * tail.gear, main.torque / arm, 0, 0, density);
  return {
    power: (main.power + anti.power) / (1 - spec.drive.losses),
    collective: main.pitch, tailPitch: anti.pitch, main, tail: anti,
  };
}

/** The fuselage's download in the hover, a share of the weight. ESTIMATE: 3 %, typical. */
const DOWNLOAD = 0.03;

/** Shaft power the engine gives at the governed rpm, throttle open, W. */
export function availablePower(spec: HeliSpec, density: number) {
  const d = spec.drive;
  if (d.kind === 'piston') return Math.min(d.limit, d.power * altitudeLapse(density)) * (1 - d.losses);
  const omega = spec.rotor.rpm * RPM * spec.governed * d.ratio;
  const volts = d.battery.cells * FULL_CELL, kv = d.kv * RPM;
  const amps = (volts - omega / kv) / (d.resistance + d.battery.cells * (d.battery.resistance ?? 0.005));
  return Math.max(0, amps * omega / kv) * (1 - d.losses);
}

/** A normally aspirated engine's power at this air density, a share of sea level's (Gagg and Ferrar). */
/** Sea-level pressure, inHg, and the share of it an idling engine's manifold holds (ESTIMATE). */
const SEA_LEVEL_INHG = 29.92;
const IDLE_MANIFOLD = 0.4;
/**
 * A piston engine's manifold pressure, inHg (an ESTIMATE): the air's pressure outside (from its
 * density, as in the standard atmosphere) less what the throttle plate holds back, from about
 * 40 % at idle to all of it wide open. Stopped, the manifold reads the air outside.
 */
export function manifoldPressure(density: number, throttle: number, running = true) {
  const outside = SEA_LEVEL_INHG * (density / SEA_LEVEL) ** 1.235;
  if (!running) return outside;
  return outside * (IDLE_MANIFOLD + (1 - IDLE_MANIFOLD) * Math.max(0, Math.min(1, throttle)));
}
const altitudeLapse = (density: number) => Math.max(0, (density / SEA_LEVEL - 0.12) / 0.88);

// ——— Assists ———

interface HeliTuning {
  /** Cyclic: tilts to an attitude (self-levelling, at most `angle` rad), holds a rate, or
   *  moves the disc directly. */
  cyclic: 'attitude' | 'rate' | 'direct';
  angle: number;
  /** Full-stick rate, rad/s, in rate mode. */
  rate: number;
  /** Pedals: hold a yaw rate (heading hold), or set the tail rotor's pitch directly. */
  pedals: 'rate' | 'direct';
  /** Collective centred holds height, and the sticks let go stop the drift. */
  hold: boolean;
  /** The governor holds the rotor's speed. Off: the correlator alone. */
  governor: boolean;
  /** The 3D collective range (RC). */
  wide: boolean;
  /** Backs the collective off when the rotor droops: no overpitching (full size). */
  protect: boolean;
}

const FULL_SIZE: Record<AssistLevel, HeliTuning> = {
  easy: { cyclic: 'attitude', angle: 20 * DEG, rate: 30 * DEG, pedals: 'rate', hold: true, governor: true, wide: false, protect: true },
  trainer: { cyclic: 'attitude', angle: 25 * DEG, rate: 30 * DEG, pedals: 'rate', hold: false, governor: true, wide: false, protect: true },
  sport: { cyclic: 'rate', angle: 0, rate: 45 * DEG, pedals: 'rate', hold: false, governor: true, wide: false, protect: true },
  acro: { cyclic: 'direct', angle: 0, rate: 0, pedals: 'direct', hold: false, governor: false, wide: false, protect: false },
};
const RC: Record<AssistLevel, HeliTuning> = {
  easy: { cyclic: 'attitude', angle: 25 * DEG, rate: 150 * DEG, pedals: 'rate', hold: true, governor: true, wide: false, protect: false },
  trainer: { cyclic: 'attitude', angle: 40 * DEG, rate: 200 * DEG, pedals: 'rate', hold: false, governor: true, wide: false, protect: false },
  sport: { cyclic: 'rate', angle: 0, rate: 250 * DEG, pedals: 'rate', hold: false, governor: true, wide: true, protect: false },
  acro: { cyclic: 'rate', angle: 0, rate: 400 * DEG, pedals: 'rate', hold: false, governor: true, wide: true, protect: false },
};
/** Full-size yaw rate at full pedal in rate mode, RC's (a heading-hold gyro's), rad/s. */
const YAW_RATE = { full: 40 * DEG, rc: 400 * DEG };
/** Attitude modes: rad/s of rate asked per rad off; drift braking, rad per m/s; climb at full collective, m/s. */
const LEVEL_GAIN = 3, BRAKE = 0.03, CLIMB = 3;
/** Governors: active above this rotor speed (a share), and their gains per share of rpm off. */
const GOVERNOR_ON = 0.8;
/** The twist grip: its dead zone, how fast it rolls held at full (share of its range per s), and
 *  the most throttle it adds or takes from the correlator's. */
const GRIP_DEAD = 0.1, GRIP_RATE = 0.5, GRIP_RANGE = 0.3; // ESTIMATE
/** A cold start's spool-up (startCold), s from a standing rotor to the governed rpm: an RC
 *  ESC's soft start, a full-size engine's run-up with the clutch in. */
export const SPOOL_UP = { rc: 8, full: 15 }; // ESTIMATE

// Scratch, reused every step.
const up = vec3(), right = vec3(), forward = vec3(), vb = vec3(), force = vec3(), moment = vec3();
const worldForce = vec3(), f = vec3(), arm = vec3(), local = vec3(), hub = vec3(), n = vec3();

export class Helicopter implements FlightModel {
  state: AircraftState;
  assist: AssistLevel = 'trainer';
  readonly spec: HeliSpec;
  /** The radio's dual rate and expo on the cyclic and pedals (the aircraft's setup). */
  stickRates: StickRates = FULL_THROWS;
  private readonly shaped: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  private readonly commands = { roll: 0, pitch: 0, throttle: 0, governing: false };
  /** Body-axis velocity through the air, for instruments. */
  readonly airspeed = vec3();
  private readonly body: Body;
  private readonly contacts: Contact[];
  private readonly spring: Suspension;
  private readonly touch = contactResult();
  private readonly loads: RotorLoads = { thrust: 0, torque: 0, loading: 0, stalled: 0 };
  private readonly tailLoads: RotorLoads = { thrust: 0, torque: 0, loading: 0, stalled: 0 };
  private readonly rotor: RotorState = rotorState();
  private readonly power?: PowerState;
  private readonly spin: number;
  private readonly omega100: number;
  /** Rotor and engine speeds (engine's in rotor terms: rad/s of the rotor it would turn). */
  private omega = 0;
  private engine = 0;
  private induced = 0;
  private tailInduced = 0;
  /** Disc tilt from the mast, rad: forward, right. */
  private discPitch = 0;
  private discRoll = 0;
  /** After pose: how far the disc is drawn from that tilt, rad (forward, right). */
  private readonly posed = [0, 0];
  private time = 0;
  /** Air density this step. */
  private rho = SEA_LEVEL;
  private charge = 1;
  private volts = 0;
  /** Controller memories: rate integrals (roll, pitch, yaw), governor, climb. */
  private readonly integral = vec3();
  /** Rate mode: the cyclic's asked roll and pitch rates, eased in (no overshoot on a stick snap). */
  private readonly asked = [0, 0];
  private governorIntegral = 0;
  /** A cold start's spool-up, 0 to 1: the governor's rpm rises with it to the governed one. 1:
   *  spun up (every start but startCold's). */
  private spool = 1;
  /** The twist grip, -1..1: rolled on or off from the correlator's throttle (governor off). */
  private grip = 0;
  /** Easy: the drift summed up (forward, right), so the hover leans against the tail rotor's push. */
  private readonly drift = [0, 0];
  private climbIntegral = 0;
  /** Rotor protection: how far the collective's top is brought down, rad. */
  private pitchCut = 0;
  /** Collective and tail pitch in the hover at sea level; control power per rad of disc tilt
   *  (roll, pitch, rad/s²) and of tail pitch (yaw). */
  private readonly hover: { collective: number; tail: number; torque: number; thrustSlope: number };
  private readonly authority: Vec3;
  /** Last step's controls as blade pitches, for the warnings and the drawing. */
  private collective = 0;
  private tailPitch = 0;

  constructor(spec: HeliSpec) {
    this.spec = spec;
    const { mass, rotor, tail, skids } = spec;
    this.body = { mass, inertia: spec.inertia };
    this.spin = rotor.turns === 'clockwise' ? 1 : -1;
    this.omega100 = rotor.rpm * RPM;
    const { track: t, front, back } = skids, h = skids.height;
    const R = rotor.radius, y = rotor.hub[1], z = rotor.hub[2], tr = tail.radius;
    this.contacts = [
      { at: [-t / 2, -h, front], wheel: 'skid', crashSpeed: 3, slip: SKID_SLIP }, // ESTIMATE: a hard landing
      { at: [t / 2, -h, front], wheel: 'skid', crashSpeed: 3, slip: SKID_SLIP },
      { at: [-t / 2, -h, back], wheel: 'skid', crashSpeed: 3, slip: SKID_SLIP },
      { at: [t / 2, -h, back], wheel: 'skid', crashSpeed: 3, slip: SKID_SLIP },
      { at: [0, tail.at[1] - 1.2 * tr, tail.at[2]], crashSpeed: 1.5 }, // tail stinger
      // Blade tips: any touch ends the flight.
      { at: [R, y, z], crashSpeed: 0, crashSlide: 0 }, { at: [-R, y, z], crashSpeed: 0, crashSlide: 0 },
      { at: [0, y, z + R], crashSpeed: 0, crashSlide: 0 }, { at: [0, y, z - R], crashSpeed: 0, crashSlide: 0 },
      { at: [tail.at[0], tail.at[1] - tr, tail.at[2]], crashSpeed: 0, crashSlide: 0 },
      { at: [tail.at[0], tail.at[1], tail.at[2] - tr], crashSpeed: 0, crashSlide: 0 },
      { at: [0, y + 0.05 * R, z], crashSpeed: 0.5, crashSlide: 1 }, // the mast: upside down
    ];
    this.spring = suspension(mass, 4, mass > 50 ? 0.02 : 0.004);
    if (spec.drive.kind === 'electric') this.power = { rpm: 0, volts: 0, amps: 0, charge: 1, thrust: 0 };
    const trim = hoverPower(spec, mass, SEA_LEVEL);
    const omega = this.omega100 * spec.governed;
    const a = trimRotor(rotor, omega, mass * G + 50, 0, 0, SEA_LEVEL);
    const thrustSlope = (a.loads.thrust - trim.main.loads.thrust) / (a.pitch - trim.collective || 1e-6);
    this.hover = { collective: trim.collective, tail: trim.tailPitch, torque: trim.main.torque, thrustSlope };
    // Moment per rad of disc tilt: the hub's spring and the thrust's lever at a hover.
    const tilt = rotor.stiffness + mass * G * magnitude(rotor.hub[1], 0);
    const arm = magnitude(tail.at[0], tail.at[2]);
    const tailSlope = trimRotor(tail, omega * tail.gear, trim.tail.loads.thrust + 0.05 * mass * G, 0, 0, SEA_LEVEL);
    const yaw = arm * (tailSlope.loads.thrust - trim.tail.loads.thrust) / (tailSlope.pitch - trim.tailPitch || 1e-6);
    this.authority = [tilt / spec.inertia[2], tilt / spec.inertia[0], yaw / spec.inertia[1]];
    this.state = this.parked([0, 0, 0], 0);
  }

  private get tuning() { return (this.spec.flybarless ? RC : FULL_SIZE)[this.assist]; }

  /** The height of its position above its skids' bottom at rest (m), as it stands on them. */
  restHeight(): number { return this.spec.skids.height - this.spec.mass * G / (4 * this.spring.stiffness); }

  private parked(at: Vec3, heading: number): AircraftState {
    // Ready to lift: the rotor at its governed speed, collective down (a relaxed start; a
    // realistic one then calls startCold).
    this.omega = this.engine = this.omega100 * this.spec.governed;
    this.spool = 1;
    this.induced = this.tailInduced = 0;
    this.discPitch = this.discRoll = 0;
    this.posed[0] = this.posed[1] = 0;
    this.time = 0;
    this.charge = 1;
    resetContactResult(this.touch);
    setVec(this.airspeed, 0, 0, 0);
    this.loads.thrust = this.loads.torque = this.loads.loading = this.loads.stalled = 0;
    this.tailLoads.thrust = this.tailLoads.torque = this.tailLoads.loading = this.tailLoads.stalled = 0;
    this.collective = this.tailPitch = 0;
    this.rho = SEA_LEVEL;
    setVec(this.integral, 0, 0, 0);
    this.asked[0] = this.asked[1] = 0;
    this.governorIntegral = this.climbIntegral = this.pitchCut = this.grip = 0;
    this.drift[0] = this.drift[1] = 0;
    const d = this.spec.drive;
    if (d.kind === 'electric') {
      this.volts = d.battery.cells * FULL_CELL;
      Object.assign(this.power!, { rpm: 0, amps: 0, thrust: 0, charge: 1, volts: this.volts });
    }
    Object.assign(this.rotor, rotorState(), { rpm: this.spec.governed, engine: this.spec.governed });
    const parts = movingParts();
    parts.rotor = parts.tailRotor = parts.discPitch = parts.discRoll = parts.collective = 0;
    return { ...parkedState(at, heading, this.restHeight()), power: this.power, rotor: this.rotor, parts };
  }

  reset(at: Vec3, heading = 0, spawn?: SpawnOptions) {
    const base = this.parked(at, heading);
    if (spawn?.agl && spawn.agl > 0) {
      this.state = {
        ...airborneState(at, heading, spawn.agl, spawn.speed ?? 0),
        power: base.power, rotor: base.rotor, parts: base.parts,
      };
      return;
    }
    this.state = base;
  }

  /**
   * A cold start, on the ground after a reset: the rotor stands still, then spools up to its
   * governed rpm over SPOOL_UP seconds once the throttle hold is off (or unbound). Too slow to
   * lift before: the thrust grows with the rpm squared.
   */
  startCold() {
    if (!this.state.onGround) return;
    this.omega = this.engine = 0;
    this.spool = 0;
    this.governorIntegral = 0;
    this.rotor.rpm = this.rotor.engine = 0;
    if (this.power) this.power.rpm = 0;
  }

  /** Where the collective lever (0..1) holds a hover at sea level, in the current assist level. */
  get hoverLever() {
    if (this.tuning.hold) return 0.5; // a climb rate: centred holds the height
    const [low, high] = this.range;
    return (this.hover.collective - low) / (high - low);
  }

  /** The drawn disc leans with the cyclic as in a hover; its own tilt, which makes the moments, stays. */
  pose({ roll, pitch }: Controls, dt: number) {
    const parts = this.state.parts!, { cyclic } = this.spec.rotor, k = Math.exp(-POSE_RATE * dt);
    const forward = -pitch * cyclic, right = roll * cyclic;
    parts.discPitch = forward + ((parts.discPitch ?? 0) - forward) * k;
    parts.discRoll = right + ((parts.discRoll ?? 0) - right) * k;
    this.posed[0] = parts.discPitch - this.discPitch;
    this.posed[1] = parts.discRoll - this.discRoll;
  }

  step(c: Controls, dt: number, world: World, time = 0) {
    const s = this.state, spec = this.spec, { rotor, tail } = spec;
    if (s.crashed) {
      if (s.inWater) stepWaterCrash(s, this.body, this.contacts, this.spring, world, this.touch, dt);
      return;
    }
    this.time += dt;
    const q = s.orientation;
    const air = world.air(s.position, time), rho = air.density;
    setVec(f, s.velocity[0] - air.wind[0], s.velocity[1] - air.wind[1], s.velocity[2] - air.wind[2]);
    unrotateInto(vb, q, f);
    this.airspeed[0] = vb[0]; this.airspeed[1] = vb[1]; this.airspeed[2] = vb[2];
    rotateInto(up, q, setVec(up, 0, 1, 0));

    this.rho = rho;
    const shaped = this.shaped, throws = flownRates(this.stickRates, c.aux?.rates);
    shaped.roll = shapeStick(c.roll, throws.roll);
    shaped.pitch = shapeStick(c.pitch, throws.pitch);
    shaped.yaw = shapeStick(c.yaw, throws.yaw);
    shaped.throttle = c.throttle;
    shaped.aux = c.aux;
    const control = this.control(shaped, dt);

    // Main rotor: the air at the hub, through the tip-path plane.
    crossInto(local, s.rates, rotor.hub);
    addScaled(local, vb, 1);
    setVec(n, this.discRoll, 1, this.discPitch);
    const norm = magnitude(n[0], n[1], n[2]);
    n[0] /= norm; n[1] /= norm; n[2] /= norm;
    const climb = dot(local, n);
    const edgewise = Math.sqrt(Math.max(0, dot(local, local) - climb * climb));
    rotateInto(hub, q, rotor.hub);
    addScaled(hub, s.position, 1);
    const ground = groundEffect(hub[1] - world.heightAt(hub[0], hub[2], hub[1]), rotor.radius);
    const { loads } = this;
    turning[OMEGA] = this.omega; turning[PITCH] = this.collective; turning[CLIMB_AIR] = climb; turning[EDGEWISE] = edgewise; turning[INDUCED] = this.induced; turning[DENSITY] = rho;
    loadsOf(rotor, loads);
    // The downwash follows the thrust with a lag: the air's own inertia (ESTIMATE: about the
    // time the wake takes to move a radius).
    const area = discArea(rotor);
    turning[GROUND_LEFT] = up[1] > 0.5 ? ground : 1;
    downwashOf(loads, area);
    const target = downwash[0];
    const hoverInflow = Math.sqrt(Math.abs(loads.thrust) / (2 * rho * area));
    const tau = rotor.radius / (Math.abs(this.induced) + Math.abs(climb) + edgewise + 1);
    this.induced += (target - this.induced) * Math.min(1, dt / tau);

    // Vortex ring: descending into its own wake, slowly, with power on. Its roughness shakes the
    // thrust and the disc (ESTIMATE: up to 15 % and a small rocking moment).
    const descent = -climb / Math.max(hoverInflow, 0.1), drift = edgewise / Math.max(hoverInflow, 0.1);
    const ring = descent > 0.3 && descent < 1.6 && drift < 0.7 && loads.thrust > 0.3 * spec.mass * G
      ? Math.min(1, (descent - 0.3) / 0.4) * Math.min(1, (1.6 - descent) / 0.3) * (1 - drift / 0.7) : 0;
    const shake = ring * (0.5 + 0.5 * Math.sin(this.time * 9.3) * Math.sin(this.time * 2.1));
    // The downwash pushes down on the fuselage in a hover; forward speed blows it aside.
    const download = DOWNLOAD / (1 + drift * drift);
    const thrust = loads.thrust * (1 - 0.15 * shake) * (1 - download);

    // Thrust along the disc's normal, at the hub; a stiff hub adds its own moment.
    setVec(force, n[0] * thrust, n[1] * thrust, n[2] * thrust);
    setVec(moment, 0, 0, 0);
    addScaled(moment, crossInto(arm, rotor.hub, force), 1);
    // Only a turning rotor leans on its mast: standing still, its blades go where the mast goes, and the cyclic moves nothing. Else
    // a helicopter falling with its rotor stopped spun itself up. Full from FREE of its speed, below any it flies at.
    const leans = Math.min(1, this.omega / (FREE * this.omega100)) ** 2 * rotor.stiffness;
    moment[0] += leans * this.discPitch;
    moment[2] -= leans * this.discRoll;
    moment[0] += shake * 0.02 * thrust * rotor.radius * Math.sin(this.time * 7.7);
    moment[2] += shake * 0.02 * thrust * rotor.radius * Math.cos(this.time * 6.1);

    // Tail rotor: its thrust along x (to the right if the main rotor turns counterclockwise).
    const side = -this.spin;
    crossInto(local, s.rates, tail.at);
    addScaled(local, vb, 1);
    const tailClimb = side * local[0];
    const tailEdge = magnitude(local[1], local[2]);
    const tailOmega = this.omega * tail.gear;
    const tl = this.tailLoads;
    turning[OMEGA] = tailOmega; turning[PITCH] = this.tailPitch; turning[CLIMB_AIR] = tailClimb; turning[EDGEWISE] = tailEdge; turning[INDUCED] = this.tailInduced;
    loadsOf(tail, tl);
    turning[GROUND_LEFT] = 1;
    downwashOf(tl, discArea(tail));
    const tailTarget = downwash[0];
    this.tailInduced += (tailTarget - this.tailInduced) * Math.min(1, dt * (Math.abs(this.tailInduced) + 1) / tail.radius);
    setVec(f, side * tl.thrust, 0, 0);
    addScaled(force, f, 1);
    addScaled(moment, crossInto(arm, tail.at, f), 1);

    // Rotor and engine speeds: the drive through its one-way clutch against the rotors' drag.
    const load = loads.torque + tl.torque * tail.gear + FRICTION * rotor.inertia * this.omega;
    const drive = this.drive(control.throttle, dt, rho);
    const free = this.driveFree, inertia = rotor.inertia, ei = this.driveInertia;
    const alone = -load / inertia, engineAlone = free / ei;
    let applied = 0;
    if (this.engine >= this.omega - 1e-6 && engineAlone >= alone) {
      // Engaged: one shaft.
      const accel = (drive - load) / (inertia + ei);
      this.omega = Math.max(0, this.omega + accel * dt);
      this.engine = this.omega;
      applied = drive - ei * accel;
    } else {
      this.omega = Math.max(0, this.omega + alone * dt);
      this.engine = Math.max(0, this.engine + engineAlone * dt);
    }
    // The gearbox turns the mast and so twists the fuselage the other way; the tail rotor's
    // shaft takes its share back.
    moment[1] -= this.spin * (applied - tl.torque * tail.gear);

    // Disc tilt: follows the cyclic and the blowback of forward flight, lags the mast.
    const tip = Math.max(1, this.omega * rotor.radius);
    const mu = edgewise / tip, lambda = (climb + this.induced) / tip;
    const blowback = Math.min(Math.PI / 2, Math.max(0, 2 * mu * (4 / 3 * this.collective - lambda) / Math.max(0.2, 1 - mu * mu / 2)));
    const plane = magnitude(vb[0], vb[2]) || 1;
    const wantPitch = -control.pitch * rotor.cyclic - blowback * vb[2] / plane;
    const wantRoll = control.roll * rotor.cyclic - blowback * vb[0] / plane;
    const lag = 16 / (rotor.lock * Math.max(this.omega, 0.2 * this.omega100));
    const k = Math.min(1, dt / lag);
    this.discPitch += (wantPitch - this.discPitch) * k - s.rates[0] * dt;
    this.discRoll += (wantRoll - this.discRoll) * k + s.rates[2] * dt;
    const stop = rotor.flapStop;
    if (stop !== undefined && magnitude(this.discPitch, this.discRoll) > stop && !s.onGround) s.crashed = true;

    // Fuselage drag, and the tail's surfaces (lift through their angle, flat plates past the stall).
    const half = 0.5 * rho;
    for (let i = 0; i < 3; i++) force[i] -= half * spec.drag[i] * vb[i] * Math.abs(vb[i]);
    this.surface(spec.stabiliser, 1, half);
    this.surface(spec.fin, 0, half);
    addScaled(moment, s.rates, -0.02 * spec.mass * rotor.radius ** 2 * Math.min(1, this.omega / this.omega100)); // ESTIMATE

    rotateInto(worldForce, q, force);
    const loadFactor = dot(worldForce, up) / (spec.mass * G);
    worldForce[1] -= spec.mass * G;
    const touch = contactForces(s, this.contacts, this.spring, 0, world, this.touch);
    limitHit(s, this.body, this.contacts, touch, worldForce, moment, dt);
    addScaled(worldForce, touch.force, 1);
    addScaled(moment, touch.moment, 1);
    integrate(s, this.body, worldForce, moment, dt);
    s.onGround = touch.onGround;
    if (touch.crashed) { s.crashed = true; s.inWater = touch.inWater; }

    // What the pilot sees and hears.
    const r = this.rotor, rpm = this.omega / this.omega100;
    r.rpm = rpm;
    r.engine = this.engine / this.omega100;
    r.governor = control.governing;
    const down = this.collective <= this.range[0] + 0.5 * DEG;
    r.lowRpm = rpm < spec.warn.low && !(s.onGround && down);
    r.highRpm = rpm > spec.warn.high;
    r.vortexRing = ring > 0.3 && !s.onGround;
    r.lowG = !s.onGround && loadFactor < 0.5;
    if (spec.drive.kind === 'piston') r.manifold = manifoldPressure(rho, control.throttle, this.engine > 0);
    const parts = s.parts!;
    parts.rotor = ((parts.rotor ?? 0) + this.spin * this.omega * dt) % (2 * Math.PI);
    parts.tailRotor = ((parts.tailRotor ?? 0) + tailOmega * dt) % (2 * Math.PI);
    parts.discPitch = this.discPitch + this.posed[0];
    parts.discRoll = this.discRoll + this.posed[1];
    if (this.posed[0] || this.posed[1]) this.easeFromPose(dt);
    parts.collective = (this.collective - this.range[0]) / (this.range[1] - this.range[0] || 1);
    if (this.power) {
      this.power.thrust = thrust;
      this.power.charge = this.charge;
    }
  }

  /** The first moments of flight after pose: the drawn disc eases to its own tilt. */
  private easeFromPose(dt: number) {
    const off = this.posed, k = Math.exp(-UNPOSE_RATE * dt);
    for (let i = 0; i < off.length; i++) off[i] = Math.abs(off[i]) < 1e-4 ? 0 : off[i] * k;
  }

  /** A tail surface: normal force against the air across it, at its place. axis: its normal. */
  private surface(s: { at: Vec3; area: number }, axis: 0 | 1, half: number) {
    crossInto(local, this.state.rates, s.at);
    addScaled(local, this.airspeed, 1);
    const across = local[axis];
    const along = magnitude(local[0], local[1], local[2]) ** 2 - across * across;
    const normal = -half * s.area * across * (SURFACE_SLOPE * Math.sqrt(Math.max(0, along)) + 1.2 * Math.abs(across));
    setVec(f, 0, 0, 0);
    f[axis] = normal;
    addScaled(force, f, 1);
    addScaled(moment, crossInto(arm, s.at, f), 1);
  }

  private driveFree = 0;
  private get driveInertia() {
    const d = this.spec.drive;
    return d.inertia * d.ratio * d.ratio;
  }

  /** The drive's torque on the rotor shaft (N·m, in rotor terms) at the engine's speed, and its
   *  net torque on its own (`driveFree`, the same terms, for the clutch). */
  private drive(throttle: number, dt: number, rho: number) {
    const d = this.spec.drive, omega = this.engine;
    if (d.kind === 'piston') {
      const rated = this.omega100 * this.spec.governed;
      // About the same torque at any rpm, the throttle setting how much: open, the rated
      // power at the governed rpm, less with altitude, never past the limit.
      const reference = PISTON_FRICTION * d.limit / rated;
      const torque = Math.min(d.power * altitudeLapse(rho) * throttle, d.limit) / rated
        + reference * (throttle - omega / rated);
      this.driveFree = torque * (1 - d.losses);
      return this.driveFree;
    }
    // Electric: the ESC sets the motor's voltage; the pack sags with the current it gives.
    const kv = d.kv * RPM, motor = omega * d.ratio;
    const cells = d.battery.cells, packR = cells * (d.battery.resistance ?? 0.005);
    const open = cells * (EMPTY_CELL + (FULL_CELL - EMPTY_CELL) * this.charge);
    // Empty, the pack gives nothing more: what is left is to autorotate.
    const amps = d.battery.capacity && this.charge === 0 ? 0 : Math.max(0, (throttle * this.volts - motor / kv) / d.resistance);
    const drawn = amps * throttle;
    this.volts = Math.max(0, open - drawn * packR);
    if (d.battery.capacity) this.charge = Math.max(0, this.charge - drawn * dt / (d.battery.capacity * 3.6));
    const p = this.power!;
    p.rpm = motor / RPM; p.volts = this.volts; p.amps = drawn;
    this.driveFree = amps / kv * d.ratio * (1 - d.losses);
    return this.driveFree;
  }

  /** The most torque the drive gives the rotor at its speed now, throttle open (rotor terms). */
  private maxDrive() {
    const d = this.spec.drive;
    if (d.kind !== 'piston') return Infinity;
    const rated = this.omega100 * this.spec.governed, reference = PISTON_FRICTION * d.limit / rated;
    return (Math.min(d.power * altitudeLapse(this.rho), d.limit) / rated + reference * (1 - this.engine / rated)) * (1 - d.losses);
  }

  /** Assists and the pilot's controls to blade pitches and throttle. */
  private control(c: Controls, dt: number) {
    const s = this.state, spec = this.spec, mode = this.tuning;
    const q = s.orientation;
    rotateInto(right, q, setVec(right, 1, 0, 0));
    rotateInto(forward, q, setVec(forward, 0, 0, 1));
    const rollAngle = Math.atan2(-right[1], up[1]);
    const pitchAngle = Math.asin(Math.max(-1, Math.min(1, forward[1])));
    const lever = c.aux?.collective ?? c.throttle;
    const range = this.range, low = range[0], high = range[1];
    const grounded = s.onGround && lever < 0.15;

    // Collective.
    let collective = low + (high - low) * lever;
    if (mode.hold) {
      const stick = (lever - 0.5) * 2;
      const climb = Math.abs(stick) < 0.1 ? 0 : stick * CLIMB;
      if (s.onGround && climb <= 0) {
        collective = low;
        this.climbIntegral = 0;
      } else {
        const gain = spec.mass * 2 / this.hover.thrustSlope; // ESTIMATE: 2 m/s² per m/s off
        const error = climb - s.velocity[1];
        this.climbIntegral = clamp(this.climbIntegral + error * dt, 5);
        collective = this.hover.collective + (gain * (error + 0.5 * this.climbIntegral)) / Math.max(0.5, up[1]);
      }
    }
    // Rotor protection, a power limiter: the collective's top comes down while the rotors ask
    // for more torque than the engine has, or the rotor droops past 3 %, and goes back up when
    // they stop (ESTIMATE: the gains).
    // The gearbox's own friction counts: left out, the rotor sank slowly below its horn's speed.
    const load = this.loads.torque + this.tailLoads.torque * spec.tail.gear + FRICTION * spec.rotor.inertia * this.omega;
    const max = this.maxDrive();
    const excess = max > 1e-6 ? load / max - 1 : (load > 0 ? 1 : 0);
    const droop = Math.max(0, spec.governed - this.omega / this.omega100 - 0.03);
    const cut = Math.max(-5, Math.min(30, 150 * excess + 60 * droop)) * DEG;
    if (mode.protect) this.pitchCut = Math.max(0, Math.min(high - low, this.pitchCut + cut * dt));
    else this.pitchCut = 0;
    this.collective = Math.max(low, Math.min(high - this.pitchCut, collective));

    // Cyclic: a share of the most disc tilt, from the sticks or the assists.
    let roll = c.roll, pitch = c.pitch;
    const rollRate = -s.rates[2], pitchRate = -s.rates[0];
    if (mode.cyclic !== 'direct') {
      let wantRoll = c.roll * mode.rate, wantPitch = c.pitch * mode.rate;
      if (mode.cyclic === 'attitude') {
        let tiltRoll = c.roll * mode.angle, tiltPitch = c.pitch * mode.angle;
        if (mode.hold) {
          const h = magnitude(forward[0], forward[2]) || 1;
          const vf = (s.velocity[0] * forward[0] + s.velocity[2] * forward[2]) / h;
          const vr = (s.velocity[0] * forward[2] - s.velocity[2] * forward[0]) / h;
          const d = this.drift;
          if (s.onGround) d[0] = d[1] = 0;
          d[0] = clamp(d[0] + vf * dt * (1 - Math.abs(c.pitch)), 10);
          d[1] = clamp(d[1] + vr * dt * (1 - Math.abs(c.roll)), 10);
          tiltPitch = clamp(tiltPitch + BRAKE * (vf + 0.5 * d[0]) * (1 - Math.abs(c.pitch)), mode.angle);
          tiltRoll = clamp(tiltRoll - BRAKE * (vr + 0.5 * d[1]) * (1 - Math.abs(c.roll)), mode.angle);
        }
        // Level is leaning a little against the tail rotor's push, as every helicopter hovers
        // (with a counterclockwise rotor, left skid low): no drift with the sticks centred.
        const push = -this.spin * this.tailLoads.thrust / (spec.mass * G);
        wantRoll = LEVEL_GAIN * (tiltRoll - push - rollAngle);
        wantPitch = LEVEL_GAIN * (tiltPitch - pitchAngle);
      }
      const bandwidth = spec.flybarless ? 12 : 3; // ESTIMATE: rad/s, how briskly it answers
      // A flybarless rate mode eases the asked rate in at the loop's own pace: a snapped stick
      // asked for the full rate at once, and the 450 overshot 250°/s by a quarter before
      // settling. The full-size answers slowly enough already.
      if (mode.cyclic === 'rate' && spec.flybarless) {
        const k = 1 - Math.exp(-bandwidth * dt);
        this.asked[0] += (wantRoll - this.asked[0]) * k;
        this.asked[1] += (wantPitch - this.asked[1]) * k;
        wantRoll = this.asked[0]; wantPitch = this.asked[1];
      } else { this.asked[0] = rollRate; this.asked[1] = pitchRate; }
      // Feed-forward: a disc lagging the mast by the rate times its flapping lag needs that much
      // more tilt to keep turning.
      const lag = 16 / (spec.rotor.lock * Math.max(this.omega, 0.2 * this.omega100));
      for (let i = 0; i < 2; i++) {
        const want = i === 0 ? wantRoll : wantPitch;
        const error = want - (i === 0 ? rollRate : pitchRate);
        if (!grounded) this.integral[i] = clamp(this.integral[i] + error * dt, 1);
        else this.integral[i] = 0;
        const tilt = want * lag + bandwidth / this.authority[i] * (error + bandwidth / 4 * this.integral[i]);
        const command = clamp(tilt / spec.rotor.cyclic, 1);
        if (i === 0) roll = command;
        else pitch = command;
      }
    }

    // Pedals: tail rotor pitch.
    const least = spec.tail.pitch[0], most = spec.tail.pitch[1];
    let tailPitch = (least + most) / 2 + this.spin * c.yaw * (most - least) / 2;
    if (mode.pedals === 'rate') {
      const want = c.yaw * (spec.flybarless ? YAW_RATE.rc : YAW_RATE.full);
      const error = want - s.rates[1];
      const bandwidth = spec.flybarless ? 20 : 4; // ESTIMATE
      if (!grounded) this.integral[2] = clamp(this.integral[2] + error * dt, 2);
      else this.integral[2] = 0;
      // With a counterclockwise main rotor, less tail pitch yaws right.
      // Feed-forward: the tail pitch that answers the main rotor's torque (a gyro's collective
      // precompensation); the rate loop does the rest.
      const answer = this.hover.tail * Math.max(-0.5, Math.min(3, this.loads.torque / this.hover.torque));
      tailPitch = answer + this.spin * bandwidth / this.authority[2] * (error + bandwidth / 2 * this.integral[2]);
    }
    this.tailPitch = Math.max(least, Math.min(most, tailPitch));

    // Throttle: hold (idle, or the motor off), the governor, or the correlator alone.
    const d = spec.drive;
    const hold = (c.aux?.throttleHold ?? 0) >= 0.5;
    const governorOn = c.aux?.governor !== undefined ? c.aux.governor >= 0.5 : mode.governor;
    const rpm = this.omega / this.omega100;
    // Spooling up: the governor brings the rpm up to a target that rises to the governed one.
    if (this.spool < 1 && !hold) this.spool = Math.min(1, this.spool + dt / SPOOL_UP[spec.flybarless ? 'rc' : 'full']);
    const spooling = this.spool < 1, target = spec.governed * this.spool;
    let throttle: number, governing = false;
    if (d.kind === 'piston') {
      const share = (this.collective - low) / (high - low || 1);
      const correlator = d.correlator[0] + (d.correlator[1] - d.correlator[0]) * share;
      throttle = correlator;
      if (hold) throttle = d.idle;
      else if (spooling || (governorOn && rpm > GOVERNOR_ON)) {
        governing = true;
        const error = target - rpm;
        this.governorIntegral = clamp(this.governorIntegral + error * dt, 0.5);
        throttle = correlator + 8 * error + 4 * this.governorIntegral; // ESTIMATE
      } else {
        // Governor off: the pilot's twist grip rolls the throttle on or off the correlator's.
        this.governorIntegral = 0;
        const roll = c.aux?.twistGrip ?? 0;
        if (Math.abs(roll) > GRIP_DEAD) this.grip = clamp(this.grip + roll * GRIP_RATE * dt, 1);
        throttle += this.grip * GRIP_RANGE;
      }
      throttle = Math.max(d.idle, Math.min(1, throttle));
    } else {
      // The ESC's governor: a voltage share that holds the headspeed (feed-forward from the
      // motor's kV, the rest by PI). Off, it holds that share at a full pack.
      const kv = d.kv * RPM;
      const forward = target * this.omega100 * d.ratio / kv;
      if (hold) {
        throttle = 0;
        this.governorIntegral = 0;
      } else if (governorOn || spooling) {
        governing = true;
        const error = target - rpm;
        this.governorIntegral = clamp(this.governorIntegral + error * dt, 0.3);
        throttle = forward / Math.max(1, this.volts) * 1.02 + 3 * error + 6 * this.governorIntegral; // ESTIMATE
      } else throttle = forward / (d.battery.cells * FULL_CELL) * 1.05;
      throttle = Math.max(0, Math.min(1, throttle));
    }
    const out = this.commands;
    out.roll = roll; out.pitch = pitch; out.throttle = throttle; out.governing = governing;
    return out;
  }

  /** The collective's range in the current assist level. */
  private get range(): [number, number] {
    const r = this.spec.rotor;
    return this.tuning.wide && r.collective3d ? r.collective3d : r.collective;
  }
}

const rotorState = (): RotorState =>
  ({ rpm: 0, engine: 0, governor: false, lowRpm: false, highRpm: false, vortexRing: false, lowG: false });

/** Skids grip fully from this sliding speed, m/s: see Contact.slip. */
const SKID_SLIP = 0.25;
/** Bearings and gearbox drag on the rotor, per rad/s, a share of its inertia (ESTIMATE). */
const FRICTION = 0.01;
/** Piston engine friction and pumping at the rated rpm, a share of its torque (ESTIMATE, as
 *  the airplanes' engines). */
const PISTON_FRICTION = 0.1;
/** The tail surfaces' lift slope per rad: short, low aspect ratio (ESTIMATE). */
const SURFACE_SLOPE = 3.5;
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
