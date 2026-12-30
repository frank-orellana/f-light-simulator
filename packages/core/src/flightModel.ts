import type { AssistLevel } from './assist.ts';
import type { Controls } from './input.ts';
import { fromAxisAngle, type Quat, type Vec3 } from './math.ts';
import type { PowerState } from './propulsion.ts';
import type { World } from './world.ts';

// World and body axes follow Babylon.js: x right, y up, z forward. Units are SI.
export interface AircraftState {
  position: Vec3;
  velocity: Vec3;
  orientation: Quat;
  rates: Vec3; // body angular rates, rad/s
  onGround: boolean;
  crashed: boolean;
  /** With crashed: it was in water, which can be hard to tell from the ground. */
  inWater?: boolean;
  /** Motor, battery and propeller, for models that have them. */
  power?: PowerState;
  /**
   * How close the wing is to the stall: its highest angle of attack over its airfoil's
   * stall angle, 1 or more stalled; 0 with no airflow. For models that know it.
   */
  stall?: number;
  /** A quad lying upside down or on its side: flipping back over (turtle mode), or waiting for the turtle switch. */
  turtle?: 'flipping' | 'waiting';
  /** An airplane's elevator trim, -1..1 of its travel (nose up positive), for the OSD. */
  trim?: number;
  /** Moving parts, for drawing them. For models that have them. */
  parts?: MovingParts;
  /** A helicopter's rotor, engine and warnings. */
  rotor?: RotorState;
}

/** A helicopter's rotor and what its pilot is warned of. Speeds are shares of their 100 %. */
export interface RotorState {
  rpm: number;
  /** The engine's or motor's speed. */
  engine: number;
  /** The governor is holding the rotor's speed. */
  governor: boolean;
  /** Below the power-on limit (horn and light), above the high-rpm alert. */
  lowRpm: boolean;
  highRpm: boolean;
  /** Settling into its own downwash: descending slowly, at little forward speed. */
  vortexRing: boolean;
  /** Little or no load on the rotor: a teetering rotor loses its control there. */
  lowG: boolean;
  /** A piston engine's manifold pressure, inHg (an estimate); missing for electric drives. */
  manifold?: number;
}

/**
 * Angles in rad from neutral. Surfaces: trailing edge down is positive (the rudder's: to
 * the left, so lift to the right). prop: how far it has turned about the forward axis,
 * anticlockwise seen from behind positive, within ±2π.
 */
export interface MovingParts {
  aileronLeft: number;
  aileronRight: number;
  elevator: number;
  rudder: number;
  flap: number;
  prop: number;
  /** An airplane's spoiler panels on top of the wing, raised this far, rad (0: down). */
  spoiler?: number;
  /** A helicopter: how far each rotor has turned (rad, within ±2π), and the main rotor disc's
   *  tilt from the mast, rad: forward and to the right positive. */
  rotor?: number;
  tailRotor?: number;
  discPitch?: number;
  discRoll?: number;
  /** A helicopter's collective lever, 0 down to 1 up: where its blade pitch is in its range. */
  collective?: number;
  /** An airplane's throttle as set, 0 closed to 1 open; and its flaps lever, 0 up to 1 full. */
  throttle?: number;
  flapLever?: number;
  /** An airplane's engine stopped by the pilot (engine stop): the mixture pulled to cut-off. */
  cutoff?: boolean;
}
export const movingParts = (): MovingParts =>
  ({ aileronLeft: 0, aileronRight: 0, elevator: 0, rudder: 0, flap: 0, prop: 0 });

/** Optional airborne spawn parameters for FlightModel.reset. */
export interface SpawnOptions {
  /** Height above ground at `at` (m). Absent or <= 0: parked on the ground. */
  agl?: number;
  /** `at` is on water: one that floats starts afloat. */
  afloat?: boolean;
  /** Initial forward airspeed along `heading` (m/s) when airborne. */
  speed?: number;
}

/**
 * Whether everything that moves an aircraft is a number: where it is, how it moves and turns, and its motor and rotor.
 * One that is not spreads to the rest within a step or two. A sum, as this runs every step: no array, no loop.
 */
export function finiteState({ position: p, velocity: v, orientation: q, rates: r, power, rotor }: AircraftState) {
  let sum = p[0] + p[1] + p[2] + v[0] + v[1] + v[2] + q[0] + q[1] + q[2] + q[3] + r[0] + r[1] + r[2];
  if (power) sum += power.rpm + power.volts + power.amps + power.charge + power.thrust;
  if (rotor) sum += rotor.rpm + rotor.engine;
  return Number.isFinite(sum);
}

/** How quickly the parts follow the sticks while held still (FlightModel.pose), and come back to what flies the aircraft, 1/s. */
export const POSE_RATE = 18, UNPOSE_RATE = 9;

/**
 * The rest of the game only knows this interface, so other models (JSBSim, helicopters,
 * drones) can sit beside the component airplane. See docs/FLIGHT_MODEL.md.
 */
export interface FlightModel {
  readonly state: AircraftState;
  /** How much it helps the pilot (assist.ts), for the models that can; the session sets it. */
  assist?: AssistLevel;
  /**
   * On the ground at `at` (ground level), nose towards `heading` (rad, 0 = +z).
   * When `spawn.agl > 0`, starts airborne at that height above `at` moving forward at `spawn.speed`.
   */
  reset(at: Vec3, heading?: number, spawn?: SpawnOptions): void;
  /** Where the throttle or collective lever (0..1) about hovers, in the current assist level: aircraft that can. */
  readonly hoverLever?: number;
  /** The height of its position above its lowest point at rest (m): its wheels, skids or frame's legs, or its floats afloat. */
  restHeight(afloat: boolean): number;
  /** time: the simulation's clock (s), for the air's gusts; 0 when the caller has none. */
  step(controls: Controls, dt: number, world: World, time?: number): void;
  /**
   * In place of step while the aircraft is held still (a lesson showing what moves what): only its
   * drawn parts move, all the way with the sticks, whatever the assists and rates: an airplane's
   * surfaces, a helicopter's rotor disc. Flying again, step eases them back: no jump.
   */
  pose?(controls: Controls, dt: number): void;
}

/**
 * The stall warning, like a stall horn: on from 85% of the stall angle, a little before the
 * wing lets go, and off again below 80% (no flutter at the edge); only in the air.
 */
export function stallWarning(s: AircraftState, on: boolean) {
  if (s.onGround || s.crashed || s.stall === undefined) return false;
  return s.stall >= (on ? 0.8 : 0.85);
}

/** Standing still on its wheels at `at` (ground level), centre of gravity `height` above it. */
export const parkedState = (at: Vec3, heading: number, height: number): AircraftState => ({
  position: [at[0], at[1] + height, at[2]],
  velocity: [0, 0, 0],
  orientation: fromAxisAngle([0, 1, 0], heading),
  rates: [0, 0, 0],
  onGround: true,
  crashed: false,
});

/** Level in flight `agl` metres above `at`, facing `heading` at forward `speed` (m/s). */
export const airborneState = (at: Vec3, heading: number, agl: number, speed = 0): AircraftState => ({
  position: [at[0], at[1] + agl, at[2]],
  velocity: [Math.sin(heading) * speed, 0, Math.cos(heading) * speed],
  orientation: fromAxisAngle([0, 1, 0], heading),
  rates: [0, 0, 0],
  onGround: false,
  crashed: false,
});
