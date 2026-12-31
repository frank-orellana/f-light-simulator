// The colours of a building of a map: those its place has for it, a hangar's by lot, and the usual ones
// of its kind of walls. For the map's own (field.ts) and those drawn with the world's (worldBuildings.ts).
import { DOOR_PAINTS, paintsFor, ROOF_PAINTS, WALL_PAINTS, type Colour, type RoofPaint, type WallPaint } from '@f-light/core/hangars';
import type { Structure } from '@f-light/core/map';
import { facadeOf, lotAt, wallColour, type Facade } from './facades';

/** Repeatable 0..1 from a number, for colours that stay put. */
export const pick = (n: number) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };
const ROOFS: readonly Colour[] = [[0.25, 0.25, 0.27], [0.36, 0.3, 0.26], [0.18, 0.18, 0.2], [0.42, 0.42, 0.42]];

interface Painted {
  kind: 'house' | 'building' | 'hangar';
  /** The whole building's height and the ground all its parts cover. */
  tall: number; area: number; flat: boolean;
  walls?: WallPaint; cover?: RoofPaint;
  doors?: readonly unknown[];
}

/** The building of a map's list whose first part is the i-th: the number its colours go by, the ground all its parts cover and the highest's height. */
export function wholeAt(structures: readonly Structure[], i: number): { n: number; area: number; tall: number } {
  let area = 0, tall = 0;
  for (let j = i; j < structures.length && (j === i || structures[j].joined); j++) {
    area += structures[j].width * structures[j].length;
    tall = Math.max(tall, structures[j].top - (structures[j].ground ?? 0));
  }
  return { n: structures[i] ? lotAt(structures[i].x, structures[i].z) : 0, area, tall };
}

/** What the walls, the roof and the doors look like; n: the building's number, lot: that of its walls (facades.ts, wallLot). flatRoof: the usual shade of a flat roof. */
export function paintOf(b: Painted, n: number, lot: number, flatRoof: Colour): { facade: Facade; wall: Colour; roof: Colour; door: Colour } {
  if (b.kind !== 'hangar' && !b.walls) {
    const facade = facadeOf(b, pick(lot + 0.25)), roof = b.cover ? ROOF_PAINTS[b.cover] : b.flat ? flatRoof : ROOFS[Math.floor(pick(n + 0.5) * ROOFS.length)];
    return { facade, wall: wallColour(facade, pick(lot)), roof, door: roof };
  }
  const { walls, cover } = { ...paintsFor(pick(lot), b.cover), ...(b.walls && { walls: b.walls }) };
  // Painted, it is an airport's: of boards or sheet metal, not of brick or glass.
  // A row of hangars has doors where another has windows.
  return { facade: b.kind !== 'hangar' ? 'boards' : (b.doors?.length ?? 0) > 1 ? 'plain' : 'hall', wall: WALL_PAINTS[walls], roof: ROOF_PAINTS[cover], door: DOOR_PAINTS[walls] };
}
