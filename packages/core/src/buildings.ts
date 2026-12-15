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

/**
 * The map with these buildings added (its buildingsFile, once loaded). A hangar's door goes on
 * the long side that faces the nearest runway, taxiway or apron.
 */
export function withBuildings(map: FieldMap, rows: readonly BuildingRow[]): FieldMap {
  if (!rows.length) return map;
  const paved = map.structures.filter((s) => s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron');
  const added = fromRows(rows).map((b) => (b.kind === 'hangar' && paved.length ? { ...b, door: doorSide(b, paved) } : b));
  return { ...map, structures: [...map.structures, ...added] };
}

/** Which long side of a hangar (local x, -1 or 1) faces the nearest of these paved areas. */
export function doorSide(hangar: Structure, paved: readonly Structure[]): number {
  let best = Infinity, toX = 0, toZ = 0;
  for (const p of paved) {
    // The nearest point of p's footprint: in p's own axes, clamped to its sides.
    const h = p.heading ?? 0, sin = Math.sin(h), cos = Math.cos(h);
    const dx = hangar.x - p.x, dz = hangar.z - p.z;
    const along = Math.max(-p.length / 2, Math.min(p.length / 2, dx * sin + dz * cos));
    const across = Math.max(-p.width / 2, Math.min(p.width / 2, dx * cos - dz * sin));
    const nx = p.x + along * sin + across * cos, nz = p.z + along * cos - across * sin;
    const d = Math.hypot(nx - hangar.x, nz - hangar.z);
    if (d < best) { best = d; toX = nx - hangar.x; toZ = nz - hangar.z; }
  }
  const h = hangar.heading ?? 0;
  return toX * Math.cos(h) - toZ * Math.sin(h) < 0 ? -1 : 1;
}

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
