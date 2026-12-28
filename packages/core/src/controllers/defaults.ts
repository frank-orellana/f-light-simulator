// What the game does with the database when a controller connects (docs/CONTROLLER_DB.md,
// "At runtime"): the best shipped mapping for it becomes a setup to fly with at once and check,
// or, when it is only a guess, a setup to start the calibration from.
import { describeController } from '../controllerInfo.ts';
import { type Binding, CONTROL_NAMES, type Mapping, type StickMode } from '../input.ts';
import { usesStickMode, withDeadZones, type ControllerProfile } from '../profile.ts';
import { ACTION_MODE, type ControllerDb, type KnownIssue } from './db.ts';
import { gamepadParts, isXboxStyle, type GamepadPart } from './gamepadParts.ts';
import { joyconKindFromText, joyconPartLabel, joyconPartsByChannel } from './joyconParts.ts';
import { isSwitchProText, switchProPartLabel, switchProPartsByChannel } from './switchProParts.ts';
import { modelOfMapping, resolvedChannels } from './layouts.ts';
import { bestLayout, channelNames, controlsFromMapping, issuesFor, type LayoutMatchResult, type PadSeen } from './match.ts';
import type { SystemInfo } from './system.ts';

export interface KnownSetup {
  /** The mapping and layout it came from, its model and how well it fits. */
  match: LayoutMatchResult;
  /** A setup in the pilot's mode, not saved: the player checks it, keeps it or calibrates. */
  profile: ControllerProfile;
  /** True when it flies at once (exact or close); a guess only starts the calibration. */
  flies: boolean;
  /** The maker's name for each raw channel. */
  names: Map<number, string>;
  /** Not this model's own: the usual controls of any gamepad the browser lays out as its standard one. */
  template?: boolean;
}

/** A lone Joy-Con: laid out as a standard gamepad, but with one stick. */
const ONE_STICK = ['057e:2006', '057e:2007'];
/** The parts with one name on every maker's gamepad, not a letter or a shape of its own. */
const SAME_NAME: readonly (GamepadPart | undefined)[] = ['left-x', 'left-y', 'right-x', 'right-y', 'up', 'down', 'left', 'right'];

/** For a gamepad the database does not know, in the browser's standard layout (the same inputs in the
 *  same places, whoever made it): the shipped Xbox-style mapping in that order. Null for any other. */
function standardMatch(db: ControllerDb, pad: PadSeen): LayoutMatchResult | null {
  if (!pad.standard || pad.axes !== 4 || pad.buttons < 16 || ONE_STICK.includes(pad.key)) return null;
  const { type } = describeController({ id: pad.id, index: 0, mapping: 'standard', axes: pad.axes, buttons: pad.buttons });
  if (type !== 'gamepad') return null; // a wheel or a stick made to look like one
  for (const mapping of db.mappings) {
    if (mapping.status !== 'shipped' || !mapping.when.standard || mapping.when.axes !== 4) continue;
    const layout = db.layouts.find((l) => l.id === mapping.layoutId), model = modelOfMapping(db, mapping);
    if (!layout || !model || !isXboxStyle(db, model.id)) continue;
    // Not that model: its issues and its name are not this one's.
    return { mapping, layout, model: { ...model, id: '', name: '' }, quality: 'close', score: 0, reasons: ['standard'] };
  }
  return null;
}

/** The known setup for a controller here, from shipped mappings only; null if none fits. */
export function knownSetup(db: ControllerDb, pad: PadSeen, sys: SystemInfo, mode: StickMode): KnownSetup | null {
  const own = bestLayout(db, pad, sys, true);
  const template = !own || own.quality === 'guess' ? standardMatch(db, pad) : null;
  const match = template ?? own;
  if (!match) return null;
  // Two sticks follow the pilot's mode; a flight stick, yoke or wheel keeps its axes.
  const twoSticks = usesStickMode(match.model.type);
  const mapping = withDeadZones(controlsFromMapping(db, match.mapping, twoSticks ? mode : ACTION_MODE), match.model.type);
  const names = channelNames(db, match.mapping);
  if (template && !/^045e:|xbox|xinput/i.test(`${pad.key} ${pad.id}`)) {
    if (joyconKindFromText(`${pad.key} ${pad.id}`) === 'pair') {
      names.clear();
      for (const [ch, part] of joyconPartsByChannel({ standard: true, axes: pad.axes, kind: 'pair' })) {
        names.set(ch, joyconPartLabel(part));
      }
    } else if (isSwitchProText(`${pad.key} ${pad.id}`)) {
      names.clear();
      for (const [ch, part] of switchProPartsByChannel({ standard: true, axes: pad.axes })) {
        names.set(ch, switchProPartLabel(part));
      }
    } else {
      const parts = gamepadParts(db, template.layout.modelId);
      for (const c of resolvedChannels(db, template.mapping)) if (!SAME_NAME.includes(parts.get(c.input))) names.delete(c.channel);
    }
  }
  if (!Object.keys(mapping).length) return null;
  return {
    match, names, ...(template && { template: true }), flies: match.quality !== 'guess',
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

/** What a binding does, as the player meets it: its input, its direction and how it works. Left
 *  out: the calibration (rest, min, max, dead zone), which is this unit's own, and springs, which
 *  follows the controller's type. */
const WAY: readonly (keyof Binding)[] = ['channel', 'sign', 'hat', 'step', 'easy', 'none', 'each', 'positions', 'fromRest', 'stays'];

function sameWay(a: Binding, b: Binding): boolean {
  if (WAY.some((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))) return false;
  if (!a.opposite || !b.opposite) return !a.opposite && !b.opposite;
  return sameWay(a.opposite, b.opposite);
}

/** Whether a mapping does what the default does: every control the same, on the same input, the same
 *  way round and working the same way, with none added or removed. Calibration does not count, so a
 *  centred or loosened stick is still the default. Another stick mode counts once it is put in the
 *  same mode (remapMode). */
export function doesWhatTheDefaultDoes(mapping: Mapping, defaults: Mapping): boolean {
  const names = new Set([...Object.keys(mapping), ...Object.keys(defaults)]) as Set<keyof Mapping>;
  for (const name of names) {
    const a = mapping[name], b = defaults[name];
    if (!a || !b) {
      if (a || b) return false; // a control added or removed
      continue;
    }
    if (!sameWay(a, b)) return false;
  }
  return true;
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
