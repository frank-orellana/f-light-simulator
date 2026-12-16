// Finding the known layout for a connected controller, and turning it into a mapping the game
// flies with (docs/CONTROLLER_DB.md, "At runtime").
import { AUX_CONTROLS, auxSteps, auxWay, isCentred, remapMode, type AuxName, type Binding, type InputName, type Mapping, type StickMode } from '../input.ts';
import { canShareInput } from '../auxGroups.ts';
import {
  ACTION_MODE, isTrusted, modelOfLayout, type ChannelFact, type ControllerDb, type ControllerModel,
  type KnownInput, type KnownIssue, type KnownLayout,
} from './db.ts';
import type { SystemInfo } from './system.ts';

/** A connected controller as the browser reports it. */
export interface PadSeen {
  key: string; // controllerKey
  id: string;
  standard: boolean;
  axes: number;
  buttons: number;
}

/**
 * exact: made for this browser, OS and platform, with the same counts; close: same model and
 * counts, another browser or OS; guess: same model only, counts differ or unknown.
 */
export type MatchQuality = 'exact' | 'close' | 'guess';

export interface LayoutMatchResult {
  layout: KnownLayout;
  model: ControllerModel;
  quality: MatchQuality;
  score: number;
  /** What matched and what did not, for the dev screen ("browser", "-os", "counts"). */
  reasons: string[];
}

const browserMatches = (want: string, s: SystemInfo) => want === s.browser || want === s.engine;

/** How well one layout fits; null when it cannot be this controller. */
export function scoreLayout(layout: KnownLayout, pad: PadSeen, sys: SystemInfo): Omit<LayoutMatchResult, 'model'> | null {
  const m = layout.match;
  const reasons: string[] = [];
  if (m.key !== pad.key && !m.ids?.includes(pad.id)) return null;
  let score = 100;
  let systemOk = true;
  if (m.browser !== undefined) {
    if (m.browser === sys.browser) { score += 8; reasons.push('browser'); }
    else if (m.browser === sys.engine) { score += 5; reasons.push('engine'); }
    else { score -= 10; systemOk = false; reasons.push('-browser'); }
  }
  if (m.minVersion !== undefined || m.maxVersion !== undefined) {
    const inRange = (m.minVersion === undefined || sys.version >= m.minVersion) && (m.maxVersion === undefined || sys.version <= m.maxVersion);
    if (inRange) { score += 2; reasons.push('version'); } else { score -= 4; systemOk = false; reasons.push('-version'); }
  }
  if (m.os !== undefined) {
    if (m.os === sys.os) { score += 6; reasons.push('os'); } else { score -= 10; systemOk = false; reasons.push('-os'); }
  }
  if (m.platform !== undefined) {
    if (m.platform === sys.platform) { score += 4; reasons.push('platform'); } else { score -= 10; systemOk = false; reasons.push('-platform'); }
  }
  let countsOk: boolean | undefined;
  if (m.axes !== undefined || m.buttons !== undefined || m.standard !== undefined) {
    countsOk = (m.axes === undefined || m.axes === pad.axes) && (m.buttons === undefined || m.buttons === pad.buttons)
      && (m.standard === undefined || m.standard === pad.standard);
    if (countsOk) { score += 10; reasons.push('counts'); } else { score -= 30; reasons.push('-counts'); }
  }
  // Another browser or OS reads a model differently: fall back to the model alone only when
  // the counts agree (CONTROLLERS.md, Recognising a controller).
  if (!systemOk && countsOk === false) return null;
  if (isTrusted(layout.status)) score += 3;
  const quality: MatchQuality = systemOk && countsOk !== false && m.browser !== undefined && m.os !== undefined
    ? 'exact' : countsOk ? 'close' : 'guess';
  return { layout, quality, score, reasons };
}

/** Every layout that may fit, best first. Only shipped ones when shippedOnly (the game). */
export function matchLayouts(db: ControllerDb, pad: PadSeen, sys: SystemInfo, shippedOnly = false): LayoutMatchResult[] {
  const out: LayoutMatchResult[] = [];
  for (const layout of db.layouts) {
    if (shippedOnly && layout.status !== 'shipped') continue;
    const r = scoreLayout(layout, pad, sys);
    const model = r && modelOfLayout(db, layout);
    if (r && model) out.push({ ...r, model });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** The best layout, or null. */
export const bestLayout = (db: ControllerDb, pad: PadSeen, sys: SystemInfo, shippedOnly = false) =>
  matchLayouts(db, pad, sys, shippedOnly)[0] ?? null;

/** The model's inputs, in their order. */
export const inputsOf = (db: ControllerDb, modelId: string): KnownInput[] =>
  db.inputs.filter((i) => i.modelId === modelId).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));

/** The maker's name for each raw channel of a layout (for the Raw tab: "SA" rather than "Axis 5"). */
export function channelNames(db: ControllerDb, layout: KnownLayout): Map<number, string> {
  const out = new Map<number, string>();
  for (const c of layout.channels) {
    const input = db.inputs.find((i) => i.id === c.input);
    if (!input) continue;
    const name = c.hat ? `${input.label} (${c.hat === 'x' ? '←→' : '↑↓'})` : input.label;
    out.set(c.channel, out.has(c.channel) ? `${out.get(c.channel)} / ${name}` : name);
  }
  return out;
}

const HAT_REST = 9 / 7;

/** A binding guessed from what the input is, before any sweep: full travel, rest where the
 *  kind usually rests. The quick sweep replaces min, max and rest with the unit's own. */
