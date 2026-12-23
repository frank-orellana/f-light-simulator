// What the game does with the database when a controller connects (docs/CONTROLLER_DB.md,
// "At runtime"): the best shipped layout for it becomes a setup to fly with at once and check,
// or, when it is only a guess, a setup to start the calibration from.
import { CONTROL_NAMES, type Mapping, type StickMode } from '../input.ts';
import { usesStickMode, withDeadZones, type ControllerProfile } from '../profile.ts';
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
  // Two sticks follow the pilot's mode; a flight stick, yoke or wheel keeps its axes.
  const twoSticks = usesStickMode(match.model.type);
  const mapping = withDeadZones(mappingFromLayout(db, match.layout, twoSticks ? mode : ACTION_MODE), match.model.type);
  const names = channelNames(db, match.layout);
  if (!Object.keys(mapping).length) return null;
  return {
    match, names, flies: match.quality !== 'guess',
    profile: { type: match.model.type, mapping, mode },
  };
}

/** The flying controls a player's setup has on another input than the known one, or the other way
 *  round ("pitch reversed"); one the player left out is not a correction. */
export function correctedSticks(known: Mapping, saved: Mapping): string[] {
  return CONTROL_NAMES.flatMap((name) => {
    const was = known[name], is = saved[name];
    if (!was || !is) return [];
    if (was.channel !== is.channel) return [`${name} from channel ${was.channel} to ${is.channel}`];
    return was.sign === is.sign ? [] : [`${name} reversed`];
  });
}

/** Open known issues that may affect this controller here (any controller's too). */
export function openIssues(db: ControllerDb, modelId: string | null, sys: SystemInfo, key?: string): KnownIssue[] {
  return issuesFor(db, modelId, sys, key).filter((i) => i.state === 'open');
}

/** Where these issues say the controller works better, leaving out where the game runs now:
 *  browser families or engines, and "desktop" for the desktop app. Empty: nowhere known. */
export function betterElsewhere(issues: KnownIssue[], sys: SystemInfo): string[] {
  const here = new Set([sys.browser, sys.engine, ...(sys.platform === 'electron' ? ['desktop'] : [])]);
  const all = issues.flatMap((i) => i.betterIn ?? []).filter((b) => !here.has(b));
  return [...new Set(all)];
}
