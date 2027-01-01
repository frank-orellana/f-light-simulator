// build-place --only=mountains and --only=skyline: gives a place that is already built its distant mountains
// (farMountains.ts) or its city's skyline (skyline.ts), or takes them away, and leaves everything else in it as it
// was. So does `pnpm places streets` with its streets (remakeStreets). It needs neither the airport's data nor the place's own sources, so it runs in any copy.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { openIndex } from '../db.ts';
import { TERRAIN_SOURCE } from './elevation.ts';
import { buildMountains, MOUNTAIN_PHOTO_SOURCE, placeMountains } from './farMountains.ts';
import { type PlaceManifest } from './manifest.ts';
import { attribution, listFiles, placeSource } from './placeSources.ts';
import { decodeStreets, encodeStreets, streetBox, type GeoPoint } from './simCore.ts';
import { buildSkyline, placeSkyline } from './skyline.ts';
import { squareClearings, streetsIn } from './treeClearings.ts';
import { nearUnitedStates } from './usgsGround.ts';
import { resolveSourcesById } from './worldImagery.ts';

type Db = ReturnType<typeof openIndex>;
/** What a built place can be given: the field of its place.json with its value, and the sources it is from; no value: it has none. */
interface Part<K extends keyof PlaceManifest> { key: K; value?: PlaceManifest[K]; sources: string[] }

const readPlace = (placeDir: string) => JSON.parse(readFileSync(join(placeDir, 'place.json'), 'utf8')) as PlaceManifest;
const originOf = ({ origin: { lat, lon, elevation_m } }: PlaceManifest): GeoPoint => ({ lat, lon, elevation: elevation_m });

export async function addMountains(db: Db, placeDir: string): Promise<PlaceManifest> {
  const old = readPlace(placeDir), found = await buildMountains(originOf(old), resolveSourcesById(db, [MOUNTAIN_PHOTO_SOURCE])[0], placeDir);
  // The mountains are what builder 16 added (manifest.ts).
  return withPart(db, placeDir, { ...old, builder: old.builder === 'geodata build-place 15' ? 'geodata build-place 16' : old.builder },
    { key: 'mountains', ...(found ? { value: placeMountains(), sources: [TERRAIN_SOURCE, MOUNTAIN_PHOTO_SOURCE] } : { sources: [] }) });
}

export async function addSkyline(db: Db, placeDir: string): Promise<PlaceManifest> {
  const old = readPlace(placeDir), origin = originOf(old), value = await buildSkyline(db, origin, placeDir) ? placeSkyline(origin) : undefined;
  return withPart(db, placeDir, old, { key: 'skyline', value, sources: value ? [value.sourceId] : [] });
}

/**
 * Its streets anew, from the map as it is kept: over the square the old file covers, round the same middle. Whether that changed them;
 * write: false only says so.
 */
export async function remakeStreets(db: Db, placeDir: string, write = true): Promise<boolean> {
  const old = readPlace(placeDir), file = join(placeDir, old.features?.streets?.file ?? 'streets.bin');
  if (!existsSync(file)) return false;
  const before = readFileSync(file), middle = { x: before.readDoubleLE(8), z: before.readDoubleLE(16) }, box = streetBox(decodeStreets(before));
  if (!box) return false;
  // No street lay between the farthest one and the square's own edge.
  const half = Math.max(middle.x - box.x0, box.x1 - middle.x, middle.z - box.z0, box.z1 - middle.z), square = { ...middle, half };
  const after = encodeStreets(middle, streetsIn(originOf(old), await squareClearings(originOf(old), square), square));
  if (before.equals(after)) return false;
  if (write) {
    writeFileSync(file, after);
    withPart(db, placeDir, old, { key: 'features', value: old.features, sources: [] });
  }
  return true;
}

/** Writes the place's place.json with the part and the files there are now, its version counted up; as it is where nothing changed. */
function withPart<K extends keyof PlaceManifest>(db: Db, placeDir: string, old: PlaceManifest, { key, value, sources }: Part<K>): PlaceManifest {
  const { lat, lon } = old.origin, before = readPlace(placeDir);
  const added = sources.filter((id) => !old.sources.some((s) => s.id === id)).map((id) => placeSource(db, id, nearUnitedStates(lat, lon), null));
  if (added.length) {
    const credits = join(placeDir, 'ATTRIBUTION.txt');
    writeFileSync(credits, `${readFileSync(credits, 'utf8').trimEnd()}\n\n${attribution(db, added.map((a) => a.source))}`);
  }
  const files = listFiles(placeDir), reasons = [...old.release.reasons, ...added.flatMap((a) => a.reasons)];
  // In the place a whole build gives it, before what follows the terrain.
  const fields = Object.entries(old).filter(([k]) => k !== key), after = fields.findIndex(([k]) => k === 'features' || k === 'landmarks');
  if (value) fields.splice(after, 0, [key, value]);
  const place: PlaceManifest = {
    ...Object.fromEntries(fields) as unknown as PlaceManifest,
    sources: [...old.sources, ...added.map((a) => a.source)],
    release: { shippable: reasons.length === 0, reasons },
    files,
  };
  if (JSON.stringify(place.files) === JSON.stringify(before.files) && place.builder === before.builder) return before;
  const next = { ...place, version: old.version + 1, built: new Date().toISOString() };
  writeFileSync(join(placeDir, 'place.json'), JSON.stringify(next, null, 2) + '\n');
  return next;
}
