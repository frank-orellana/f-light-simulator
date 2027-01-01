// places/index.json: every built place under a places folder, as f-light-simulator reads them.
// Written after each build (buildPlace.ts) and when a place is archived (server.ts).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { keepFile, keptFile } from '../keepFile.ts';
import { INDEX_SCHEMA, type PlaceIndex, type PlaceManifest } from './manifest.ts';

/** A place's line in an index; `size` is that of its place.json. */
export const indexEntry = (m: PlaceManifest, folder: string, size: number): PlaceIndex['places'][number] => ({
  id: m.id, slug: m.slug, name: m.name, kind: m.kind, lat: m.origin.lat, lon: m.origin.lon, version: m.version,
  path: `${folder}/place.json`,
  bytes: m.files.reduce((n, f) => n + f.bytes, size),
  shippable: m.release.shippable,
  bundleIn: m.bundleIn,
});

/** Rewrites placesDir/index.json from the place.json files in its folders; returns the count. The pictures it names
 * (previews.ts: the app's own index does, that of the builds does not) stay named. */
export function writePlacesIndex(placesDir: string): number {
  const file = join(placesDir, 'index.json');
  // Whole or not at all: two maps may be built at once (trialPlaces.ts).
  const before = keptFile(file), old = before ? (JSON.parse(before.toString()) as PlaceIndex).places : [];
  const index: PlaceIndex = { schema: INDEX_SCHEMA, generated: new Date().toISOString(), places: [] };
  for (const d of readdirSync(placesDir, { withFileTypes: true })) {
    const path = join(placesDir, d.name, 'place.json');
    if (!d.isDirectory() || !existsSync(path)) continue;
    const m = JSON.parse(readFileSync(path, 'utf8')) as PlaceManifest;
    const preview = old.find((p) => p.slug === m.slug)?.preview;
    index.places.push({ ...indexEntry(m, d.name, statSync(path).size), ...(preview && { preview }) });
  }
  index.places.sort((a, b) => (a.id < b.id ? -1 : 1));
  keepFile(file, JSON.stringify(index, null, 2) + '\n');
  return index.places.length;
}
