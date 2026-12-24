// Power the controller itself does not hold: on a stick that springs back, or on buttons.
import { readCentred, type Binding } from './input.ts';
import { stepKeyThrottle } from './keys.ts';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** How fast a stick pushed all the way moves power that stays (Binding.stays): its whole travel in
 *  1 / STICK_POWER_RATE seconds. A smaller push is much slower, to set it finely. */
export const STICK_POWER_RATE = 0.8;
/** Below the middle a stick for power that springs back brakes the wheels: from this far down, so
 *  the rudder on the same stick does not. */
const STICK_BRAKE_FROM = 0.3;
/** Without a dead zone, a stick resting a hair off its middle would creep the power up or down. */
const STICK_POWER_DEAD = 0.08;

/**
 * Power that the controller itself does not hold, kept per controller.
 * read: an airplane's on a stick that springs back. With Binding.stays it moves
 * while the stick is off its middle and stays when let go. Down, with no power left, the stick
 * brakes the wheels, as nothing else is asked of it there; so it does with Binding.fromRest.
 * step: any aircraft's on two buttons or a d-pad.
 */
export class KeptPower {
  private at = 0;
  brake = 0;
  /** The power, 0..1; brake is then how hard the stick brakes. moves: the flight runs, not paused. */
  read(raw: number[], b: Binding, dt: number, moves: boolean): number {
    const way = readCentred(raw, b.stays && !b.dead ? { ...b, dead: STICK_POWER_DEAD } : b);
    if (!b.stays) this.at = Math.max(0, way);
    else if (moves) this.at = clamp(this.at + way * Math.abs(way) * STICK_POWER_RATE * dt, 0, 1);
    this.brake = this.at > 0 ? 0 : clamp((-way - STICK_BRAKE_FROM) / (1 - STICK_BRAKE_FROM), 0, 1);
    return this.at;
  }
  /** The power on two buttons or a d-pad (isTwoWay), moved as the power keys move it (stepKeyThrottle). */
  step(raw: number[], b: Binding, dt: number, rate: number, spring: boolean): number {
    this.brake = 0;
    return this.at = stepKeyThrottle(this.at, readCentred(raw, b), rate, dt, spring);
  }
}
