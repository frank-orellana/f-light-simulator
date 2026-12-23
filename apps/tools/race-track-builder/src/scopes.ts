// Share one undo stack and one set of gizmos. Prefix only the in-memory IDs of map
// objects. Escape course IDs in the same namespace. Never persist these display IDs.
import type { RaceTrack } from '@f-light/core/race/track';
import { OBJECTS_VERSION, type MapObjects } from '@f-light/core/props';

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
  if (!objects.length && !roads.length) return track;
  return { ...track, scenery: { map: track.map, version: OBJECTS_VERSION, objects, roads } };
}

export function separate(track: RaceTrack, layer: MapObjects) {
  const list = track.scenery?.objects ?? [];
  const objects = (permanent: boolean) => list.filter(o => onMap(o.id) === permanent)
    .map(o => ({ ...o, id: localId(o.id) }));
  const roads = (permanent: boolean) => (track.scenery?.roads ?? []).filter(r => onMap(r.id) === permanent)
    .map(r => ({ ...r, id: localId(r.id) }));
  const course = { ...track };
  if (track.scenery) {
    course.scenery = { ...track.scenery, objects: objects(false), roads: roads(false) };
    if (!course.scenery.objects.length && !course.scenery.roads.length) delete course.scenery;
  }
  return { course, scenery: { ...layer, objects: objects(true), roads: roads(true) } };
}

export function changeScope(track: RaceTrack, ids: string[], permanent: boolean, layer: MapObjects) {
  const scenery = track.scenery!;
  const taken = new Set(scenery.objects.map(o => o.id));
  for (const r of layer.roads) taken.add('map/' + r.id);
  for (const r of scenery.roads) taken.add(r.id);
  const renamed = new Map<string, string>();
  const objects = scenery.objects.map(o => {
    if (!ids.includes(o.id) || onMap(o.id) === permanent) return o;
    const name = permanent ? 'map/' + localId(o.id) : raceId(localId(o.id));
    let id = name;
    for (let i = 2; taken.has(id); i++) id = name + '-' + i;
    taken.add(id);
    renamed.set(o.id, id);
    return { ...o, id };
  });
  return { track: { ...track, scenery: { ...scenery, objects } }, renamed };
}