export function guessBinding(input: KnownInput, c: ChannelFact, action: InputName, onButton: boolean): Binding {
  const sign = c.sign ?? 1;
  if (c.hat) return { channel: c.channel, rest: c.rest ?? HAT_REST, min: -1, max: 1, sign, hat: c.hat };
  const min = onButton ? 0 : -1;
  const max = 1;
  const centred = input.kind === 'stick' ? input.selfCentring !== false
    : input.kind === 'knob' || input.kind === 'slider' ? true : false;
  let rest = c.rest ?? (centred && !onButton ? 0 : sign === 1 ? min : max);
  const spec = (AUX_CONTROLS as Record<string, { kind: string; positions?: number; press?: true }>)[action];
  const b: Binding = { channel: c.channel, rest, min, max, sign };
  if (action === 'throttle' || spec?.kind === 'lever') {
    // A lever reads from its low end: where it rests on a throttle stick, or anywhere on a knob.
    if (input.kind === 'stick' && input.selfCentring === false) b.rest = rest = sign === 1 ? min : max;
  }
  // Flaps on a button: a notch a press (Binding.step), not full flaps while held.
  if (spec?.kind === 'lever' && onButton && auxSteps(action as AuxName)) b.step = true;
  if (spec?.kind === 'switch' && !spec.press) {
    const own = input.kind === 'switch' ? (input.positions ?? 2) : onButton ? 1 : 2;
    // A button flips a switch a position a press (gear, parking brake: on, then off), as the
    // game's own setup does when a button is assigned.
    if (onButton) b.step = true;
    else if (input.kind === 'switch' && own < (spec.positions ?? 2)) {
      // A 2-position switch for a 3-position function: its ends stand for the function's ends.
      b.positions = [0, (spec.positions ?? 2) - 1];
    }
  }
  return b;
}

/**
 * A mapping from a layout's channels and their inputs' default actions, in the pilot's stick
 * mode. Stick actions are written in Mode 2. Two inputs for one function: the first in the
 * model's input order wins (not the order the channels were mapped in), except two buttons for
 * a control buttons step (flaps, flight mode): the first steps it down the list of positions
 * (more flaps), the second back up. Switches share an
 * input only as canShareInput allows. A hat mapped without its way (x or y) is left out: one
 * channel carries both ways and rests outside -1..1, so it reads as neither axis nor button.
 */
export function mappingFromLayout(db: ControllerDb, layout: KnownLayout, mode: StickMode): Mapping {
  const m: Mapping = {};
  // Taken per channel and hat way: a hat's x and y drive two controls (look around).
  const auxOnChannel = new Map<string, InputName[]>();
  const facts = layout.channels
    .map((c) => ({ c, input: db.inputs.find((i) => i.id === c.input) }))
    .filter((f): f is { c: ChannelFact; input: KnownInput } => !!f.input && !(f.input.kind === 'hat' && !f.c.hat))
    .sort((a, b) => a.input.order - b.input.order || a.c.channel - b.c.channel);
  for (const { c, input } of facts) {
    const onButton = layout.match.axes !== undefined ? c.channel >= layout.match.axes : input.kind === 'button';
    for (const action of input.actions) {
      const name = action.name;
      const had = m[name];
      if (had) {
        if (had.step && !had.opposite && onButton && name in AUX_CONTROLS && auxSteps(name as AuxName)) {
          m[name] = { ...had, opposite: { channel: c.channel, rest: c.rest ?? 0, min: 0, max: 1, sign: c.sign ?? 1 } };
        }
        continue;
      }
      // A control of one hat way (look up) only on that way of a hat.
      const way = name in AUX_CONTROLS ? auxWay(name as AuxName) : undefined;
      if (c.hat && way && way !== c.hat) continue;
      const slot = `${c.channel}:${c.hat ?? ''}`;
      const taken = auxOnChannel.get(slot) ?? [];
      if (name in AUX_CONTROLS && taken.some((t) => !(t in AUX_CONTROLS) || !canShareInput(t as never, name as never))) continue;
      let b = guessBinding(input, c, name, onButton);
      // Roll, pitch and yaw on an input that does not centre would only reach one way.
      if ((name === 'roll' || name === 'pitch' || name === 'yaw') && !isCentred(b)) continue;
      m[name] = b;
      auxOnChannel.set(slot, [...taken, name]);
    }
  }
  return mode === ACTION_MODE ? m : remapMode(m, ACTION_MODE, mode);
}

/** Known issues that may affect this controller here: open ones first. key: its Gamepad id key,
 *  for issues about controllers the game has no model for ("xinput"). */
export function issuesFor(db: ControllerDb, modelId: string | null, sys: SystemInfo, key?: string): KnownIssue[] {
  return db.issues.filter((i) => ((!i.modelIds.length && !i.keys?.length)
      || (modelId !== null && i.modelIds.includes(modelId)) || (key !== undefined && !!i.keys?.includes(key)))
    && (i.browser === undefined || i.browser === sys.browser || i.browser === sys.engine)
    && (i.os === undefined || i.os === sys.os)
    && (i.platform === undefined || i.platform === sys.platform)
    && (i.minVersion === undefined || sys.version >= i.minVersion)
    && (i.maxVersion === undefined || sys.version <= i.maxVersion))
    .sort((a, b) => (a.state === b.state ? 0 : a.state === 'open' ? -1 : 1));
}
