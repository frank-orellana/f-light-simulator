// What a gate or object can stand on where it is: the ground, and every deck, road and roof over it.
import { heightAt, type FieldMap } from '../map.ts';
import { levelsAt, objectBoxes, type MapObjects, type ObjectBox } from '../props.ts';
import { topAt } from '../world.ts';

/**
 * The heights something at x, z can stand on, lowest first; the first is the ground. map: with
 * its terrain, and its own structures (a hangar's roof). scenery: the objects and roads on it.
 * except: the id of the object being placed, which cannot stand on itself.
 */
export function standingLevels(map: FieldMap, scenery: MapObjects | undefined, x: number, z: number, except?: string): number[] {
  const ground = heightAt(map, x, z);
  const boxes: ObjectBox[] = scenery
    ? objectBoxes({ ...scenery, objects: scenery.objects.filter((o) => o.id !== except) }) : [];
  // A pitched roof has no one top: a flat box as high as it is here.
  for (const s of map.structures) {
    const top = topAt(s, x, z);
    if (Number.isFinite(top)) boxes.push({ prop: s.kind, of: s.kind, x, z, width: 1, length: 1, top, bottom: s.bottom ?? -1, surface: s.surface });
  }
  return [ground, ...levelsAt(boxes, x, z).filter((y) => y > ground + 0.01).reverse()];
}
