import type { FieldMap } from '../map.ts';
import type { RaceTrack } from './track.ts';

/** A race's own objects and roads by their names on the map, made once each: what is worked out from one is kept with it. */
const scopedItems = new WeakMap<object, { track: string; item: object }>();

/** Compose from the unmodified base on each flight. Local IDs belong to the course.
 * Keep drawing, checker and physics on the same objects, including on a same-map restart. */
export function raceMap(base: FieldMap, track?: RaceTrack): FieldMap {
  if (!track?.scenery || track.map !== base.id) return base;
  const layer = track.scenery;
  const scoped = <T extends { id: string }>(item: T): T => {
    let known = scopedItems.get(item);
    if (known?.track !== track.id) scopedItems.set(item, known = { track: track.id, item: { ...item, id: 'race:' + track.id + ':' + item.id } });
    return known.item as T;
  };
  return {
    ...base,
    objects: {
      ...layer,
      objects: [...(base.objects?.objects ?? []), ...layer.objects.map(scoped)],
      roads: [...(base.objects?.roads ?? []), ...layer.roads.map(scoped)],
    },
  };
}
