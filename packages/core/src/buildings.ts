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

/**
 * Whether a point (m east, north) falls on one of the buildings, or within `margin` m of its
 * walls: for keeping trees out of them. Buildings are found through 50 m cells, so a place
 * with thousands of them stays quick to ask.
 */
export function buildingCover(rows: readonly BuildingRow[], margin = 1): (x: number, z: number) => boolean {
  const CELL = 50;
  const cells = new Map<string, BuildingRow[]>();
  for (const row of rows) {
    const [x, z, width, length] = row;
    const r = Math.hypot(width, length) / 2 + margin;
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
        const key = `${cx},${cz}`;
        const list = cells.get(key);
        if (list) list.push(row); else cells.set(key, [row]);
      }
    }
  }
  return (px, pz) => {
    for (const [x, z, width, length, heading] of cells.get(`${Math.floor(px / CELL)},${Math.floor(pz / CELL)}`) ?? []) {
      const dx = px - x, dz = pz - z, sin = Math.sin(heading), cos = Math.cos(heading);
      // The length runs along the heading (from +z towards +x), the width across it.
      if (Math.abs(dx * sin + dz * cos) <= length / 2 + margin && Math.abs(dx * cos - dz * sin) <= width / 2 + margin) {
        return true;
      }
    }
    return false;
  };
}
