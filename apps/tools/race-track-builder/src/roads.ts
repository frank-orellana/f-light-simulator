import { findProp, parseMapObjects, OBJECTS_VERSION, type RoadPiece, type RoadPoint } from '@f-light/core/props';
import type { RaceTrack } from '@f-light/core/race/track';
import { onMap } from './scopes.ts';

export function width(road: RoadPiece, point: RoadPoint) {
  return point.width ?? road.width ?? findProp(road.kind)?.road?.width ?? 1;
}

/** Insert halfway along a segment, including the closing segment of a loop. */
export function insertPoint(road: RoadPiece, i: number) {
  const a = road.points[i], b = road.points[i + 1] ?? (road.closed ? road.points[0] : undefined);
  if (!b) return road.points;
  const [x, y, z] = a.position;
  const points = road.points.slice();
  points.splice(i + 1, 0, {
    position: [(x + b.position[0]) / 2, (y + b.position[1]) / 2, (z + b.position[2]) / 2],
    bank: ((a.bank ?? 0) + (b.bank ?? 0)) / 2,
    ...(a.width || b.width ? { width: (width(road, a) + width(road, b)) / 2 } : {}),
  });
  return points;
}

/** Validate before the renderer or history sees a broken ribbon. */
export function editRoad(track: RaceTrack, road: RoadPiece, points: RoadPoint[]) {
  const layer = track.scenery;
  if (!layer || !onMap(road.id) || !layer.roads.includes(road)) throw new Error('road');
  const [next] = parseMapObjects({
    version: OBJECTS_VERSION, map: track.map, objects: [], roads: [{ ...road, points }],
  }).roads;
  return { ...track, scenery: { ...layer, roads: layer.roads.map(r => r === road ? next : r) } };
}
