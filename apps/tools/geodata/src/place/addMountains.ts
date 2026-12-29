// build-place --only=mountains: gives a place that is already built its distant mountains
// (farMountains.ts), or takes them away, and leaves everything else in it as it was. It needs neither
// the airport's data nor the place's own sources, so it runs in any copy.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { openIndex } from '../db.ts';
import { TERRAIN_SOURCE } from './elevation.ts';
import { buildMountains, MOUNTAIN_PHOTO_SOURCE, placeMountains } from './farMountains.ts';
import { BUILDER_ID, BUILDER_VERSION, type PlaceManifest } from './manifest.ts';
import { attribution, listFiles, placeSource } from './placeSources.ts';
import { nearUnitedStates } from './usgsGround.ts';
import { resolveSourcesById } from './worldImagery.ts';

export async function addMountains(db: ReturnType<typeof openIndex>, placeDir: string): Promise<PlaceManifest> {
  const file = join(placeDir, 'place.json'), old = JSON.parse(readFileSync(file, 'utf8')) as PlaceManifest;
  const { lat, lon, elevation_m } = old.origin;
  const found = await buildMountains({ lat, lon, elevation: elevation_m }, resolveSourcesById(db, [MOUNTAIN_PHOTO_SOURCE])[0], placeDir);
  const wanted = found ? [TERRAIN_SOURCE, MOUNTAIN_PHOTO_SOURCE] : [];
  const added = wanted.filter((id) => !old.sources.some((s) => s.id === id)).map((id) => placeSource(db, id, nearUnitedStates(lat, lon), null));
  if (added.length) {
    const credits = join(placeDir, 'ATTRIBUTION.txt');
    writeFileSync(credits, `${readFileSync(credits, 'utf8').trimEnd()}\n\n${attribution(db, added.map((a) => a.source))}`);
  }
  const files = listFiles(placeDir), reasons = [...old.release.reasons, ...added.flatMap((a) => a.reasons)];
  // In the place a whole build gives them, before what follows the terrain.
  const fields = Object.entries(old).filter(([key]) => key !== 'mountains'), after = fields.findIndex(([key]) => key === 'features' || key === 'landmarks');
  if (found) fields.splice(after, 0, ['mountains', placeMountains()]);
  const place: PlaceManifest = {
    ...Object.fromEntries(fields) as unknown as PlaceManifest,
    // A build with only this step to catch up on is now this builder's.
    builder: old.builder === BUILDER_ID.replace(String(BUILDER_VERSION), String(BUILDER_VERSION - 1)) ? BUILDER_ID : old.builder,
    sources: [...old.sources, ...added.map((a) => a.source)],
    release: { shippable: reasons.length === 0, reasons },
    files,
  };
  if (JSON.stringify(place.files) === JSON.stringify(old.files) && place.builder === old.builder) return old;
  const next = { ...place, version: old.version + 1, built: new Date().toISOString() };
  writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  return next;
}
