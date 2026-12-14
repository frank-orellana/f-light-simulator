// The hand remotes of an immersive session, read as the controller database sees them
// (docs/CONTROLLER_DB.md, "Quest 3 remotes"): each XRInputSource with a Gamepad is its own
// controller, keyed "xr:<profile>:<hand>", its values axes then buttons. No state and no
// side effects, so the controller manager (apps/tools/controller) reads remotes the same way.
import { readRaw } from '@f-light/core/input';

/** One hand remote as the session reports it. */
export interface XrRemote {
  key: string; // "xr:meta-quest-touch-plus:left"
  hand: 'left' | 'right' | 'none';
  profiles: string[];
  values: number[];
  axes: number;
  buttons: number;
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
