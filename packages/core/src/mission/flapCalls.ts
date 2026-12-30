// When, in a glide with the engine out, the next notch of flaps helps: on the runway's line, once
// the runway is made with that notch out, and said once for each notch.
import type { AirplaneSpec } from '../airplane.ts';
import type { AircraftState } from '../flightModel.ts';
import type { Runway } from './mission.ts';

/** A notch of flaps to lower now: 1 the first, and how far down that is; full: the last one. */
export interface FlapCall { notch: number; degrees: number; full: boolean }

const ALIGNED = Math.cos(30 * Math.PI / 180); // of the track over the ground, along the runway
const OFF_LINE = 60; // m from the centreline
const MARGIN = 1.15, SPARE = 5; // of the height the glide needs, and m over it
const FINAL = 300; // m short of the aim point: full flaps wait for this
const LOW = 8; // m: the flare, nothing more to say
const GAP = 4; // s after the failure, a call or a flap change
const SHOWN = 8; // s a call stays, unless the flaps are set sooner

export class FlapCalls {
  private said = 0;
  private set = 0;
  private quietUntil: number;
  private call: FlapCall | null = null;
  private callEnds = 0;
  private readonly runway: Runway;
  private readonly wing: NonNullable<AirplaneSpec['wing']['flap']>;

  constructor(runway: Runway, wing: NonNullable<AirplaneSpec['wing']['flap']>, time: number) {
    this.runway = runway;
    this.wing = wing;
    this.quietUntil = time + GAP;
  }

  /** The call to show now, or null. */
  update(time: number, state: AircraftState): FlapCall | null {
    const glide = this.wing.glide;
    if (!glide || state.onGround || state.crashed) return (this.call = null);
    const notches = glide.ratios.length - 1;
    const set = Math.floor((state.parts?.flapLever ?? 0) * notches + 0.25);
    if (set !== this.set) {
      this.set = set;
      this.quietUntil = Math.max(this.quietUntil, time + GAP);
    }
    if (this.call && (set >= this.call.notch || time >= this.callEnds)) this.call = null;
    const next = set + 1;
    if (next <= notches && next > this.said && time >= this.quietUntil && this.made(state, next, notches)) {
      this.said = next;
      this.call = { notch: next, degrees: Math.round(next / notches * this.wing.throw * 180 / Math.PI), full: next === notches };
      this.callEnds = time + SHOWN;
      this.quietUntil = time + GAP;
    }
    return this.call;
  }

  /** Whether the runway is still made with a notch of flaps out, from where the aircraft is. */
  private made(state: AircraftState, notch: number, notches: number): boolean {
    const glide = this.wing.glide!, { from, to } = this.runway;
    const [vx, vy, vz] = state.velocity;
    const speed = Math.hypot(vx, vy, vz);
    if (speed > (this.wing.speedLimits?.[0] ?? Infinity)) return false;
    const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const ux = (to[0] - from[0]) / length, uz = (to[2] - from[2]) / length;
    const px = state.position[0] - from[0], pz = state.position[2] - from[2];
    const along = (vx * ux + vz * uz) / (Math.hypot(vx, vz) || 1);
    if (Math.abs(along) < ALIGNED || Math.abs(px * uz - pz * ux) > OFF_LINE) return false;
    // From the end it lands over, whichever way that is.
    const past = along > 0 ? px * ux + pz * uz : length - (px * ux + pz * uz);
    const height = state.position[1] - from[1];
    if (past > length / 2 || height < LOW) return false;
    const short = Math.max(0, length / 4 - past); // to the aim point, a quarter of the way down
    if (notch === notches && short > FINAL) return false;
    const energy = height + (speed * speed - glide.speed * glide.speed) / (2 * 9.81);
    return energy >= short / glide.ratios[notch] * MARGIN + SPARE;
  }
}
