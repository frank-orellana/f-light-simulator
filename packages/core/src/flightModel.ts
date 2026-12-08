import type { Controls } from './input.ts';
import {
  add, cross, fromAxisAngle, length, multiply, normalize, normalizeQuat, rotate, scale,
  type Quat, type Vec3,
} from './math.ts';
import { TEST_FIELD } from './map.ts';

// World and body axes follow Babylon.js: x right, y up, z forward. Units are SI.
export interface AircraftState {
  position: Vec3;
  velocity: Vec3;
  orientation: Quat;
  rates: Vec3; // body angular rates, rad/s
  onGround: boolean;
  crashed: boolean;
}

/** The renderer only knows this interface, so a JSBSim adapter can replace the placeholder. */
export interface FlightModel {
  readonly state: AircraftState;
  reset(): void;
  step(controls: Controls, dt: number): void;
}

const RHO = 1.225, G = 9.81, TRIM_ALPHA = 0.025;

/** Tuning for SimpleTrainer. SI units; rates are full-stick body rates in rad/s. */
export interface TrainerParams {
  mass: number;
  wingArea: number;
  maxThrust: number;
  topSpeed: number; // thrust fades to zero here
  gearHeight: number;
  stall: number; // angle of attack, rad
  rollRate: number;
  pitchRate: number;
  yawRate: number;
}

export const DEFAULT_TRAINER: TrainerParams = {
  mass: 1.5, wingArea: 0.3, maxThrust: 12, topSpeed: 35, gearHeight: 0.18,
  stall: 0.26, rollRate: 3.5, pitchRate: 2.5, yawRate: 1.2,
};

const initialState = (gearHeight: number): AircraftState => ({
  position: [TEST_FIELD.start[0], gearHeight, TEST_FIELD.start[2]], // on the field's start
  velocity: [0, 0, 0],
  orientation: [0, 0, 0, 1],
  rates: [0, 0, 0],
  onGround: true,
  crashed: false,
});

/** PLACEHOLDER arcade-level trainer. Good enough to prove the pipeline, not realistic. */
export class SimpleTrainer implements FlightModel {
  state: AircraftState;
  private readonly p: TrainerParams;

  constructor(params: TrainerParams = DEFAULT_TRAINER) {
    this.p = params;
    this.state = initialState(params.gearHeight);
  }

  reset() { this.state = initialState(this.p.gearHeight); }

  step(c: Controls, dt: number) {
    const s = this.state;
    const p = this.p;
    if (s.crashed) return;

    const q = s.orientation;
    const inverse: Quat = [-q[0], -q[1], -q[2], q[3]];
    const body = rotate(inverse, s.velocity);
    const speed = length(s.velocity);
    const alpha = speed > 1 ? Math.atan2(-body[1], body[2]) : 0;
    const beta = speed > 1 ? Math.atan2(body[0], body[2]) : 0;

    // Control authority grows with airspeed; stability pulls the nose into the airflow.
    const authority = Math.min(speed / 12, 1.2);
    const target: Vec3 = [
      (-p.pitchRate * c.pitch + 8 * (alpha - TRIM_ALPHA)) * authority,
      (p.yawRate * c.yaw + 4 * beta) * authority,
      -p.rollRate * c.roll * authority,
    ];
    const lag = Math.min(1, dt * 10);
    s.rates = add(s.rates, scale(add(target, scale(s.rates, -1)), lag));

    const spin = length(s.rates);
    if (spin > 1e-6) {
      s.orientation = normalizeQuat(
        multiply(s.orientation, fromAxisAngle(normalize(s.rates), spin * dt)),
      );
    }

    // Forces
    let cl = 0.3 + 4.5 * alpha;
    if (Math.abs(alpha) > p.stall) cl *= Math.max(0, 1 - (Math.abs(alpha) - p.stall) * 6);
    const cd = 0.04 + 0.07 * cl * cl + 0.8 * Math.sin(alpha) ** 2;
    const qS = 0.5 * RHO * speed * speed * p.wingArea;

    const forward = rotate(s.orientation, [0, 0, 1]);
    const right = rotate(s.orientation, [1, 0, 0]);
    const airflow = normalize(s.velocity);
    const thrust = p.maxThrust * c.throttle * Math.max(0, 1 - speed / p.topSpeed);

    let force: Vec3 = [0, -p.mass * G, 0];
    force = add(force, scale(forward, thrust));
    force = add(force, scale(normalize(cross(airflow, right)), qS * cl));
    force = add(force, scale(airflow, -qS * cd));
    force = add(force, scale(right, -qS * 0.8 * beta));

    s.velocity = add(s.velocity, scale(force, dt / p.mass));
    s.position = add(s.position, scale(s.velocity, dt));
    this.handleGround(c, dt);
  }

  private handleGround(c: Controls, dt: number) {
    const s = this.state;
    const { gearHeight } = this.p;
    if (s.position[1] > gearHeight) { s.onGround = false; return; }

    const forward = rotate(s.orientation, [0, 0, 1]);
    const up = rotate(s.orientation, [0, 1, 0]);
    const pitchUp = Math.asin(Math.max(-1, Math.min(1, forward[1])));

    // Touchdown limits: sink rate, wings level, nose attitude.
    if (!s.onGround && (s.velocity[1] < -3 || up[1] < 0.8 || pitchUp < -0.2)) s.crashed = true;

    s.onGround = true;
    s.position[1] = gearHeight;
    s.velocity[1] = Math.max(0, s.velocity[1]);

    // Wheels: level the wings, steer with rudder, grip sideways, roll with friction.
    const speed = Math.hypot(s.velocity[0], s.velocity[2]);
    const heading = Math.atan2(forward[0], forward[2]) + c.yaw * Math.min(speed / 4, 1) * dt;
    const pitch = Math.max(0, Math.min(pitchUp, 0.25));
    s.orientation = multiply(
      fromAxisAngle([0, 1, 0], heading), fromAxisAngle([1, 0, 0], -pitch),
    );
    s.rates = [Math.min(0, s.rates[0]), 0, 0];

    const rolled = Math.max(0, speed - 0.4 * dt);
    s.velocity[0] = Math.sin(heading) * rolled;
    s.velocity[2] = Math.cos(heading) * rolled;
  }
}
