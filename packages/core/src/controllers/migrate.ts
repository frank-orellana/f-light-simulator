// The one-time move from connections and layouts to layouts and browser mappings
// (docs/CONTROLLER_LAYOUTS.md, "Moving the data"). Used to rewrite seed.json, shipped.json and the
// server's records once; then this file goes, with the old types (one version of each format).
import type { ControllerDb, KnownLayout, LayoutMatch } from './db.ts';
import { layoutNames } from './match.ts';
import { isAnyBrowser, sameAsAnyBrowser, type BrowserMapping, type ControllerLayout, type LayoutDb, type MappingFor } from './layouts.ts';

const COUNTS = ['standard', 'axes', 'buttons'] as const;
const FOR_KEYS = ['browser', 'minVersion', 'maxVersion', 'os', 'platform', ...COUNTS] as const;

function only(m: LayoutMatch | MappingFor, keys: readonly (typeof FOR_KEYS)[number][]): MappingFor {
  return Object.fromEntries(keys.filter((k) => m[k] !== undefined).map((k) => [k, m[k]]));
}

const inChromium = (w: MappingFor) => w.browser !== undefined && ['chromium', 'chrome', 'edge', 'opera'].includes(w.browser);

/** The mapping to make a layout's default: one tried on the real controller in Chrome, a shipped one
 *  first, then in a page rather than the desktop app, and on Windows. None: nothing was tried there. */
function triedInChrome(mappings: readonly BrowserMapping[]): BrowserMapping | undefined {
  const rank = ({ status, when }: BrowserMapping) => (status === 'shipped' ? 4 : 0)
    + (when.platform === undefined || when.platform === 'web' ? 2 : 0) + (when.os === undefined || when.os === 'windows' ? 1 : 0);
  return mappings.filter((m) => m.tested && m.channels.length && (inChromium(m.when) || isAnyBrowser(m.when)))
    .sort((a, b) => rank(b) - rank(a))[0];
}

/** One layout's mappings with Chrome's as the one for any browser, and in the others only what differs
 *  from it. Where Chromium on the same system says something else, or an untried default did, Chrome's wins. */
function settled(mappings: BrowserMapping[]): BrowserMapping[] {
  const best = triedInChrome(mappings);
  if (!best) return mappings;
  const any: BrowserMapping = { ...best, when: only(best.when, COUNTS) };
  const others = mappings.filter((m) => m !== best).flatMap((m) => {
    if (isAnyBrowser(m.when) && m.when.platform === undefined) return [];
    const noCounts = COUNTS.every((k) => m.when[k] === undefined);
    if (!noCounts && COUNTS.some((k) => m.when[k] !== any.when[k])) return [m]; // numbered its own way
    if (inChromium(m.when) && m.when.os === best.when.os) return [];
    const here = { ...m, when: { ...m.when, ...any.when } };
    const channels = m.channels.filter((c) => !sameAsAnyBrowser({ mappings: [any, here] }, here, c.input));
    return channels.length ? [{ ...here, channels }] : [];
  });
  return [any, ...others];
}

/** A connection becomes a layout with every name its layouts matched, and its old layouts become
 *  mappings (settled). Controllers, inputs with their actions, and issues are as they were. */
export function migrateDb(old: ControllerDb): LayoutDb {
  const layouts: ControllerLayout[] = [], mappings: BrowserMapping[] = [];
  for (const c of old.connections) {
    const own = old.layouts.filter((l) => l.connectionId === c.id);
    layouts.push({ ...c, names: [...new Set(own.flatMap((l) => layoutNames(l.match)))] });
    mappings.push(...settled(own.map(({ connectionId, match, ...rest }) => ({ ...rest, layoutId: connectionId, when: only(match, FOR_KEYS) }))));
  }
  return { models: old.models, inputs: old.inputs, layouts, mappings, issues: old.issues };
}

/** A mapping as the old matcher reads it, for checking the move: its layout's names and its own
 *  channels with those it takes from the mapping for any browser. */
export function asOldLayout(layout: ControllerLayout, mapping: BrowserMapping, channels: KnownLayout['channels']): KnownLayout {
  const { layoutId, when, absent: _, ...rest } = mapping;
  const [key = '', ...ids] = layout.names;
  return { ...rest, connectionId: layoutId, match: { key, ...(ids.length ? { ids } : {}), ...when }, channels };
}
