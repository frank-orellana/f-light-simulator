// Buildings made from public footprint data (geodata's build-place writes them as rows,
// in the map's buildings.json): turned into the map's solid structures.
import type { FieldMap, Structure } from './map.ts';

export type BuildingKind = 'house' | 'hangar' | 'building';

/**
 * One building: centre x, z (m east and north of the map's origin), width and length (m;
 * the ridge runs along the length), heading (rad), eave height, ridge height (0: flat), kind.
 */
export type BuildingRow = [number, number, number, number, number, number, number, BuildingKind];

export const fromRows = (rows: readonly BuildingRow[]): Structure[] =>
  rows.map(([x, z, width, length, heading, top, ridge, kind]) => ({
    kind, x, z, width, length, heading, top, surface: 'concrete',
    ...(ridge > top ? { ridge } : {}),
  }));

/** The map with these buildings added (its buildingsFile, once loaded). */
export const withBuildings = (map: FieldMap, rows: readonly BuildingRow[]): FieldMap =>
  (rows.length ? { ...map, structures: [...map.structures, ...fromRows(rows)] } : map);
