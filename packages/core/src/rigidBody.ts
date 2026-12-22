// One rigid body: forces in world axes, moments in body axes, a diagonal inertia.
// Semi-implicit Euler (velocities first, then positions), stable at the fixed 240 Hz step.
// Works in place: no allocations per step.
import type { AircraftState } from './flightModel.ts';
import { addScaled, turnBy, type Vec3 } from './math.ts';

export interface Body {
  mass: number;
  /** Moments of inertia about the body axes (kg·m²): x (pitch), y (yaw), z (roll). */
  inertia: Vec3;
}

/** Rough inertia of an RC airplane from its size: the wing and fuselage spread the mass. */
export function airplaneInertia(mass: number, span: number, length: number): Vec3 {
  return [mass * length ** 2 / 16, mass * (span ** 2 + length ** 2) / 24, mass * span ** 2 / 24];
}

export function integrate(s: AircraftState, body: Body, force: Vec3, moment: Vec3, dt: number) {
  addScaled(s.velocity, force, dt / body.mass);
  addScaled(s.position, s.velocity, dt);
  const w = s.rates;
  const [Ix, Iy, Iz] = body.inertia;
  // Euler's equations: I·dω/dt = M − ω × Iω
  const gx = w[1] * Iz * w[2] - w[2] * Iy * w[1];
  const gy = w[2] * Ix * w[0] - w[0] * Iz * w[2];
  const gz = w[0] * Iy * w[1] - w[1] * Ix * w[0];
  w[0] += (moment[0] - gx) / Ix * dt;
  w[1] += (moment[1] - gy) / Iy * dt;
  w[2] += (moment[2] - gz) / Iz * dt;
  turnBy(s.orientation, w, dt);
}

/**
 * How far an aircraft's springs settle when it is parked, m. Here and not in contacts.ts, which
 * needs the world and so every built-in model: the model tools measure with this and write those.
 */
export const REST_DEPTH = 0.01;
