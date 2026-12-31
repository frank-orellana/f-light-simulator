// What the buildings of an airport look like: the paints of their walls and roofs, by name, and the
// hangars' doors. A place's own buildings may have paints in its file (buildings.ts); others get theirs by lot.
import type { Structure } from './map.ts';

export type Colour = readonly [red: number, green: number, blue: number];

/** Walls of small airports: sheet metal and boards. */
export const WALL_PAINTS = {
  white: [0.87, 0.87, 0.85], cream: [0.86, 0.81, 0.68], blue: [0.6, 0.71, 0.81], green: [0.45, 0.57, 0.48],
  red: [0.54, 0.26, 0.21], grey: [0.66, 0.68, 0.7], tan: [0.73, 0.64, 0.51],
} as const satisfies Record<string, Colour>;
export type WallPaint = keyof typeof WALL_PAINTS;

/** Roofs: sheet metal, then shingles. Also what a roof on a photo is compared with (geodata). */
export const ROOF_PAINTS = {
  white: [0.85, 0.86, 0.86], silver: [0.68, 0.7, 0.72], grey: [0.52, 0.54, 0.55], tan: [0.68, 0.61, 0.5], green: [0.27, 0.39, 0.32],
  blue: [0.33, 0.45, 0.58], red: [0.5, 0.25, 0.2], rust: [0.58, 0.44, 0.34],
  charcoal: [0.25, 0.25, 0.27], brown: [0.36, 0.3, 0.26],
} as const satisfies Record<string, Colour>;
export type RoofPaint = keyof typeof ROOF_PAINTS;

/** The doors on walls of each paint: another shade, as they mostly are. */
export const DOOR_PAINTS: Record<WallPaint, Colour> = {
  white: [0.36, 0.45, 0.56], cream: [0.45, 0.33, 0.25], blue: [0.88, 0.89, 0.89], green: [0.84, 0.83, 0.76],
  red: [0.85, 0.83, 0.79], grey: [0.9, 0.9, 0.89], tan: [0.4, 0.31, 0.25],
};

/** The walls that go with a roof: the first are the commonest. */
const WITH: Record<RoofPaint, readonly WallPaint[]> = {
  white: ['white', 'blue', 'cream', 'green', 'red', 'grey', 'tan'], silver: ['white', 'grey', 'cream', 'blue', 'red', 'green'],
  grey: ['white', 'cream', 'grey', 'blue', 'red', 'green'], tan: ['cream', 'tan', 'white'], green: ['white', 'cream', 'green', 'tan'],
  blue: ['white', 'grey', 'blue'], red: ['white', 'cream', 'grey', 'red'], rust: ['cream', 'grey', 'white', 'red'],
  charcoal: ['white', 'grey', 'cream', 'red', 'blue'], brown: ['cream', 'tan', 'white', 'red'],
};
/** A roof nobody has seen: bare metal and white mostly, one in four or so painted. */
const METAL: readonly RoofPaint[] = ['white', 'white', 'silver', 'silver', 'silver', 'silver', 'grey', 'grey', 'grey', 'tan', 'green', 'blue', 'red'];

/** A building's paints by lot (0..1): those of its walls go with its roof, where that is known. */
export function paintsFor(lot: number, cover: RoofPaint = METAL[Math.floor(lot * METAL.length)]): { walls: WallPaint; cover: RoofPaint } {
  const walls = WITH[cover], again = lot * 97.31 % 1; // not the same lot twice, or a roof always had the same walls
  return { walls: walls[Math.floor(again * again * walls.length)], cover };
}

/** A side of a building: 0 its +z end, 1 its +x side, 2 its -z end, 3 its -x side, in its own axes. */
export type Side = 0 | 1 | 2 | 3;

/** A door in a wall, standing on the ground: how far its middle is from the wall's, towards +x or +z, its width and height, m. */
export interface Door { side: Side; along: number; width: number; height: number }

/** A long building as wide as this is two rows of aeroplanes, back to back: it opens on both sides. */
const TWO_ROWS = 14;
/** The room for one aeroplane in a row of T-hangars, m. */
const BAY = 13;

/** The doors of a hangar that opens on this side. A long narrow one is a row of small hangars, with a door each. */
export function doorsOn(hangar: Structure, side: Side): Door[] {
  const { width, length } = hangar, eaves = hangar.top - (hangar.ground ?? 0);
  const long = Math.max(width, length), deep = Math.min(width, length), end = side % 2 === 0;
  if (long > 35 && long > 2.6 * deep) {
    const sides: Side[] = length > width ? (deep > TWO_ROWS ? [1, 3] : [side === 3 ? 3 : 1]) : deep > TWO_ROWS ? [0, 2] : [side === 2 ? 2 : 0];
    const doors = Math.round(long / BAY), bay = long / doors;
    return sides.flatMap((s) => Array.from({ length: doors }, (_, i) => ({ side: s, along: (i + 0.5) * bay - long / 2, width: 0.86 * bay, height: Math.min(0.8 * eaves, 4) })));
  }
  return [{ side, along: 0, width: Math.min(0.78 * (end ? width : length), 24), height: Math.min(0.82 * eaves, 6.5) }];
}

/** How far before a wall another building leaves no room for a door, m. */
const ROOM = 6;

/** Whether a point is on a structure's footprint. */
function on(s: Structure, x: number, z: number) {
  const h = s.heading ?? 0, sin = Math.sin(h), cos = Math.cos(h), dx = x - s.x, dz = z - s.z;
  return Math.abs(dx * cos - dz * sin) < s.width / 2 && Math.abs(dx * sin + dz * cos) < s.length / 2;
}

/**
 * Which side of a building faces the nearest of these paved areas, one it stands on aside; the other
 * side where another of `beside` stands close before that one.
 */
export function facing(building: Structure, paved: readonly Structure[], beside: readonly Structure[] = []): Side {
  const side = nearest(building, paved), h = building.heading ?? 0;
  const blocked = (s: Side) => {
    const out = (s < 2 ? 1 : -1) * ((s % 2 ? building.width : building.length) / 2 + ROOM), angle = s % 2 ? h + Math.PI / 2 : h;
    const x = building.x + out * Math.sin(angle), z = building.z + out * Math.cos(angle);
    return beside.some((b) => b !== building && on(b, x, z));
  };
  const other = (side + 2) % 4 as Side;
  return blocked(side) && !blocked(other) ? other : side;
}

function nearest(building: Structure, paved: readonly Structure[]): Side {
  let best = Infinity, toX = 0, toZ = 0;
  const around = paved.filter((p) => !on(p, building.x, building.z));
  for (const p of around.length ? around : paved) {
    // The nearest point of p's footprint: in p's own axes, clamped to its sides.
    const h = p.heading ?? 0, sin = Math.sin(h), cos = Math.cos(h);
    const dx = building.x - p.x, dz = building.z - p.z;
    const along = Math.max(-p.length / 2, Math.min(p.length / 2, dx * sin + dz * cos));
    const across = Math.max(-p.width / 2, Math.min(p.width / 2, dx * cos - dz * sin));
    const nx = p.x + along * sin + across * cos, nz = p.z + along * cos - across * sin;
    const d = Math.hypot(nx - building.x, nz - building.z);
    if (d < best) { best = d; toX = nx - building.x; toZ = nz - building.z; }
  }
  const h = building.heading ?? 0, x = toX * Math.cos(h) - toZ * Math.sin(h), z = toX * Math.sin(h) + toZ * Math.cos(h);
  return Math.abs(z) > Math.abs(x) ? (z > 0 ? 0 : 2) : x < 0 ? 3 : 1;
}
