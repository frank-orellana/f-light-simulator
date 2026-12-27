// Flying at 2× and 4×: the aircraft answers in its own time, so a stick held for a second would
// count for two or four. The hands' sticks count for less by as much, so that it turns and rolls
// about as fast to the eye as at 1×. Only what the hands give, before the model: what a stabiliser
// adds inside it is its own.
import type { Controls } from './input.ts';

/** Real seconds from 1× to 4× and back: a speed changed in mid-turn eases the sticks over, no jerk. */
const EASE = 0.5;
const RATE = Math.log(4) / EASE;

export class FastForwardSticks {
  /** What the sticks count for now, its logarithm: 0 is all. */
  private share = 0;

  /**
   * The controls to fly: roll, pitch and yaw by 1 / speed; throttle, levers and switches as they are.
   * elapsed: real seconds since the last. The same object at 1×.
   */
  apply(controls: Controls, speed: number, elapsed: number): Controls {
    const wanted = -Math.log(speed), step = RATE * elapsed;
    this.share += Math.max(-step, Math.min(step, wanted - this.share));
    if (!this.share) return controls;
    const k = Math.exp(this.share);
    return { ...controls, roll: controls.roll * k, pitch: controls.pitch * k, yaw: controls.yaw * k };
  }

  /** All of the sticks at once: a new flight, or one these are not for (a lesson, a race). */
  reset() { this.share = 0; }
}
