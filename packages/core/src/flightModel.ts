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
  /** Motor, battery and propeller, for models that have them. */
  power?: PowerState;
  /**
   * How close the wing is to the stall: its highest angle of attack over its airfoil's
   * stall angle, 1 or more stalled; 0 with no airflow. For models that know it.
   */
  stall?: number;
  /** Moving parts, for drawing them. For models that have them. */
  parts?: MovingParts;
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
}
export const movingParts = (): MovingParts =>
  ({ aileronLeft: 0, aileronRight: 0, elevator: 0, rudder: 0, flap: 0, prop: 0 });

/**
 * The rest of the game only knows this interface, so other models (JSBSim, helicopters,
 * drones) can sit beside the component airplane. See docs/FLIGHT_MODEL.md.
 */
export interface FlightModel {
  readonly state: AircraftState;
  /** How much it helps the pilot (assist.ts), for the models that can; the session sets it. */
  assist?: AssistLevel;
  /** On the ground at `at` (ground level), nose towards `heading` (rad, 0 = +z). */
  reset(at: Vec3, heading?: number): void;
  step(controls: Controls, dt: number, world: World): void;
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
