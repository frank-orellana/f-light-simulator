// The race area (RACING.md, "The race area"; DECISIONS.md, Maps and content, "Races have a
// limited world"): everything within the track's race radius of its race line, measured flat, so
// the edge is a wall at any height. The fly area polygon lies inside it; leaving the polygon
// starts the countdown, whose length has a default per kind of aircraft.
import type { SpotKind } from '../aircraft.ts';
import type { Vec3 } from '../math.ts';
import type { RaceTrack } from './track.ts';

/** The race radius a track may set, m. */
export const RACE_RADIUS_MIN = 25;
export const RACE_RADIUS_MAX = 500;
/** The longest countdown a track may set, s. */
export const OUTSIDE_COUNTDOWN_MAX = 120;

/**
 * Seconds outside the fly area before the pilot restarts, per kind of aircraft: starting values
 * (Frank, 2026-12-23), to tune after flying the town karting race and the Marshfield pylons.
 */
export const OUTSIDE_COUNTDOWN: Readonly<Record<SpotKind, number>> = {
  drone: 5,
  rcHelicopter: 10,
  rcAirplane: 15,
  helicopter: 30,
  airplane: 45,
};

/** The countdown for this kind of aircraft on this track: the track's own, else the kind's. */
export const outsideCountdown = (track: Pick<RaceTrack, 'outsideCountdown'>, kind: SpotKind): number =>
  track.outsideCountdown ?? OUTSIDE_COUNTDOWN[kind];

/** A point on the ground, x and z, m. */
export type Flat = readonly [number, number];

export interface RaceArea {
  /** The race radius, m. */
  radius: number;
  /** The race line seen from above: x and z of each point. */
  line: readonly Flat[];
  /** The box round the area, m: nothing past it is in. */
  minX: number; maxX: number; minZ: number; maxZ: number;
}

/**
 * The race area round a race line (TrackCheck.path: the start, then each gate's middle) and a
 * race radius, m. Throws on an empty line or a radius out of range.
 */
export function raceArea(line: readonly Vec3[], radius: number): RaceArea {
  if (!line.length) throw new Error('race area: no race line');
  if (!(radius >= RACE_RADIUS_MIN && radius <= RACE_RADIUS_MAX)) {
    throw new Error(`race area: radius ${radius} m, not ${RACE_RADIUS_MIN} to ${RACE_RADIUS_MAX}`);
  }
  const flat = line.map((p): Flat => [p[0], p[2]]);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of flat) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  return { radius, line: flat, minX: minX - radius, maxX: maxX + radius, minZ: minZ - radius, maxZ: maxZ + radius };
}

/** Flat distance from (x, z) to a segment, m. */
function toSegment(x: number, z: number, a: Flat, b: Flat): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const length2 = dx * dx + dz * dz;
  const t = length2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / length2)) : 0;
  const ex = a[0] + dx * t - x, ez = a[1] + dz * t - z;
  return Math.sqrt(ex * ex + ez * ez);
}

/** Flat distance from (x, z) to the race line, m. */
export function distanceToRaceLine(area: RaceArea, x: number, z: number): number {
  const { line } = area;
  if (line.length === 1) return toSegment(x, z, line[0], line[0]);
  let least = Infinity;
  for (let k = 1; k < line.length; k++) least = Math.min(least, toSegment(x, z, line[k - 1], line[k]));
  return least;
}

/** Whether (x, z) is in the race area, its edge included. */
export function inRaceArea(area: RaceArea, x: number, z: number): boolean {
  if (x < area.minX || x > area.maxX || z < area.minZ || z > area.maxZ) return false;
  return distanceToRaceLine(area, x, z) <= area.radius;
}

/** Whether (x, z) is inside a polygon of x, z points (even-odd rule; on the edge counts as in). */
export function inPolygon(polygon: readonly Flat[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i], [xj, zj] = polygon[j];
    if (toSegment(x, z, polygon[j], polygon[i]) < 1e-9) return true;
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether segments ab and cd cross (touching ends count). */
export function segmentsCross(a: Flat, b: Flat, c: Flat, d: Flat): boolean {
  const side = (p: Flat, q: Flat, r: Flat) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  const on = (p: Flat, q: Flat, r: Flat) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0])
    && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  const d1 = side(c, d, a), d2 = side(c, d, b), d3 = side(a, b, c), d4 = side(a, b, d);
  if (d1 !== d2 && d3 !== d4 && d1 && d2 && d3 && d4) return true;
  return (!d1 && on(c, d, a)) || (!d2 && on(c, d, b)) || (!d3 && on(a, b, c)) || (!d4 && on(a, b, d));
}

/** Whether a polygon's edges cross each other (other than neighbours at their shared corner). */
export function polygonCrossesItself(polygon: readonly Flat[]): boolean {
  const n = polygon.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(polygon[i], polygon[(i + 1) % n], polygon[j], polygon[(j + 1) % n])) return true;
    }
  }
  return false;
}
