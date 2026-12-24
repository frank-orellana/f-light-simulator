// Layouts and browser mappings, kept apart (docs/CONTROLLER_LAYOUTS.md).
// A layout is one way a controller reaches the game ("RadioMaster Pocket, USB"): the names the
// device goes by, whatever the browser. The controller's inputs and their actions belong to the
// model and are the same for every layout and mapping. A browser mapping says on which raw
// channel each input arrives in one browser, system or platform; the one for any browser is the
// default, and a browser's own mapping only says where it differs. No DOM.
import type { ChannelFact, ConnectionKind, ControllerModel, Fact, KnownInput, KnownIssue, Platform } from './db.ts';
import { inputsOf } from './match.ts';

/** One way a controller reaches the game, the same in every browser. Was a Connection. */
export interface ControllerLayout extends Fact {
  id: string; // `${modelId}/${slug}`: kept from the connection it was
  modelId: string;
  kind: ConnectionKind;
  via?: string; // "ExpressLRS backpack (BLE joystick)", "Betaflight on a Tinyhawk 3"
  notes?: string;
  /** The controller keys and Gamepad ids this layout goes by, in any browser (was each
   *  layout's match.key and match.ids). The first is its usual key. */
  names: string[];
}

/** Which browsers, systems and counts a mapping is for. Left out: any. */
export interface MappingFor {
  /** A browser family ("chrome", "firefox", "quest") or engine ("chromium", "gecko", "webkit"). */
  browser?: string;
  minVersion?: number;
  maxVersion?: number;
  os?: string;
  platform?: Platform;
  standard?: boolean;
  axes?: number;
  buttons?: number;
}

/** Where a layout's inputs arrive in some browsers. Was a KnownLayout. */
export interface BrowserMapping extends Fact {
  id: string; // kept from the layout it was
  layoutId: string;
  when: MappingFor;
  /** Only the inputs this mapping places itself; the rest come from the layout's mapping for
   *  any browser (resolvedChannels). */
  channels: ChannelFact[];
  /** Inputs these browsers do not report at all, though the mapping for any browser has them. */
  absent?: string[];
  notes?: string;
}

/** The database with layouts and mappings apart. Inputs and issues are as before. */
export interface LayoutDb {
  models: ControllerModel[];
  inputs: KnownInput[];
  layouts: ControllerLayout[];
  mappings: BrowserMapping[];
  issues: KnownIssue[];
}

/** A mapping for any browser and system: no browser, OS or version. It may still be for one
 *  platform (WebXR) or counts. */
export const isAnyBrowser = (w: MappingFor): boolean =>
  w.browser === undefined && w.os === undefined && w.minVersion === undefined && w.maxVersion === undefined;

/** Whether a browser's mapping can take inputs from the mapping for any browser: that one is for
 *  its platform too, and both say the same counts (as canJoinLayouts asks), so a channel number means
 *  the same in both. Counts only one of them knows are not enough: buttons are numbered after the axes. */
export const canInherit = (own: MappingFor, any: MappingFor): boolean =>
  (any.platform === undefined || any.platform === own.platform)
  && own.standard === any.standard && own.axes === any.axes && own.buttons === any.buttons;

/** The layout's mapping for any browser: the one for every platform, before one for a single
 *  platform (the Quest remotes' is for WebXR alone). */
export const anyBrowserMapping = (db: Pick<LayoutDb, 'mappings'>, layoutId: string): BrowserMapping | undefined => {
  const all = db.mappings.filter((m) => m.layoutId === layoutId && isAnyBrowser(m.when));
  return all.find((m) => m.when.platform === undefined) ?? all[0];
};

/** A layout's mappings, the one for any browser first, then in the order they were made. */
export const mappingsOf = (db: Pick<LayoutDb, 'mappings'>, layoutId: string): BrowserMapping[] => {
  const all = db.mappings.filter((m) => m.layoutId === layoutId);
  const any = anyBrowserMapping(db, layoutId);
  return any ? [any, ...all.filter((m) => m !== any)] : all;
};

/** Where an input arrives in one mapping. own: the mapping says so itself; any: it comes from the
 *  mapping for any browser ("default" in the table); absent: these browsers do not report it;
 *  none: not mapped there. */
export type CellSource = 'own' | 'any' | 'absent' | 'none';
export interface MappingCell { source: CellSource; channels: ChannelFact[] }

const ofInput = (channels: readonly ChannelFact[], inputId: string) => channels.filter((c) => c.input === inputId);
/** Whether two inputs cannot both be there: one input per channel, but a hat's two ways share theirs (as mapChannel). */
const clash = (a: ChannelFact, b: ChannelFact) => a.channel === b.channel && !(a.hat && b.hat && a.hat !== b.hat);

/** The channels a mapping reads, its own first, then each input it neither places nor calls absent
 *  from the mapping for any browser, unless that channel is already taken here. */
