import { airplaneInertia, integrate, type Body } from './rigidBody.ts';
import { contactForces, suspension, type Contact, type Suspension } from './contacts.ts';
import type { Controls } from './input.ts';
import {
  add, conjugate, cross, fromAxisAngle, length, normalize, rotate, scale, sub,
  type Quat, type Vec3,
} from './math.ts';
import type { World } from './world.ts';

// World and body axes follow Babylon.js: x right, y up, z forward. Units are SI.
export interface AircraftState {
  position: Vec3;
  velocity: Vec3;
  orientation: Quat;
  rates: Vec3; // body angular rates, rad/s
  onGround: boolean;
  crashed: boolean;
}

/**
 * The rest of the game only knows this interface, so other models (the component model,
 * JSBSim) can replace the placeholder. See docs/FLIGHT_MODEL.md.
 */
export interface FlightModel {
  readonly state: AircraftState;
  /** On the ground at `at` (ground level), nose towards `heading` (rad, 0 = +z). */
  reset(at: Vec3, heading?: number): void;
  step(controls: Controls, dt: number, world: World): void;
}

const G = 9.81, TRIM_ALPHA = 0.025;
/** How quickly the body rates follow the stick, 1/s: the placeholder's whole "aerodynamics". */
const RESPONSE = 10;

/** Tuning for SimpleTrainer. SI units; rates are full-stick body rates in rad/s. */
export interface TrainerParams {
  mass: number;
  /** Size, for inertia and where the wingtips, nose and tail touch the ground. */
  span: number;
  length: number;
  wingY: number; // wing height above the centre of gravity
  wingArea: number;
  maxThrust: number;
  topSpeed: number; // thrust fades to zero here
  gearHeight: number; // centre of gravity above the ground when parked
  stall: number; // angle of attack, rad
  rollRate: number;
  pitchRate: number;
  yawRate: number;
}

export const DEFAULT_TRAINER: TrainerParams = {
  mass: 1.5, span: 1.4, length: 1, wingY: 0.09, wingArea: 0.3, maxThrust: 12, topSpeed: 35,
  gearHeight: 0.18, stall: 0.26, rollRate: 3.5, pitchRate: 2.5, yawRate: 1.2,
};

/** Tricycle gear, plus the hard points that end a flight when they hit too hard. */
function trainerContacts(p: TrainerParams): Contact[] {
  const { span, length: l, wingY, gearHeight: h } = p;
  return [
    { at: [0, -h, 0.3 * l], wheel: 'steered', crashSpeed: 3 },
    { at: [-0.15, -h, -0.08 * l], wheel: 'fixed', crashSpeed: 3 },
    { at: [0.15, -h, -0.08 * l], wheel: 'fixed', crashSpeed: 3 },
    { at: [-span / 2, wingY, 0], crashSpeed: 1.5, crashSlide: 8 }, // wingtips
    { at: [span / 2, wingY, 0], crashSpeed: 1.5, crashSlide: 8 },
    { at: [0, 0, 0.5 * l], crashSpeed: 1.5, crashSlide: 2 }, // nose and propeller
    { at: [0, -0.05, -0.5 * l], crashSpeed: 2 }, // tail: scraping it is harmless
    { at: [0, 0.2, 0], crashSpeed: 0.5, crashSlide: 1 }, // top: upside down
  ];
}

/** PLACEHOLDER arcade-level trainer. Good enough to prove the pipeline, not realistic. */
export class SimpleTrainer implements FlightModel {
  state!: AircraftState;
  private readonly p: TrainerParams;
  private readonly body: Body;
  private readonly contacts: Contact[];
  private readonly spring: Suspension;
  private readonly wheelbase: number;

  constructor(params: TrainerParams = DEFAULT_TRAINER) {
    this.p = params;
    this.body = { mass: params.mass, inertia: airplaneInertia(params.mass, params.span, params.length) };
    this.contacts = trainerContacts(params);
    this.spring = suspension(params.mass, 3);
    this.wheelbase = this.contacts[0].at[2] - this.contacts[1].at[2];
    this.reset([0, 0, 0]);
  }

  reset(at: Vec3, heading = 0) {
    const rest = this.p.mass * G / (3 * this.spring.stiffness); // springs already settled
    this.state = {
      position: [at[0], at[1] + this.p.gearHeight - rest, at[2]],
      velocity: [0, 0, 0],
      orientation: fromAxisAngle([0, 1, 0], heading),
      rates: [0, 0, 0],
      onGround: true,
      crashed: false,
    };
  }

  step(c: Controls, dt: number, world: World) {
    const s = this.state;
    const p = this.p;
    if (s.crashed) return;

    const q = s.orientation;
    const air = world.air(s.position, 0);
    const airspeed = sub(s.velocity, air.wind);
    const body = rotate(conjugate(q), airspeed);
    const speed = length(airspeed);
    const alpha = speed > 1 ? Math.atan2(-body[1], body[2]) : 0;
    const beta = speed > 1 ? Math.atan2(body[0], body[2]) : 0;

    // Control authority grows with airspeed; stability pulls the nose into the airflow. The
    // moment drives the body rates towards these, as fast as RESPONSE.
    const authority = Math.min(speed / 12, 1.2);
    const target: Vec3 = [
      (-p.pitchRate * c.pitch + 8 * (alpha - TRIM_ALPHA)) * authority,
      (p.yawRate * c.yaw + 4 * beta) * authority,
      -p.rollRate * c.roll * authority,
    ];
    const I = this.body.inertia;
    let moment: Vec3 = [0, 1, 2].map((i) => I[i] * RESPONSE * (target[i] - s.rates[i])) as Vec3;

    // Forces, in world axes
    let cl = 0.3 + 4.5 * alpha;
    if (Math.abs(alpha) > p.stall) cl *= Math.max(0, 1 - (Math.abs(alpha) - p.stall) * 6);
    const cd = 0.04 + 0.07 * cl * cl + 0.8 * Math.sin(alpha) ** 2;
    const qS = 0.5 * air.density * speed * speed * p.wingArea;

    const forward = rotate(q, [0, 0, 1]);
    const right = rotate(q, [1, 0, 0]);
    const airflow = normalize(airspeed);
    const thrust = p.maxThrust * c.throttle * Math.max(0, 1 - speed / p.topSpeed);

    let force: Vec3 = [0, -p.mass * G, 0];
    force = add(force, scale(forward, thrust));
    force = add(force, scale(normalize(cross(airflow, right)), qS * cl));
    force = add(force, scale(airflow, -qS * cd));
    force = add(force, scale(right, -qS * 0.8 * beta));

    // Wheels and hard points. The nose wheel steers less as speed grows, keeping the turn
    // rate the rudder gives on the ground about the same at any speed.
    const groundSpeed = Math.hypot(s.velocity[0], s.velocity[2]);
    const steer = c.yaw * Math.atan(this.wheelbase / Math.max(4, groundSpeed));
    const touch = contactForces(s, this.contacts, this.spring, steer, world);
    force = add(force, touch.force);
    moment = add(moment, touch.moment);

    integrate(s, this.body, force, moment, dt);
    s.onGround = touch.onGround;
    if (touch.crashed) s.crashed = true;
  }
}
