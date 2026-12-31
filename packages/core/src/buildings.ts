// Buildings made from public footprint data (geodata's build-place writes them as rows,
// in the map's buildings.json): turned into the map's solid structures.
import { doorsOn, facing, type RoofPaint, type WallPaint } from './hangars.ts';
import type { FieldMap, Structure } from './map.ts';
import type { RemovedBuilding } from './props.ts';
import type { RoofShape } from './roofs.ts';

export const BUILDING_KINDS = ['house', 'hangar', 'building'] as const;
export type BuildingKind = (typeof BUILDING_KINDS)[number];
export const isBuildingKind = (kind: unknown): kind is BuildingKind => BUILDING_KINDS.some((k) => k === kind);

/**
 * One building: centre x, z (m east and north of the map's origin), width and length (m;
 * the ridge runs along the length), heading (rad), eave height, ridge height (0: flat), kind;
 * then 1 for another part of the building before it (an L's second wing), else 0 or nothing; then
 * what is known of its looks, for the few that were measured (geodata, airportRoofs.ts).
 */
export type BuildingRow = [number, number, number, number, number, number, number, BuildingKind, (0 | 1)?, BuildingLook?];
/** roof: its shape, where that is not flat or two slopes; the paints of its walls and roof. */
export interface BuildingLook { roof?: RoofShape; walls?: WallPaint; cover?: RoofPaint }

export const fromRows = (rows: readonly BuildingRow[]): Structure[] =>
  rows.map(([x, z, width, length, heading, top, ridge, kind, joined, look]) => ({
    kind, x, z, width, length, heading, top, surface: 'concrete',
    ...(ridge > top ? { ridge } : {}),
    ...(joined ? { joined: true } : {}),
    ...look,
  }));

/** The map with doors on its hangars that have none: they open on the side that faces the nearest runway, taxiway or apron. */
export function withDoors(map: FieldMap): FieldMap {
  const paved = map.structures.filter((s) => s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron');
  if (!paved.length) return map;
  const beside = map.structures.filter((s) => s.kind === 'hangar');
  return { ...map, structures: map.structures.map((s) => (s.kind === 'hangar' && !s.doors ? { ...s, doors: doorsOn(s, facing(s, paved, beside)) } : s)) };
}

/** The map with these buildings added (its buildingsFile, once loaded). */
export function withBuildings(map: FieldMap, rows: readonly BuildingRow[]): FieldMap {
  if (!rows.length) return map;
  return withDoors({ ...map, structures: [...map.structures, ...fromRows(rows)] });
}

/** The building whose footprint is over a point, taken away or not (its place in the list); the nearest middle of several. */
export function buildingAt(structures: readonly Structure[], x: number, z: number): number | undefined {
  let found: number | undefined, best = Infinity;
  structures.forEach((s, i) => {
    const dx = x - s.x, dz = z - s.z, away = Math.hypot(dx, dz);
    if (away >= best || !isBuildingKind(s.kind)) return;
    const sin = Math.sin(s.heading ?? 0), cos = Math.cos(s.heading ?? 0);
    if (Math.abs(dx * sin + dz * cos) > s.length / 2 || Math.abs(dx * cos - dz * sin) > s.width / 2) return;
    found = i;
    best = away;
  });
  return found;
}

/** The last result for each list: the same one back for the same buildings, so that a new flight builds nothing again. */
const taken = new WeakMap<readonly Structure[], { key: string; structures: Structure[] }>();

/** The structures with these buildings marked as taken away (Structure.removed), every part of each. */
export function takeAway(structures: Structure[], removed: readonly RemovedBuilding[] = []): Structure[] {
  if (!removed.length) return structures;
  const key = removed.map(({ position: [x, , z] }) => `${x},${z}`).join(' ');
  let known = taken.get(structures);
  if (known?.key !== key) {
    const gone = new Set<number>();
    for (const { position: [x, , z] } of removed) {
      let i = buildingAt(structures, x, z);
      if (i === undefined) continue;
      while (structures[i].joined) i--;
      do gone.add(i++); while (structures[i]?.joined);
    }
    known = { key, structures: structures.map((s, i) => (gone.has(i) ? { ...s, removed: true } : s)) };
    taken.set(structures, known);
  }
  return known.structures;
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
