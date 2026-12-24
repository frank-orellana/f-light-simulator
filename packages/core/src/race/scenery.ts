import { takeAway } from '../buildings.ts';
import type { FieldMap } from '../map.ts';
import type { RaceTrack } from './track.ts';

/** A race's own objects and roads by their names on the map, made once each: what is worked out from one is kept with it. */
const scopedItems = new WeakMap<object, { track: string; item: object }>();

/** Each map without the buildings its own scenery takes away, made once: a flight on the same one builds nothing again. */
const cleared = new WeakMap<FieldMap, FieldMap>();
function withoutRemoved(map: FieldMap): FieldMap {
  const structures = takeAway(map.structures, map.objects?.removed);
  if (structures === map.structures) return map;
  let known = cleared.get(map);
  if (known?.structures !== structures) cleared.set(map, known = { ...map, structures });
  return known;
}

/** Compose from the unmodified base on each flight. Local IDs belong to the course.
 * Keep drawing, checker and physics on the same objects, including on a same-map restart. */
export function raceMap(base: FieldMap, track?: RaceTrack): FieldMap {
  if (!track?.scenery || track.map !== base.id) return withoutRemoved(base);
  const layer = track.scenery;
  const scoped = <T extends { id: string }>(item: T): T => {
    let known = scopedItems.get(item);
    if (known?.track !== track.id) scopedItems.set(item, known = { track: track.id, item: { ...item, id: 'race:' + track.id + ':' + item.id } });
    return known.item as T;
  };
  const removed = [...(base.objects?.removed ?? []), ...(layer.removed ?? []).map(scoped)];
  return withoutRemoved({
    ...base,
    objects: {
      ...layer,
      objects: [...(base.objects?.objects ?? []), ...layer.objects.map(scoped)],
      roads: [...(base.objects?.roads ?? []), ...layer.roads.map(scoped)],
      ...(removed.length ? { removed } : {}),
    },
  });
}
