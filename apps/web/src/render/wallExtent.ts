// How far down and up the haze wall round the flying area (boundary.ts) goes, by the ground along it.
import type { Area } from '@f-light/core/map';

/** The wall's height over the highest ground along it, m, and at most over the origin's: more would cost phones pixels. */
const HEIGHT = 800;
/** Over this much of it, up to the top, it fades out. */
export const FADE = 480;
/** The ground is looked at in so many places along each side, this many of them a frame. */
const PLACES = 64, A_FRAME = 4;
/** From this far inside the area's edge the far haze fades, to nothing at the edge, m: the warning grid is there by then. */
const AT_EDGE = 100;
/** The wall goes this far under the lowest of them, m, and this part of their range: between two it may be lower. */
const UNDER = 10, UNDER_PART = 0.1;

/**
 * How much of the far haze an eye at x, z sees, 0 to 1. It is what lies beyond the edge as seen from inside: from outside, however
 * near, the wall would be a pale block with upright edges in the sky and over the houses.
 */
export function hazeSeenFrom({ x0, x1, z0, z1 }: Area, x: number, z: number) {
  const inside = Math.min(x - x0, x1 - x, z - z0, z1 - z);
  return Math.min(1, Math.max(0, inside / AT_EDGE));
}

/**
 * How far down and up the wall goes: from under the lowest ground along the area's edge, so that no lower edge shows.
 * All of the ground is looked at for another area, and then a few places a frame: its tiles come later.
 */
export function createWallExtent() {
  let of: Area | undefined, next = 0, lowest = 0, highest = 0;
  const extent = { floor: 0, top: HEIGHT };
  function look({ x0, x1, z0, z1 }: Area, ground: (x: number, z: number) => number) {
    const along = (next % PLACES) / PLACES, side = Math.floor(next / PLACES);
    const x = side === 0 ? x0 + (x1 - x0) * along : side === 1 ? x1 : side === 2 ? x1 - (x1 - x0) * along : x0;
    const z = side === 0 ? z0 : side === 1 ? z0 + (z1 - z0) * along : side === 2 ? z1 : z1 - (z1 - z0) * along;
    const y = ground(x, z);
    if (next === 0) lowest = highest = y;
    else {
      lowest = Math.min(lowest, y);
      highest = Math.max(highest, y);
    }
    next = (next + 1) % (PLACES * 4);
    if (next > 0) return;
    extent.floor = lowest - UNDER - (highest - lowest) * UNDER_PART;
    extent.top = Math.max(Math.min(HEIGHT, highest + HEIGHT), extent.floor + FADE);
  }
  return (area: Area, ground: (x: number, z: number) => number): Readonly<typeof extent> => {
    if (area !== of) next = 0;
    for (let n = area === of ? A_FRAME : PLACES * 4; n > 0; n--) look(area, ground);
    of = area;
    return extent;
  };
}
