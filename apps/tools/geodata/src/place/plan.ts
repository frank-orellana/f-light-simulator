// Where a place's runways lie in its local frame, and what follows from them alone: the ground to
// level, the spawn, the ground view's flying area. Shared by the builder (buildPlace.ts) and the
// UI (poi.ts), so what the map previews is what a build writes.
import type { PlaceFlyingArea, PlacePoi, Vec3 } from './manifest.ts';
import type { OnRunway, PlaceRecipe, RunwayAxes } from './recipes.ts';
import { geoToLocal, PERIMETER, type GeoPoint } from './simCore.ts';

export interface RunwayWithEnds { id: string; ends: { id: string; lat: number | null; lon: number | null }[] }

const mm = (v: number) => Math.round(v * 1000) / 1000;

/** Each runway with both ends located, in the place's axes (ends in the order the id names them). */
export function runwayAxes(origin: GeoPoint, runways: readonly RunwayWithEnds[]): RunwayAxes[] {
  return runways.flatMap((r) => {
    const [a, b] = r.id.split('/').map((id) => r.ends.find((e) => e.id === id));
    if (!a?.lat || !a.lon || !b?.lat || !b.lon) return [];
    const [ax, az] = geoToLocal(origin, a.lat, a.lon), [bx, bz] = geoToLocal(origin, b.lat, b.lon);
    const centre: [number, number] = [(ax + bx) / 2, (az + bz) / 2];
    const heading = Math.atan2(bx - ax, bz - az);
    const sin = Math.sin(heading), cos = Math.cos(heading);
    return [{
      id: r.id, centre, heading, length: Math.hypot(bx - ax, bz - az),
      axes: (x: number, z: number) => {
        const dx = x - centre[0], dz = z - centre[1];
        return { along: dx * sin + dz * cos, across: dx * cos - dz * sin };
      },
    }];
  });
}

/** The airport, levelled out to just past its runways' ends. */
export function flattenFor(name: string, axes: readonly RunwayAxes[]): PlacePoi[] {
  if (!axes.length) return [];
  const ends = axes.flatMap((r) => [-1, 1].map((s) => [
    r.centre[0] + s * r.length / 2 * Math.sin(r.heading), r.centre[1] + s * r.length / 2 * Math.cos(r.heading),
  ]));
  const xs = ends.map((e) => e[0]), zs = ends.map((e) => e[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const radius = Math.max(...ends.map(([x, z]) => Math.hypot(x - cx, z - cz))) + 100;
  return [{ name, x: mm(cx), z: mm(cz), radius: mm(radius), flatten: 0, blend: 300 }];
}

export const longestOf = (axes: readonly RunwayAxes[]): RunwayAxes | undefined =>
  [...axes].sort((a, b) => b.length - a.length)[0];

/** Near the first end of the longest runway, the pilot beside it: for airports without a recipe. */
export function defaultSpawn(longest: RunwayAxes): PlaceRecipe['spawn'] {
  const along = -Math.max(0, longest.length / 2 - Math.min(120, longest.length * 0.2));
  return {
    runway: longest.id,
    start: { along: Math.round(along), across: 0 },
    pilot: { along: Math.round(along - 15), across: -30, height: 1.7 },
  };
}

/** A recipe's spawn on its runway, as the manifest has it. */
export function spawnOn(runway: RunwayAxes, spawn: PlaceRecipe['spawn']): { start: Vec3; startHeading_deg: number; pilot: Vec3 } {
  const { centre, heading } = runway;
  const sin = Math.sin(heading), cos = Math.cos(heading);
  const at = ({ along, across }: OnRunway, y: number): Vec3 =>
    [mm(centre[0] + along * sin + across * cos), y, mm(centre[1] + along * cos - across * sin)];
  return {
    start: at(spawn.start, 0),
    startHeading_deg: mm(heading * 180 / Math.PI),
    pilot: at(spawn.pilot, spawn.pilot.height),
  };
}

/** The ground view's flying area when the manifest names none: around the pilot (core place.ts). */
export const defaultFlyingArea = (pilot: readonly number[]): PlaceFlyingArea =>
  ({ x: Math.round(pilot[0]), z: Math.round(pilot[2]), half_m: PERIMETER.ground });

/** The least and most half side, m: past PERIMETER.following the game stops at the scenery's edge. */
export const FLYING_AREA_HALF = { min: 200, max: PERIMETER.following };

/** Checks an edited area; returns it rounded, or why not. The start and the pilot must be inside. */
export function checkFlyingArea(
  area: { x?: unknown; z?: unknown; half_m?: unknown },
  spawn: { start: readonly number[]; pilot: readonly number[] },
): { area: PlaceFlyingArea } | { error: string } {
  const { x, z, half_m: half } = area;
  if (typeof x !== 'number' || typeof z !== 'number' || typeof half !== 'number' || ![x, z, half].every(Number.isFinite)) {
    return { error: 'The flying area needs numbers x, z and half_m.' };
  }
  if (half < FLYING_AREA_HALF.min || half > FLYING_AREA_HALF.max) {
    return { error: `The flying area's half side must be ${FLYING_AREA_HALF.min} to ${FLYING_AREA_HALF.max} m.` };
  }
  const out = { x: Math.round(x), z: Math.round(z), half_m: Math.round(half) };
  for (const [name, p] of [['aircraft start', spawn.start], ['pilot', spawn.pilot]] as const) {
    if (Math.max(Math.abs(p[0] - out.x), Math.abs(p[2] - out.z)) > out.half_m) {
      return { error: `The ${name} is outside the flying area.` };
    }
  }
  return { area: out };
}
