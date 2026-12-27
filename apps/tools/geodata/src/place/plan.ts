// Where a place's runways lie in its local frame, and what follows from them alone: the ground to
// level, each kind's start spot, the ground view's flying area. Shared by the builder (buildPlace.ts) and the
// UI (poi.ts), so what the map previews is what a build writes.
import type { PlaceFlyingArea, PlacePoi, PlaceSpot, Vec3 } from './manifest.ts';
import type { RunwayAxes } from './recipes.ts';
import type { SharpArea } from './sharpAreas.ts';
import { spotSource, type OnRunway, type PlaceSettings, type SpotPlace } from './settings.ts';
import { geoToLocal, PERIMETER, RC_SPOT_KINDS, SPOT_KINDS, type GeoPoint, type SpotKind } from './simCore.ts';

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

/** Photos from this zoom on are for looking at from close by. */
const CLOSE_ZOOM = 17;
/**
 * Where a place without an airport has its finest ground, its shape kept: its packaged areas seen from close by.
 * Each in as many circles along its longer side as it is times as long as wide: one round all of a
 * strip is mostly ground beside it, of which every triangle is drawn for nothing.
 */
export function closeGround(name: string, areas: readonly SharpArea[]): PlacePoi[] {
  return areas.filter((a) => a.bundled && a.zoom >= CLOSE_ZOOM).flatMap(({ shape, points }): PlacePoi[] => {
    if (shape === 'circle') {
      const [[x, z], [rx, rz]] = points;
      return [{ name, x: mm(x), z: mm(z), radius: mm(Math.hypot(rx - x, rz - z)) }];
    }
    const side = (k: 0 | 1) => { const all = points.map((p) => p[k]); return { low: Math.min(...all), size: Math.max(...all) - Math.min(...all) }; };
    const along = side(0).size >= side(1).size ? 0 : 1, across = along ? 0 : 1, { low, size } = side(along);
    const count = Math.ceil(size / side(across).size), length = size / count;
    return Array.from({ length: count }, (_, i) => {
      const from = low + i * length, to = from + length, seen: number[] = [];
      // How far across it reaches between those two: the ends of its sides, cut off there.
      points.forEach((p, k) => {
        const q = points[(k + 1) % points.length], [first, last] = p[along] <= q[along] ? [p, q] : [q, p], run = last[along] - first[along];
        if (first[along] > to || last[along] < from) return;
        for (const at of [Math.max(from, first[along]), Math.min(to, last[along])]) seen.push(run ? first[across] + (last[across] - first[across]) * (at - first[along]) / run : first[across]);
        if (!run) seen.push(last[across]);
      });
      const least = Math.min(...seen), most = Math.max(...seen), middle = (from + to) / 2, beside = (least + most) / 2;
      return { name, x: mm(along ? beside : middle), z: mm(along ? middle : beside), radius: mm(Math.hypot(length, most - least) / 2) };
    });
  });
}

/** One circle round all of them; undefined: there are none. */
export function roundAll(pois: readonly PlacePoi[]): { x: number; z: number; radius: number } | undefined {
  if (!pois.length) return undefined;
  const middle = (k: 'x' | 'z') => mm((Math.min(...pois.map((p) => p[k] - p.radius)) + Math.max(...pois.map((p) => p[k] + p.radius))) / 2);
  const x = middle('x'), z = middle('z');
  return { x, z, radius: mm(Math.max(...pois.map((p) => Math.hypot(p.x - x, p.z - z) + p.radius))) };
}

export const longestOf = (axes: readonly RunwayAxes[]): RunwayAxes | undefined =>
  [...axes].sort((a, b) => b.length - a.length)[0];

/** Near the first end of the longest runway, the RC pilot beside it: an RC airplane's Default. */
export function defaultSpawn(longest: RunwayAxes): Extract<SpotPlace, { runway: string }> {
  const along = -Math.max(0, longest.length / 2 - Math.min(120, longest.length * 0.2));
  return {
    runway: longest.id,
    start: { along: Math.round(along), across: 0 },
    pilot: { along: Math.round(along - 15), across: -30, height: 1.7 },
  };
}

/** On the centre line just past the first end: a full-size airplane's Default, ready to take off. */
export function thresholdSpawn(runway: RunwayAxes): Extract<SpotPlace, { runway: string }> {
  return { runway: runway.id, start: { along: Math.round(-runway.length / 2 + Math.min(30, runway.length * 0.1)), across: 0 } };
}

