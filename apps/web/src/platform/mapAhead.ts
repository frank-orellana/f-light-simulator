// While the player is in the menu, the files of the map picked there are downloaded, for Fly to find them here: the place's,
// and the distant scenery's round the start. Only that: nothing is read on the page, built or drawn before Fly (aheadFiles.ts).
import { findAircraft } from '@f-light/core/aircraft';
import type { SceneryDetail } from '@f-light/core/settings';
import { startKindOf, type StartChoice } from '@f-light/core/starts';
import { DETAIL_FILE } from '../render/groundDetail';
import { pictureFiles } from '../render/vegetation';
import type { AheadPlan } from './aheadFiles';
import { planFiles } from './files';
import { TILE_CACHE } from './fileAnswer';
import { placeCacheOf, usePlace } from './placeFiles';
import { catalogFor, PLACES_BASE_URL, tileFolder, tilesOf, type PlaceCatalog } from './places';

/** The player, or a connection paid by the megabyte, asks for no more than is needed: then the map is downloaded at Fly. */
const isSaving = () => {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; type?: string } };
  return !!connection?.saveData || connection?.type === 'cellular';
};

let wanted = '';
/** Downloads what a flight so chosen starts with, in place of what was chosen before. */
export async function loadAhead({ map, aircraft, start }: { map?: string; aircraft: string; start?: StartChoice }, scenery: SceneryDetail, catalog: PlaceCatalog): Promise<void> {
  const spec = findAircraft(aircraft), kind = spec && startKindOf(spec), key = JSON.stringify([map, kind, start, scenery]);
  if (!kind || key === wanted || isSaving()) return;
  wanted = key;
  const entry = (await catalogFor(map, catalog)).find((p) => p.slug === map);
  if (!entry) return void (wanted === key && planFiles(undefined));
  const stored = entry.origin === 'remote' && !import.meta.env.DEV;
  if (stored) await usePlace(entry);
  const absolute = (url: string) => new URL(url, location.href).href;
  const plan: AheadPlan = {
    manifest: absolute(entry.manifestUrl), folder: absolute(entry.basePath), cache: stored ? placeCacheOf(entry) : undefined,
    tiles: PLACES_BASE_URL && !import.meta.env.DEV ? { server: absolute(PLACES_BASE_URL), ...await tileFolder(tilesOf(entry)), cache: TILE_CACHE } : undefined,
    own: [DETAIL_FILE, ...pictureFiles()].map(absolute), kind, start, scenery,
  };
  if (wanted === key) planFiles(plan);
}
/** Fly: the flight asks for what it needs itself, in its own order. */
export function endAhead() {
  wanted = '';
  planFiles(undefined);
}
