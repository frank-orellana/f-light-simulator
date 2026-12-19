// Saves the ground view's flying area of a built place into its place.json, without a rebuild.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlaceFlyingArea, PlaceManifest } from './manifest.ts';
import { checkFlyingArea } from './plan.ts';
import { writePlacesIndex } from './placesIndex.ts';

/**
 * Sets (or with null goes back to the default, around the pilot) the flying area of placesDir/slug,
 * and counts the place's version up so it shows as needing a sync. Throws with why it may not.
 */
export function saveFlyingArea(
  placesDir: string, slug: string, wanted: Partial<Record<keyof PlaceFlyingArea, unknown>> | null,
): PlaceManifest {
  const path = join(placesDir, slug, 'place.json');
  if (!/^[a-z0-9-]+$/.test(slug) || !existsSync(path)) throw new Error('No such built place.');
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as PlaceManifest;
  let area: PlaceFlyingArea | undefined;
  if (wanted) {
    const checked = checkFlyingArea(wanted, manifest.spots);
    if ('error' in checked) throw new Error(checked.error);
    area = checked.area;
  }
  if (JSON.stringify(area) === JSON.stringify(manifest.flyingArea)) return manifest;
  // Beside flatten, where a build writes it.
  const { flyingArea: _old, ...rest } = manifest;
  const next = Object.fromEntries(Object.entries({ ...rest, version: manifest.version + 1 }).flatMap(([k, v]) =>
    (k === 'flatten' && area ? [[k, v], ['flyingArea', area]] : [[k, v]]))) as unknown as PlaceManifest;
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n');
  writePlacesIndex(placesDir);
  return next;
}
