// Buildings made from public footprint data (f-light-geodata's build-place writes them as rows,
// copied into src/data/<map>-buildings.json): turned into the map's solid structures.
import type { Structure } from './map.ts';

/**
 * One building: centre x, z (m east and north of the map's origin), width and length (m;
 * the ridge runs along the length), heading (rad), eave height, ridge height (0: flat), kind.
 */
export type BuildingRow = [number, number, number, number, number, number, number, 'house' | 'hangar' | 'building'];

export const fromRows = (rows: readonly BuildingRow[]): Structure[] =>
  rows.map(([x, z, width, length, heading, top, ridge, kind]) => ({
    kind, x, z, width, length, heading, top, surface: 'concrete',
    ...(ridge > top ? { ridge } : {}),
  }));
