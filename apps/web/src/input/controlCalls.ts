// What a press just did, called out in a short message as a radio does: a switch flipped, the
// flaps moved a notch, the trim turned. Only what the flown aircraft has, and only changes: a
// switch already on when the flight starts says nothing.
import type { AircraftCategory } from '@f-light/core/aircraft';
import { auxGroup } from '@f-light/core/auxGroups';
import type { AuxName, Controls } from '@f-light/core/input';

/** Called when they go on and off; gear: no aircraft has one that folds yet, which is worth saying. */
const SWITCHES = ['arm', 'turtle', 'parkingBrake', 'spoilers', 'engineStop', 'throttleHold', 'governor', 'gear'] as const satisfies readonly AuxName[];
/** Worked while held: only the press is called. */
const HELD = ['rescue', 'brake'] as const satisfies readonly AuxName[];
type Called = typeof SWITCHES[number] | typeof HELD[number];

export type ControlCall =
  | { control: Called; on: boolean }
  | { control: 'flaps'; degrees: number }
  | { control: 'trim'; percent: number }
  | { control: 'takeoffFlaps' };

/** The aircraft flown: its flaps' travel, rad (0: none), its trim, -1..1, and whether its wheels can brake now. */
export interface Flown { category: AircraftCategory; flapMax: number; trim: number; onGround: boolean }

const GROUP: Record<AircraftCategory, string> = { airplane: 'airplanes', helicopter: 'helicopter', drone: 'drones' };
/** How far a flaps lever moves before it is called again: no message for a knob's noise. */
const FLAPS_MOVE = 0.05;
/** The trim is called in steps, as it turns while its button is held. */
const TRIM_STEP = 5; // %
/** Flaps down past one notch of three (the checklist's "up or one notch"), on the ground or water with the power at half or more: called once. */
const TAKEOFF_FLAPS = 0.34;
const TAKEOFF_POWER = 0.5;

export function createControlCalls() {
  let last: Partial<Record<AuxName, number>> | undefined;
  let flaps = 0, trim = 0, flapsWarned = false;
  return {
    /** The controls this frame while flying: what changed since the last, if anything. */
    next(controls: Controls, flown: Flown): ControlCall | undefined {
      const aux = controls.aux ?? {}, before = last;
      last = { ...aux };
      const lever = flown.flapMax ? aux.flaps ?? 0 : 0;
      const turned = Math.round(flown.trim * 100 / TRIM_STEP) * TRIM_STEP;
      if (!before) {
        flaps = lever; trim = turned;
        return undefined;
      }
      const has = (name: AuxName) => { const g = auxGroup(name); return g === 'all' || g === GROUP[flown.category]; };
      for (const control of SWITCHES) {
        const now = aux[control];
        if (now !== undefined && has(control) && (now >= 0.5) !== ((before[control] ?? 0) >= 0.5)) return { control, on: now >= 0.5 };
      }
      for (const control of HELD) {
        if ((aux[control] ?? 0) >= 0.5 && (before[control] ?? 0) < 0.5 && has(control) && (control !== 'brake' || flown.onGround)) return { control, on: true };
      }
      if (Math.abs(lever - flaps) > FLAPS_MOVE || (lever === 0 && flaps > 0)) {
        flaps = lever;
        return { control: 'flaps', degrees: Math.round(lever * flown.flapMax * 180 / Math.PI) };
      }
      const tooFar = flown.onGround && (controls.throttle ?? 0) >= TAKEOFF_POWER && lever > TAKEOFF_FLAPS;
      if (!tooFar) flapsWarned = false;
      else if (!flapsWarned) { flapsWarned = true; return { control: 'takeoffFlaps' }; }
      if (turned !== trim) {
        trim = turned;
        if (aux.trim) return { control: 'trim', percent: turned };
      }
      return undefined;
    },
    /** The game itself moved the controls, or nothing is flown: the next frame is a new start. */
    rest() { last = undefined; flapsWarned = false; },
  };
}
