// Game controller files (profile.ts, "Controller files") and the database's layouts: a layout
// written as a setup the game can load, and a setup read back as channels for a layout.
import { remapMode, type InputName } from '../input.ts';
import { withDeadZones, type ControllerProfile } from '../profile.ts';
import { ACTION_MODE, type ControllerDb, type ControllerModel, type KnownLayout } from './db.ts';
import { mappingFromLayout } from './match.ts';
import type { StickMode } from '../input.ts';

/** A layout as a setup in the pilot's mode: its inputs' default actions on its channels. */
export function profileFromLayout(db: ControllerDb, layout: KnownLayout, model: ControllerModel, mode: StickMode): ControllerProfile {
  const mapping = withDeadZones(mappingFromLayout(db, layout, mode), model.type);
  return { type: model.type, name: model.name, mapping, mode };
}

/** One action of a setup on its raw channel, in the database's own stick mode. */
export interface SetupChannel { action: InputName; channel: number; sign?: -1; hat?: 'x' | 'y'; rest: number }

/**
 * A setup's actions on their channels, for a layout. A control split over two inputs (two
 * buttons for yaw) keeps its positive way only, as a layout maps one input per action; those
 * are counted in split.
 */
export function channelsFromProfile(p: ControllerProfile): { list: SetupChannel[]; split: InputName[] } {
  const from = p.mode ?? 2;
  const mapping = from === ACTION_MODE ? p.mapping ?? {} : remapMode(p.mapping ?? {}, from, ACTION_MODE);
  const list: SetupChannel[] = [];
  const split: InputName[] = [];
  for (const [name, b] of Object.entries(mapping) as [InputName, NonNullable<(typeof mapping)[InputName]>][]) {
    if (!b) continue;
    if (b.opposite) split.push(name);
    list.push({ action: name, channel: b.channel, ...(b.sign === -1 && { sign: -1 as const }), ...(b.hat && { hat: b.hat }), rest: b.rest });
  }
  return { list: list.sort((a, b) => a.channel - b.channel), split };
}
