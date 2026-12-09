// The mixer (docs/FLIGHT_MODEL.md): how the controls reach the airframe's moving parts, as
// set up in the aircraft's data, the way a radio's model memory does. Rates, expo and dead
// zone are the transmitter's, not the airframe's: they belong to the input layer.
import type { Controls } from './input.ts';

export interface MixerSpec {
  /**
   * Aileron differential, 0..1: how much less each aileron goes down than up. Down-going
   * ailerons drag more, which yaws the nose against the turn; differential cancels some.
   */
  differential?: number;
  /** Flaperons: both ailerons go down together with the flaps lever, this share of their throw. */
  flaperon?: number;
  /**
   * Throttle curve: outputs at evenly spaced stick positions, from idle to full, joined by
   * straight lines. Default: straight, [0, 1].
   */
  throttleCurve?: number[];
  /**
   * Throttle to aileron, as a radio mixes it: right roll per unit of throttle (after the
   * curve), against the engine torque's roll to the left. Full-size aircraft rig their wings
   * for it instead. Default 0.
   */
  throttleToRoll?: number;
  /** 'vTail': the two tail halves are ruddervators (elevator and rudder mixed). Default 'normal'. */
  tail?: 'normal' | 'vTail';
}

/**
 * What each moving part does, -1..1 of its throw. Positive: trailing edge down, so more lift
 * on that surface (for the fin, trailing edge left, so lift to the right).
 */
export interface Surfaces {
  aileronLeft: number;
  aileronRight: number;
  tailLeft: number;
  tailRight: number;
  rudder: number;
  /** Flaps, 0..1: up to fully down. */
  flap: number;
  throttle: number;
}
export type SurfaceName = Exclude<keyof Surfaces, 'throttle'>;

export const surfaces = (): Surfaces =>
  ({ aileronLeft: 0, aileronRight: 0, tailLeft: 0, tailRight: 0, rudder: 0, flap: 0, throttle: 0 });

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

function curve(points: number[], x: number) {
  const at = Math.max(0, Math.min(1, x)) * (points.length - 1);
  const i = Math.min(Math.floor(at), points.length - 2);
  return points[i] + (points[i + 1] - points[i]) * (at - i);
}

/** Sets every part of `out` from the controls. No allocations. */
export function mix(c: Controls, m: MixerSpec, out: Surfaces): Surfaces {
  out.throttle = m.throttleCurve ? curve(m.throttleCurve, c.throttle) : c.throttle;
  // Right roll: right aileron up, left aileron down (less, with differential).
  const down = 1 - (m.differential ?? 0);
  out.flap = Math.max(0, Math.min(1, c.aux?.flaps ?? 0));
  const flaps = (m.flaperon ?? 0) * out.flap;
  const roll = c.roll + (m.throttleToRoll ?? 0) * out.throttle;
  out.aileronLeft = clamp1((roll > 0 ? roll * down : roll) + flaps);
  out.aileronRight = clamp1((roll < 0 ? -roll * down : -roll) + flaps);

  // Nose up: elevator up. Nose right: rudder right, pushing the tail left.
  if (m.tail === 'vTail') {
    // Each half leans outwards. Nose right: both trailing edges move right, which is down
    // on the right half and up on the left.
    out.tailLeft = clamp1(-c.pitch - c.yaw);
    out.tailRight = clamp1(-c.pitch + c.yaw);
    out.rudder = 0;
  } else {
    out.tailLeft = out.tailRight = clamp1(-c.pitch);
    out.rudder = clamp1(-c.yaw);
  }
  return out;
}
