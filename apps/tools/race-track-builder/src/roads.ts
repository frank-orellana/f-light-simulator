import { findProp, parseMapObjects, OBJECTS_VERSION, type RoadPiece, type RoadPoint } from '@f-light/core/props';
import type { Vec3 } from '@f-light/core/math';
import type { RaceTrack } from '@f-light/core/race/track';

type GroundAt = (x: number, z: number) => number;

/** The road kinds of the catalogue, in the order offered. */
export const ROAD_KINDS = ['kartTrack', 'pitLane', 'footpath'] as const;
export type RoadKind = (typeof ROAD_KINDS)[number];
/** A new road's surface above the ground, m: clear of the grass. */
const LIFT = 0.08;
/** A new road's length, and how far Insert after goes on past an open end, m. */
const STRETCH = 15;
/** A road point this near the ground, m, follows it when moved across. */
const NEAR_GROUND = 0.5;

const mm = (v: number) => Math.round(v * 1000) / 1000 + 0; // + 0: no -0

/** A road point as the builder picks it: the road's (display) id and the point's index. */
export const pointId = (road: string, index: number) => `${road}#${index}`;
export function findPoint(track: RaceTrack, id: string) {
  const cut = id.lastIndexOf('#');
  const road = track.scenery?.roads.find(r => r.id === id.slice(0, cut));
  const index = Number(id.slice(cut + 1));
  const point = road?.points[index];
  return road && point && { road, index, point };
}

export function width(road: RoadPiece, point: RoadPoint) {
  return point.width ?? road.width ?? findProp(road.kind)?.road?.width ?? 1;
}

/**
 * Insert halfway along a segment, including the closing segment of a loop. After the last
 * point of an open road: straight on from it, at the same height over the ground if it is
 * near the ground, level if it is a deck.
 */
export function insertPoint(road: RoadPiece, i: number, groundAt: GroundAt = () => 0) {
  const a = road.points[i], b = road.points[i + 1] ?? (road.closed ? road.points[0] : undefined);
  const [x, y, z] = a.position;
  const points = road.points.slice();
  if (!b) {
    const [px, , pz] = road.points[i - 1].position;
    const run = Math.hypot(x - px, z - pz) || 1;
    const position = slide(a.position, x + (x - px) / run * STRETCH, z + (z - pz) / run * STRETCH, groundAt);
    return [...points, { ...a, position }];
  }
  points.splice(i + 1, 0, {
    position: [(x + b.position[0]) / 2, (y + b.position[1]) / 2, (z + b.position[2]) / 2],
    bank: ((a.bank ?? 0) + (b.bank ?? 0)) / 2,
    ...(a.width || b.width ? { width: (width(road, a) + width(road, b)) / 2 } : {}),
  });
  return points;
}

/** A road point moved across to x, z: near the ground it keeps its height over it, else its height. */
export function slide(from: Vec3, x: number, z: number, groundAt: GroundAt): Vec3 {
  const over = from[1] - groundAt(from[0], from[2]);
  return [mm(x), mm(Math.abs(over) < NEAR_GROUND ? groundAt(x, z) + over : from[1]), mm(z)];
}

/** Validate before the renderer or history sees a broken ribbon. */
function checked(track: RaceTrack, road: RoadPiece): RoadPiece {
  return parseMapObjects({ version: OBJECTS_VERSION, map: track.map, objects: [], roads: [road] }).roads[0];
}
function setRoads(track: RaceTrack, roads: RoadPiece[]): RaceTrack {
  const objects = track.scenery?.objects ?? [];
  if (objects.length || roads.length) return { ...track, scenery: { version: OBJECTS_VERSION, map: track.map, objects, roads } };
  const { scenery: _, ...rest } = track;
  return rest;
}

/** Changes a road, of the map or of the race; throws when its shape would be broken. */
export function editRoad(track: RaceTrack, road: RoadPiece, change: Partial<Pick<RoadPiece, 'points' | 'closed'>>) {
  const roads = track.scenery?.roads ?? [];
  if (!roads.includes(road)) throw new Error('road');
  const next = checked(track, { ...road, ...change });
  return setRoads(track, roads.map(r => r === road ? next : r));
}

/**
 * Moves a whole road: turned `turn` rad about `pivot` across the ground, then moved by `delta`. Moved
 * level, its points near the ground follow it and the others keep their height; raised or
 * lowered, all of them are. Throws when that makes it too steep or too sharp.
 */
export function moveRoad(track: RaceTrack, road: RoadPiece, delta: Vec3, turn: number, pivot: Vec3, groundAt: GroundAt) {
  const cos = Math.cos(turn), sin = Math.sin(turn);
  const level = Math.abs(delta[1]) < 1e-6;
  const points = road.points.map((p): RoadPoint => {
    // Heading 0 is +z, turning towards +x, as in core moveItems.
    const dx = p.position[0] - pivot[0], dz = p.position[2] - pivot[2];
    const x = pivot[0] + dx * cos + dz * sin + delta[0], z = pivot[2] - dx * sin + dz * cos + delta[2];
    return { ...p, position: level ? slide(p.position, x, z, groundAt) : [mm(x), mm(p.position[1] + delta[1]), mm(z)] };
  });
  return editRoad(track, road, { points });
}

/** A short straight road on the ground, its middle at `at`, along heading. */
export function addRoad(track: RaceTrack, kind: RoadKind, permanent: boolean, at: Vec3, heading: number, groundAt: GroundAt) {
  const roads = track.scenery?.roads ?? [];
  const taken = new Set([...roads, ...(track.scenery?.objects ?? [])].map(o => o.id));
  let n = 1;
  while (taken.has(`road-${n}`) || taken.has(`map/road-${n}`)) n++;
  const id = `${permanent ? 'map/' : ''}road-${n}`;
  const points = [-STRETCH / 2, STRETCH / 2].map((d): RoadPoint => {
    const x = at[0] + Math.sin(heading) * d, z = at[2] + Math.cos(heading) * d;
    return { position: [mm(x), mm(groundAt(x, z) + LIFT), mm(z)] };
  });
  return { track: setRoads(track, [...roads, checked(track, { id, kind, points })]), id };
}

export function removeRoad(track: RaceTrack, road: RoadPiece) {
  return setRoads(track, (track.scenery?.roads ?? []).filter(r => r !== road));
}
