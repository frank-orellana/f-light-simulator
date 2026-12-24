// The one-time move from connections and layouts to layouts and browser mappings
// (docs/CONTROLLER_LAYOUTS.md, "Moving the data"). Used to rewrite seed.json, shipped.json and the
// server's records once; then this file goes, with the old types (one version of each format).
import type { ControllerDb, KnownLayout, LayoutMatch } from './db.ts';
import { layoutNames } from './match.ts';
import type { BrowserMapping, ControllerLayout, LayoutDb, MappingFor } from './layouts.ts';

const FOR_KEYS = ['browser', 'minVersion', 'maxVersion', 'os', 'platform', 'standard', 'axes', 'buttons'] as const;

function whenOf(m: LayoutMatch): MappingFor {
  const out: Record<string, unknown> = {};
  for (const k of FOR_KEYS) if (m[k] !== undefined) out[k] = m[k];
  return out as MappingFor;
}

/** Every record kept: a connection becomes a layout with the names its layouts matched, and each
 *  old layout becomes a mapping with all of its channels, so nothing reads differently. */
export function migrateDb(old: ControllerDb): LayoutDb {
  const layouts: ControllerLayout[] = old.connections.map(({ ...c }) => {
    const names = [...new Set(old.layouts.filter((l) => l.connectionId === c.id).flatMap((l) => layoutNames(l.match)))];
    return { ...c, names };
  });
  const mappings: BrowserMapping[] = old.layouts.map(({ connectionId, match, ...rest }) =>
    ({ ...rest, layoutId: connectionId, when: whenOf(match) }));
  return { models: old.models, inputs: old.inputs, layouts, mappings, issues: old.issues };
}

/** A mapping as the old matcher reads it, for checking the move: its layout's names and its own
 *  channels with those it takes from the mapping for any browser. */
export function asOldLayout(layout: ControllerLayout, mapping: BrowserMapping, channels: KnownLayout['channels']): KnownLayout {
  const { layoutId, when, ...rest } = mapping;
  const [key = '', ...ids] = layout.names;
  return { ...rest, connectionId: layoutId, match: { key, ...(ids.length ? { ids } : {}), ...when }, channels };
}
