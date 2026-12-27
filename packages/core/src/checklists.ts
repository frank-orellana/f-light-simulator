// Checklists for the full-size aircraft (those with a cabin), as a real pilot reads them before
// and after each phase of a flight, but in this game's controls: each item can name the key
// action that does it. The words are in the locale files, by phase and item id.
import type { KeyAction } from './keys.ts';

export interface ChecklistItem { id: string; key?: KeyAction }
export interface ChecklistPhase { id: string; items: readonly ChecklistItem[] }

export const CHECKLISTS = {
  airplane: [
    { id: 'beforeTakeoff', items: [
      { id: 'engine', key: 'engineStop' }, { id: 'parkingBrake', key: 'parkingBrake' },
      { id: 'flaps', key: 'flapsDown' }, { id: 'trim', key: 'trimNoseUp' }, { id: 'controls' },
    ] },
    { id: 'takeoff', items: [
      { id: 'throttle', key: 'throttleUp' }, { id: 'centreline', key: 'yawLeft' }, { id: 'rotate', key: 'noseUp' },
    ] },
    { id: 'climb', items: [{ id: 'flapsUp', key: 'flapsUp' }, { id: 'climbTrim', key: 'trimNoseDown' }] },
    { id: 'beforeLanding', items: [
      { id: 'power', key: 'throttleDown' }, { id: 'landingFlaps', key: 'flapsDown' }, { id: 'approach' },
    ] },
    { id: 'afterLanding', items: [
      { id: 'brakes', key: 'brake' }, { id: 'flapsAway', key: 'flapsUp' }, { id: 'park', key: 'parkingBrake' },
    ] },
  ],
  helicopter: [
    { id: 'beforeLiftOff', items: [{ id: 'rotor' }, { id: 'collectiveDown', key: 'throttleDown' }, { id: 'pedals' }] },
    { id: 'liftOff', items: [
      { id: 'raise', key: 'throttleUp' }, { id: 'heading', key: 'yawLeft' }, { id: 'drift', key: 'noseDown' },
    ] },
    { id: 'beforeLanding', items: [{ id: 'slow' }, { id: 'descend', key: 'throttleDown' }] },
    { id: 'afterLanding', items: [{ id: 'collectiveFull', key: 'throttleDown' }, { id: 'rotorRpm' }] },
  ],
  seaplane: [
    { id: 'beforeTakeoff', items: [
      { id: 'engine', key: 'engineStop' }, { id: 'flaps', key: 'flapsDown' }, { id: 'trim', key: 'trimNoseUp' }, { id: 'controls' }, { id: 'water' },
    ] },
    { id: 'takeoff', items: [
      { id: 'stickBack', key: 'noseUp' }, { id: 'throttle', key: 'throttleUp' }, { id: 'ease', key: 'noseDown' }, { id: 'straight', key: 'yawLeft' }, { id: 'liftOff', key: 'noseUp' },
    ] },
    { id: 'climb', items: [{ id: 'flapsUp', key: 'flapsUp' }, { id: 'climbTrim', key: 'trimNoseDown' }] },
    { id: 'beforeLanding', items: [
      { id: 'power', key: 'throttleDown' }, { id: 'landingFlaps', key: 'flapsDown' }, { id: 'noseUp', key: 'noseUp' },
    ] },
    { id: 'afterLanding', items: [{ id: 'idle', key: 'throttleDown' }, { id: 'rudders', key: 'yawLeft' }, { id: 'flapsAway', key: 'flapsUp' }] },
  ],
} as const satisfies Record<'airplane' | 'helicopter' | 'seaplane', readonly ChecklistPhase[]>;

export type ChecklistKind = keyof typeof CHECKLISTS;

/** The checklist for an aircraft: full-size ones (a cabin) have one, RC models and drones none. */
export function checklistFor(category: string, cabin: boolean | undefined, floats?: boolean): ChecklistKind | undefined {
  if (!cabin) return undefined;
  return category === 'airplane' ? (floats ? 'seaplane' : 'airplane') : category === 'helicopter' ? 'helicopter' : undefined;
}
