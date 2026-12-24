// The hand remotes of an immersive session, read as the controller database sees them
// (docs/CONTROLLER_DB.md, "Quest 3 remotes"): each XRInputSource with a Gamepad is its own
// controller, keyed "xr:<profile>:<hand>", its values axes then buttons. No state and no
// side effects, so the controller manager (apps/tools/game-controllers) reads remotes the same way.
import { readRaw, withMiddle, type Mapping } from '@f-light/core/input';
import type { VrPower } from '@f-light/core/profile';

/** One hand remote as the session reports it. */
export interface XrRemote {
  key: string; // "xr:meta-quest-touch-plus:left"
  hand: 'left' | 'right' | 'none';
  profiles: string[];
  values: number[];
  axes: number;
  buttons: number;
}

/** xr-standard: the trigger is the first button, after the four axes. */
export const XR_TRIGGER = 4;

/**
 * The remotes' sticks spring back to the middle, so power does not stay where it was put: a
 * shipped layout's throttle moves to the trigger of the hand whose stick had it (the left in
 * Mode 2), from released (none) to pulled (full), and that stick's up and down is left free.
 * A setup the player saved is theirs, as it is. Settings can keep it on the stick (powerAt).
 */
export function throttleOnTrigger(m: Mapping): Mapping {
  if (!m.throttle || m.throttle.channel === XR_TRIGGER) return m;
  return { ...m, throttle: { channel: XR_TRIGGER, rest: 0, min: 0, max: 1, sign: 1 } };
}

/** A shipped layout with its power where the player wants it (Profile.vrPower). */
export function powerAt(m: Mapping, at: VrPower): Mapping {
  if (at === 'trigger') return throttleOnTrigger(m);
  return m.throttle ? { ...m, throttle: withMiddle(m.throttle, at) } : m;
}

export const xrKey = (s: { profiles: readonly string[]; handedness: string }) => `xr:${s.profiles[0] ?? 'generic'}:${s.handedness}`;

/** The session's remotes now. Hands tracked without a remote have no gamepad and are left out. */
export function readXrRemotes(session: XRSession): XrRemote[] {
  const remotes: XrRemote[] = [];
  for (const s of session.inputSources) {
    if (!s.gamepad) continue;
    remotes.push({
      key: xrKey(s), hand: s.handedness, profiles: [...s.profiles], values: readRaw(s.gamepad),
      axes: s.gamepad.axes.length, buttons: s.gamepad.buttons.length,
    });
  }
  return remotes;
}
