// Share one undo stack and one set of gizmos. Prefix only the in-memory IDs of map
// objects. Escape course IDs in the same namespace. Never persist these display IDs.
import type { RaceTrack } from '@f-light/core/race/track';
import { setScenery } from '@f-light/core/editor/edits';
import type { MapObjects } from '@f-light/core/props';

export const onMap = (id: string) => id.startsWith('map/');
const raceId = (id: string) => /^(map|race)\//.test(id) ? 'race/' + id : id;
export const localId = (id: string) => id.replace(/^(map|race)\//, '');

export function combine(track: RaceTrack, layer: MapObjects): RaceTrack {
  if (track.map !== layer.map) throw new Error('map');
  const objects = [
    ...(track.scenery?.objects ?? []).map(o => ({ ...o, id: raceId(o.id) })),
    ...layer.objects.map(o => ({ ...o, id: 'map/' + o.id })),
  ];
  const roads = [
    ...(track.scenery?.roads ?? []).map(r => ({ ...r, id: raceId(r.id) })),
    ...layer.roads.map(r => ({ ...r, id: 'map/' + r.id })),
  ];
  const removed = [
    ...(track.scenery?.removed ?? []).map(b => ({ ...b, id: raceId(b.id) })),
    ...(layer.removed ?? []).map(b => ({ ...b, id: 'map/' + b.id })),
  ];
  if (!objects.length && !roads.length && !removed.length) return track;
  return setScenery(track, { objects, roads, removed });
}

export function separate(track: RaceTrack, layer: MapObjects) {
  const list = track.scenery?.objects ?? [];
  const objects = (permanent: boolean) => list.filter(o => onMap(o.id) === permanent)
    .map(o => ({ ...o, id: localId(o.id) }));
  const roads = (permanent: boolean) => (track.scenery?.roads ?? []).filter(r => onMap(r.id) === permanent)
    .map(r => ({ ...r, id: localId(r.id) }));
  const removed = (permanent: boolean) => (track.scenery?.removed ?? []).filter(b => onMap(b.id) === permanent)
    .map(b => ({ ...b, id: localId(b.id) }));
  const course = setScenery(track, { objects: objects(false), roads: roads(false), removed: removed(false) });
  const scenery: MapObjects = { ...layer, objects: objects(true), roads: roads(true), removed: removed(true) };
  if (!scenery.removed!.length) delete scenery.removed;
  return { course, scenery };
}

/**
 * Moves objects and roads (their ids) to the map or to the race. renamed: their new ids. An id
 * the map's saved layer has for something else is not used again, so that the server still
 * sees what left and what came (trackFiles.ts, a transfer).
 */
export function changeScope(track: RaceTrack, ids: string[], permanent: boolean, layer: MapObjects) {
  const scenery = track.scenery!;
  const taken = new Set([...scenery.objects, ...scenery.roads, ...(scenery.removed ?? [])].map(o => o.id));
  const inLayer = new Map([...layer.objects, ...layer.roads].map(o => ['map/' + o.id, JSON.stringify({ ...o, id: '' })]));
  const renamed = new Map<string, string>();
  const change = <T extends { id: string }>(o: T): T => {
    if (!ids.includes(o.id) || onMap(o.id) === permanent) return o;
    const name = permanent ? 'map/' + localId(o.id) : raceId(localId(o.id));
    const free = (id: string) => !taken.has(id) && (!inLayer.has(id) || inLayer.get(id) === JSON.stringify({ ...o, id: '' }));
    let id = name;
    for (let i = 2; !free(id); i++) id = name + '-' + i;
    taken.add(id);
    renamed.set(o.id, id);
    return { ...o, id };
  };
  return { track: { ...track, scenery: { ...scenery, objects: scenery.objects.map(change), roads: scenery.roads.map(change) } }, renamed };
}
