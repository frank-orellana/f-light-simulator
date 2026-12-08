// One rigid body: forces in world axes, moments in body axes, a diagonal inertia.
// Semi-implicit Euler (velocities first, then positions), stable at the fixed 240 Hz step.
import type { AircraftState } from './flightModel.ts';
import { add, cross, fromAxisAngle, length, multiply, normalize, normalizeQuat, scale, type Vec3 } from './math.ts';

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
  s.velocity = add(s.velocity, scale(force, dt / body.mass));
  s.position = add(s.position, scale(s.velocity, dt));
  const w = s.rates;
  const I = body.inertia;
  const gyro = cross(w, [I[0] * w[0], I[1] * w[1], I[2] * w[2]]); // ω × Iω
  s.rates = [
    w[0] + (moment[0] - gyro[0]) / I[0] * dt,
    w[1] + (moment[1] - gyro[1]) / I[1] * dt,
    w[2] + (moment[2] - gyro[2]) / I[2] * dt,
  ];
  const spin = length(s.rates);
  if (spin > 1e-9) {
    s.orientation = normalizeQuat(multiply(s.orientation, fromAxisAngle(normalize(s.rates), spin * dt)));
  }
}
