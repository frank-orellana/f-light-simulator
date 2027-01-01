// One rigid body: forces in world axes, moments in body axes, a diagonal inertia.
// Semi-implicit Euler (velocities first, then positions), stable at the fixed 240 Hz step.
// Works in place: no allocations per step.
import type { AircraftState } from './flightModel.ts';
import { turnBy, type Vec3 } from './math.ts';

export interface Body {
  mass: number;
  /** Moments of inertia about the body axes (kg·m²): x (pitch), y (yaw), z (roll). */
  inertia: Vec3;
}

/** Rough inertia of an RC airplane from its size: the wing and fuselage spread the mass. */
export function airplaneInertia(mass: number, span: number, length: number): Vec3 {
  return [mass * length ** 2 / 16, mass * (span ** 2 + length ** 2) / 24, mass * span ** 2 / 24];
}

/**
 * Turning faster than this, rad/s, a body with no moment on it is held to the spin energy it has. Swapping its spin between its
 * axes, a fixed step adds a little energy, more with the square of the rate: what air damps in normal flight grew without limit
 * in a helicopter tumbling with its rotor stopped. No controls ask for half as much (a racer's most is 35), so normal flight is as it was.
 */
const TUMBLING = 80;

export function integrate(s: AircraftState, body: Body, force: Vec3, moment: Vec3, dt: number) {
  // Written out, not with addScaled: a number passed to a call V8 does not inline is boxed.
  const v = s.velocity, p = s.position, k = dt / body.mass;
  v[0] += force[0] * k; v[1] += force[1] * k; v[2] += force[2] * k;
  p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
  const w = s.rates;
  const Ix = body.inertia[0], Iy = body.inertia[1], Iz = body.inertia[2];
  // Euler's equations: I·dω/dt = M − ω × Iω
  const gx = w[1] * Iz * w[2] - w[2] * Iy * w[1];
  const gy = w[2] * Ix * w[0] - w[0] * Iz * w[2];
  const gz = w[0] * Iy * w[1] - w[1] * Ix * w[0];
  if (w[0] * w[0] + w[1] * w[1] + w[2] * w[2] > TUMBLING * TUMBLING) {
    const fx = w[0] - gx / Ix * dt, fy = w[1] - gy / Iy * dt, fz = w[2] - gz / Iz * dt;
    const keep = Math.sqrt((Ix * w[0] * w[0] + Iy * w[1] * w[1] + Iz * w[2] * w[2]) / (Ix * fx * fx + Iy * fy * fy + Iz * fz * fz));
    w[0] = fx * keep + moment[0] / Ix * dt; w[1] = fy * keep + moment[1] / Iy * dt; w[2] = fz * keep + moment[2] / Iz * dt;
  } else {
    w[0] += (moment[0] - gx) / Ix * dt;
    w[1] += (moment[1] - gy) / Iy * dt;
    w[2] += (moment[2] - gz) / Iz * dt;
  }
  turnBy(s.orientation, w, dt);
}

/**
 * How far an aircraft's springs settle when it is parked, m. Here and not in contacts.ts, which
 * needs the world and so every built-in model: the model tools measure with this and write those.
 */
export const REST_DEPTH = 0.01;