/** A spot on its runway, as the manifest has it. */
export function spawnOn(runway: RunwayAxes, spot: Extract<SpotPlace, { runway: string }>): PlaceSpot {
  const { centre, heading } = runway;
  const sin = Math.sin(heading), cos = Math.cos(heading);
  const at = ({ along, across }: OnRunway, y: number): Vec3 =>
    [mm(centre[0] + along * sin + across * cos), y, mm(centre[1] + along * cos - across * sin)];
  return {
    start: at(spot.start, 0),
    startHeading_deg: mm(heading * 180 / Math.PI),
    ...(spot.pilot ? { pilot: at(spot.pilot, spot.pilot.height) } : {}),
  };
}

/** Where an RC pilot stands when the spot names none: 15 m behind the start and 30 m to its left. */
export function pilotBeside(spot: PlaceSpot): Vec3 {
  const h = spot.startHeading_deg * Math.PI / 180, sin = Math.sin(h), cos = Math.cos(h);
  return [mm(spot.start[0] - 15 * sin - 30 * cos), 1.7, mm(spot.start[2] - 15 * cos + 30 * sin)];
}

/**
 * Every kind's start spot, as the builder writes them: its setting, Same as another kind, or
 * Default (DEFAULT_SPOT). RC kinds and drones always get a pilot, full-size kinds never.
 * airport: a place with runways; elsewhere Default is the place's point, facing north.
 */
export function resolveSpots(
  spots: PlaceSettings['spots'], axes: readonly RunwayAxes[], airport: boolean,
): Record<SpotKind, PlaceSpot> {
  const longest = longestOf(axes);
  const own = (kind: SpotKind, s: SpotPlace | undefined): PlaceSpot => {
    if (s && !('runway' in s)) {
      return {
        start: [s.start[0], 0, s.start[1]], startHeading_deg: s.heading_deg,
        ...(s.pilot ? { pilot: [s.pilot[0], 1.7, s.pilot[1]] as Vec3 } : {}),
      };
    }
    if (!s && !airport) return { start: [0, 0, 20], startHeading_deg: 0, pilot: [0, 1.7, 0] };
    const want = s ?? (longest && (kind === 'airplane' ? thresholdSpawn(longest) : defaultSpawn(longest)));
    if (!want) throw new Error('no runway with both ends located in FAA NASR or OurAirports');
    const runway = axes.find((r) => r.id === want.runway);
    if (!runway) throw new Error(`spots.${kind}: no runway ${want.runway} with both ends located`);
    return spawnOn(runway, want);
  };
  const out = {} as Record<SpotKind, PlaceSpot>;
  for (const kind of SPOT_KINDS) {
    const from = spotSource(spots, kind);
    const s = spots?.[from];
    let spot = own(from, s && !('same' in s) ? s : undefined);
    if (RC_SPOT_KINDS.includes(kind)) {
      // An RC kind on a full-size kind's spot stands its pilot beside it.
      if (!spot.pilot || !RC_SPOT_KINDS.includes(from)) spot = { ...spot, pilot: pilotBeside(spot) };
    } else if (spot.pilot) {
      spot = { start: spot.start, startHeading_deg: spot.startHeading_deg };
    }
    out[kind] = spot;
  }
  return out;
}

/** The ground view's flying area when the manifest names none: around the pilot (core place.ts). */
export const defaultFlyingArea = (pilot: readonly number[]): PlaceFlyingArea =>
  ({ x: Math.round(pilot[0]), z: Math.round(pilot[2]), half_m: PERIMETER.ground });

/** The least and most half side, m: past PERIMETER.following the game stops at the scenery's edge. */
export const FLYING_AREA_HALF = { min: 200, max: PERIMETER.following };

/** Checks an edited area; returns it rounded, or why not. Every RC kind's start and pilot must be inside. */
export function checkFlyingArea(
  area: { x?: unknown; z?: unknown; half_m?: unknown },
  spots: Partial<Record<SpotKind, PlaceSpot>>,
): { area: PlaceFlyingArea } | { error: string } {
  const { x, z, half_m: half } = area;
  if (typeof x !== 'number' || typeof z !== 'number' || typeof half !== 'number' || ![x, z, half].every(Number.isFinite)) {
    return { error: 'The flying area needs numbers x, z and half_m.' };
  }
  if (half < FLYING_AREA_HALF.min || half > FLYING_AREA_HALF.max) {
    return { error: `The flying area's half side must be ${FLYING_AREA_HALF.min} to ${FLYING_AREA_HALF.max} m.` };
  }
  const out = { x: Math.round(x), z: Math.round(z), half_m: Math.round(half) };
  for (const kind of RC_SPOT_KINDS) {
    const spot = spots[kind];
    for (const [name, p] of [['start', spot?.start], ['pilot', spot?.pilot]] as const) {
      if (p && Math.max(Math.abs(p[0] - out.x), Math.abs(p[2] - out.z)) > out.half_m) {
        return { error: `The ${kind} ${name} is outside the flying area.` };
      }
    }
  }
  return { area: out };
}
