// Every map, in the order the start screen lists them: the first is the default.
import type { FieldMap } from './map.ts';
import { MARSHFIELD } from './marshfield.ts';
import { TOWN_AIRFIELD } from './town.ts';

export const MAPS: readonly FieldMap[] = [MARSHFIELD, TOWN_AIRFIELD];
export type MapId = 'marshfield' | 'town';

/** The map with this id, or the default one. */
export const findMap = (id: string | undefined): FieldMap => MAPS.find((m) => m.id === id) ?? MAPS[0];
