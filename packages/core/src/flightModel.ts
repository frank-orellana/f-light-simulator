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
}

/**
 * The rest of the game only knows this interface, so other models (JSBSim, helicopters,
 * drones) can sit beside the component airplane. See docs/FLIGHT_MODEL.md.
 */
export interface FlightModel {
  readonly state: AircraftState;
  /** On the ground at `at` (ground level), nose towards `heading` (rad, 0 = +z). */
  reset(at: Vec3, heading?: number): void;
  step(controls: Controls, dt: number, world: World): void;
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
