// Layouts and browser mappings, kept apart (docs/CONTROLLER_LAYOUTS.md).
// A layout is one way a controller reaches the game ("RadioMaster Pocket, USB"): the names the
// device goes by, whatever the browser. The controller's inputs and their actions belong to the
// model and are the same for every layout and mapping. A browser mapping says on which raw
// channel each input arrives in one browser, system or platform; the one for any browser is the
// default, and a browser's own mapping only says where it differs. No DOM.
import { inputsOf, type BrowserMapping, type ChannelFact, type ControllerDb, type ControllerLayout, type ControllerModel, type KnownInput, type MappingFor } from './db.ts';

/** The model a mapping belongs to, through its layout. */
export function modelOfMapping(db: ControllerDb, mapping: Pick<BrowserMapping, 'layoutId'>): ControllerModel | undefined {
  const l = db.layouts.find((x) => x.id === mapping.layoutId);
  return l && db.models.find((m) => m.id === l.modelId);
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
export const anyBrowserMapping = (db: Pick<ControllerDb, 'mappings'>, layoutId: string): BrowserMapping | undefined => {
  const all = db.mappings.filter((m) => m.layoutId === layoutId && isAnyBrowser(m.when));
  return all.find((m) => m.when.platform === undefined) ?? all[0];
};

/** A layout's mappings, the one for any browser first, then in the order they were made. */
export const mappingsOf = (db: Pick<ControllerDb, 'mappings'>, layoutId: string): BrowserMapping[] => {
  const all = db.mappings.filter((m) => m.layoutId === layoutId);
  const any = anyBrowserMapping(db, layoutId);
  return any ? [any, ...all.filter((m) => m !== any)] : all;
};

/** The default mapping of the layout that goes by a name: for a WebXR remote, whose key is all it has. */
export function mappingNamed(db: Pick<ControllerDb, 'layouts' | 'mappings'>, name: string): BrowserMapping | undefined {
  const layout = db.layouts.find((l) => l.names.includes(name));
  return layout && mappingsOf(db, layout.id)[0];
}

const WHEN_KEYS = ['browser', 'minVersion', 'maxVersion', 'os', 'platform', 'standard', 'axes', 'buttons'] as const;
/** Whether two mappings are for the same browsers, so a layout has only one of them. For any browser
 *  the counts make no second one: there is one default for each platform. */
export const sameBrowsers = (a: MappingFor, b: MappingFor): boolean => (isAnyBrowser(a) && isAnyBrowser(b)
  ? a.platform === b.platform : WHEN_KEYS.every((k) => a[k] === b[k]));
/** Whether everywhere b is for, a is for too. */
export const coversWhen = (a: MappingFor, b: MappingFor): boolean => WHEN_KEYS.every((k) => a[k] === undefined || a[k] === b[k]);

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
export function resolvedChannels(db: Pick<ControllerDb, 'mappings'>, mapping: BrowserMapping): ChannelFact[] {
  const any = anyBrowserMapping(db, mapping.layoutId);
  if (!any || any.id === mapping.id || !canInherit(mapping.when, any.when)) return [...mapping.channels];
  const placed = new Set([...mapping.channels.map((c) => c.input), ...(mapping.absent ?? [])]);
  const inherited = any.channels.filter((c) => !placed.has(c.input) && !mapping.channels.some((own) => clash(own, c)));
  return [...mapping.channels, ...inherited];
}

/** One cell of the layout's table: where this input arrives in this mapping. */
export function cellOf(db: Pick<ControllerDb, 'mappings'>, mapping: BrowserMapping, inputId: string): MappingCell {
  const own = ofInput(mapping.channels, inputId);
  if (own.length) return { source: 'own', channels: own };
  if (mapping.absent?.includes(inputId)) return { source: 'absent', channels: [] };
  const inherited = ofInput(resolvedChannels(db, mapping), inputId);
  return inherited.length ? { source: 'any', channels: inherited } : { source: 'none', channels: [] };
}

const sameRead = (a: ChannelFact, b: ChannelFact) => a.channel === b.channel && a.hat === b.hat && (a.sign ?? 1) === (b.sign ?? 1);

/** Whether a browser's own cell says what the mapping for any browser says already, so the table
 *  can show it as the default and the owner can drop it. */
export function sameAsAnyBrowser(db: Pick<ControllerDb, 'mappings'>, mapping: BrowserMapping, inputId: string): boolean {
  const any = anyBrowserMapping(db, mapping.layoutId);
  if (!any || any.id === mapping.id || !canInherit(mapping.when, any.when)) return false;
  const own = ofInput(mapping.channels, inputId);
  const theirs = ofInput(any.channels, inputId);
  return own.length > 0 && own.length === theirs.length && own.every((c) => theirs.some((t) => sameRead(c, t)));
}

/** The layout's table: its controller's inputs in their order, its mappings (any browser first)
 *  and one cell per input and mapping. */
export function layoutTable(db: ControllerDb, layoutId: string): { inputs: KnownInput[]; mappings: BrowserMapping[]; cells: MappingCell[][] } {
  const layout = db.layouts.find((l) => l.id === layoutId);
  const inputs = layout ? inputsOf(db, layout.modelId) : [];
  const mappings = mappingsOf(db, layoutId);
  return { inputs, mappings, cells: inputs.map((i) => mappings.map((m) => cellOf(db, m, i.id))) };
}

/** What is wrong in the layouts and mappings, for the app and the checks; empty when nothing. */
export function layoutProblems(db: ControllerDb): string[] {
  const out: string[] = [];
  const layouts = new Map(db.layouts.map((l) => [l.id, l]));
  const inputs = new Map(db.inputs.map((i) => [i.id, i]));
  for (const l of db.layouts) if (!db.models.some((m) => m.id === l.modelId)) out.push(`layout ${l.id}: no controller ${l.modelId}`);
  const checked: BrowserMapping[] = [];
  for (const m of db.mappings) {
    const layout = layouts.get(m.layoutId);
    if (!layout) { out.push(`mapping ${m.id}: no layout ${m.layoutId}`); continue; }
    if (!layout.names.length) out.push(`layout ${layout.id}: mapping ${m.id} is never found, as the layout has no names`);
    // Two for the same browsers, and which one is used is chance.
    const other = checked.find((o) => o.layoutId === m.layoutId && sameBrowsers(o.when, m.when));
    if (other) out.push(`layout ${m.layoutId}: ${other.id} and ${m.id} are for the same browsers`);
    else checked.push(m);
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