export function resolvedChannels(db: Pick<LayoutDb, 'mappings'>, mapping: BrowserMapping): ChannelFact[] {
  const any = anyBrowserMapping(db, mapping.layoutId);
  if (!any || any === mapping || !canInherit(mapping.when, any.when)) return [...mapping.channels];
  const placed = new Set([...mapping.channels.map((c) => c.input), ...(mapping.absent ?? [])]);
  const inherited = any.channels.filter((c) => !placed.has(c.input) && !mapping.channels.some((own) => clash(own, c)));
  return [...mapping.channels, ...inherited];
}

/** One cell of the layout's table: where this input arrives in this mapping. */
export function cellOf(db: Pick<LayoutDb, 'mappings'>, mapping: BrowserMapping, inputId: string): MappingCell {
  const own = ofInput(mapping.channels, inputId);
  if (own.length) return { source: 'own', channels: own };
  if (mapping.absent?.includes(inputId)) return { source: 'absent', channels: [] };
  const inherited = ofInput(resolvedChannels(db, mapping), inputId);
  return inherited.length ? { source: 'any', channels: inherited } : { source: 'none', channels: [] };
}

const sameRead = (a: ChannelFact, b: ChannelFact) => a.channel === b.channel && a.hat === b.hat && (a.sign ?? 1) === (b.sign ?? 1);

/** Whether a browser's own cell says what the mapping for any browser says already, so the table
 *  can show it as the default and the owner can drop it. */
export function sameAsAnyBrowser(db: Pick<LayoutDb, 'mappings'>, mapping: BrowserMapping, inputId: string): boolean {
  const any = anyBrowserMapping(db, mapping.layoutId);
  if (!any || any === mapping || !canInherit(mapping.when, any.when)) return false;
  const own = ofInput(mapping.channels, inputId);
  const theirs = ofInput(any.channels, inputId);
  return own.length > 0 && own.length === theirs.length && own.every((c) => theirs.some((t) => sameRead(c, t)));
}

/** The layout's table: its controller's inputs in their order, its mappings (any browser first)
 *  and one cell per input and mapping. */
export function layoutTable(db: LayoutDb, layoutId: string): { inputs: KnownInput[]; mappings: BrowserMapping[]; cells: MappingCell[][] } {
  const layout = db.layouts.find((l) => l.id === layoutId);
  const inputs = layout ? inputsOf(db, layout.modelId) : [];
  const mappings = mappingsOf(db, layoutId);
  return { inputs, mappings, cells: inputs.map((i) => mappings.map((m) => cellOf(db, m, i.id))) };
}

/** What is wrong in the layouts and mappings, for the app and the checks; empty when nothing. */
export function layoutProblems(db: LayoutDb): string[] {
  const out: string[] = [];
  const layouts = new Map(db.layouts.map((l) => [l.id, l]));
  const inputs = new Map(db.inputs.map((i) => [i.id, i]));
  for (const l of db.layouts) if (!db.models.some((m) => m.id === l.modelId)) out.push(`layout ${l.id}: no controller ${l.modelId}`);
  /** Mappings by layout and what they are for: two for the same browsers, and which is used is chance. */
  const same = new Map<string, string>();
  for (const m of db.mappings) {
    const layout = layouts.get(m.layoutId);
    if (!layout) { out.push(`mapping ${m.id}: no layout ${m.layoutId}`); continue; }
    if (!layout.names.length) out.push(`layout ${layout.id}: mapping ${m.id} is never found, as the layout has no names`);
    // For any browser, counts make no second one: a layout has one default for each platform.
    const { browser, minVersion, maxVersion, os, platform, standard, axes, buttons } = m.when;
    const what = JSON.stringify([m.layoutId, platform ?? 0, ...(isAnyBrowser(m.when) ? [] : [browser ?? 0, minVersion ?? 0, maxVersion ?? 0, os ?? 0, standard ?? 0, axes ?? 0, buttons ?? 0])]);
    const other = same.get(what);
    if (other) out.push(`layout ${m.layoutId}: ${other} and ${m.id} are for the same browsers`);
    else same.set(what, m.id);
    // The game has only what is shipped: without its default, a shipped mapping would lose inputs there.
    const any = anyBrowserMapping(db, m.layoutId);
    if (m.status === 'shipped' && any && any.status !== 'shipped' && resolvedChannels(db, m).length > m.channels.length) {
      out.push(`mapping ${m.id}: shipped, but takes inputs from ${any.id}, which is not`);
    }
    for (const id of m.absent ?? []) {
      if (inputs.get(id)?.modelId !== layout.modelId) out.push(`mapping ${m.id}: absent input ${id} is not this controller's`);
      else if (m.channels.some((c) => c.input === id)) out.push(`mapping ${m.id}: input ${id} is both mapped and absent`);
    }
    for (const c of m.channels) {
      const input = inputs.get(c.input);
      if (!input) out.push(`mapping ${m.id}: no input ${c.input}`);
      else if (input.modelId !== layout.modelId) out.push(`mapping ${m.id}: input ${c.input} is another controller's`);
    }
  }
  return out;
}
