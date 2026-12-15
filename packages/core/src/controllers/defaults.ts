// What the game does with the database when a controller connects (docs/CONTROLLER_DB.md,
// "At runtime"): the best shipped layout for it becomes a setup to fly with at once and check,
// or, when it is only a guess, a setup to start the calibration from.
import type { StickMode } from '../input.ts';
import { withDeadZones, type ControllerProfile } from '../profile.ts';
import { ACTION_MODE, type ControllerDb, type KnownIssue } from './db.ts';
import { bestLayout, channelNames, issuesFor, mappingFromLayout, type LayoutMatchResult, type PadSeen } from './match.ts';
import type { SystemInfo } from './system.ts';

export interface KnownSetup {
  /** The layout it came from, its model and how well it fits. */
  match: LayoutMatchResult;
  /** A setup in the pilot's mode, not saved: the player checks it, keeps it or calibrates. */
  profile: ControllerProfile;
  /** True when it flies at once (exact or close); a guess only starts the calibration. */
  flies: boolean;
  /** The maker's name for each raw channel. */
  names: Map<number, string>;
}

/** The known setup for a controller here, from shipped layouts only; null if none fits. */
export function knownSetup(db: ControllerDb, pad: PadSeen, sys: SystemInfo, mode: StickMode): KnownSetup | null {
  const match = bestLayout(db, pad, sys, true);
  if (!match) return null;
  // Two sticks (a radio, a gamepad) follow the pilot's mode. A flight stick, yoke or wheel keeps
  // its axes where they are whatever the mode: its stick is pitch and roll, its lever the throttle.
  const twoSticks = match.model.type === 'radio' || match.model.type === 'gamepad';
  const mapping = withDeadZones(mappingFromLayout(db, match.layout, twoSticks ? mode : ACTION_MODE), match.model.type);
  const names = channelNames(db, match.layout);
  if (!Object.keys(mapping).length) return null;
  return {
    match, names, flies: match.quality !== 'guess',
    profile: { type: match.model.type, mapping, mode },
  };
}

/** Open known issues that may affect this controller here (any controller's too). */
export function openIssues(db: ControllerDb, modelId: string | null, sys: SystemInfo): KnownIssue[] {
  return issuesFor(db, modelId, sys).filter((i) => i.state === 'open');
}
