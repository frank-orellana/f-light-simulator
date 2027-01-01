// A map's files fetched into the browser's caches before they are needed: while the player is in the menu, so that Fly finds
// them here. By the file worker (fileWorker.ts), which reads of them only what says which others are needed.
import { fieldMapFromManifest, PLACE_SCHEMA, type PlaceManifest } from '@f-light/core/place';
import { packSet, type PackList } from '@f-light/core/packList';
import type { SceneryDetail } from '@f-light/core/settings';
import { chosenStart, usualStart, type StartChoice, type StartKind } from '@f-light/core/starts';
import { startTiles } from '@f-light/core/startTiles';
import { decodeTerrain } from '@f-light/core/terrain';
import { packOf } from '@f-light/core/tilePacks';
import { coming, keep, remade } from './fileAnswer.ts';
import { firstAnswer, readWhole } from './flowing.ts';
import { isOwnTile } from './ownTile.ts';
import { resolveUrlPath } from './urlPath.ts';

export interface AheadPlan {
  /** Addresses with their server: of place.json and its folder, and of the places server; cache: the place's, if it has one. */
  manifest: string;
  folder: string;
  cache?: string;
  /** The game's own pictures that every map is drawn with, which the browser keeps. */
  own?: readonly string[];
  /** The distant scenery (places.ts); none: there is no server. */
  tiles?: { server: string; folder: string; list?: PackList; cache: string };
  /** What starts, where the player chose to, and how much scenery is drawn. */
  kind: StartKind;
  start?: StartChoice;
  scenery: SceneryDetail;
}

/** Files fetched at once: two fewer than a browser asks one server for without HTTP/2, which the menu's own pictures have. */
const AT_ONCE = 4;
/** Those of the game's own that are here. */
const had = new Set<string>();
/** The plan whose files are being fetched. */
let current: AheadPlan | undefined;

/** Fetched and kept, unless it is here; its content where there is one. One that does not come counts for nothing: the flight asks again. */
async function fetchAhead(url: string, cacheName: string | undefined): Promise<Response | undefined> {
  const cache = cacheName && typeof caches !== 'undefined' ? await caches.open(cacheName) : undefined, hit = await cache?.match(url);
  if (hit && !remade(hit)) return hit;
  if (coming.has(url)) return undefined;
  const asked = (async () => {
    const res = await firstAnswer(url);
    if (!res.ok || res.headers.get('content-type')?.includes('text/html')) return void await res.body?.cancel();
    const body = await readWhole(url, res);
    if (cache) await keep(cache, url, new Response(body, { status: res.status, headers: res.headers }));
    else had.add(url); // the browser itself keeps it
    return new Response(body);
  })();
  coming.set(url, asked.catch(() => undefined));
  try { return await asked; } finally { coming.delete(url); }
}

/** In place of the plan before, of which no more files are begun; undefined: none at all (Fly: the flight asks for what it needs). */
export async function fetchPlan(plan?: AheadPlan): Promise<void> {
  current = plan;
  if (!plan) return;
  const all = async (urls: readonly string[], cache?: string) => {
    const queue = [...urls];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let url = queue.shift(); url && current === plan; url = queue.shift()) await fetchAhead(url, cache).catch(() => undefined);
    }));
  };
  const at = (file: string) => resolveUrlPath(plan.folder, file), file = (name: string) => fetchAhead(at(name), plan.cache);
  const place = await (await fetchAhead(plan.manifest, plan.cache))?.json() as PlaceManifest | undefined;
  if (place?.schema !== PLACE_SCHEMA || current !== plan) return;
  const { features, terrain, imagery, mountains, skyline } = place;
  await all([terrain, features?.buildings, features?.water, features?.streets, ...imagery?.rings ?? [], features?.trees, mountains, mountains && { file: mountains.photo }, skyline]
    .flatMap((f) => (f ? [at(f.file)] : [])), plan.cache);
  await all((plan.own ?? []).filter((url) => !had.has(url)));
  if (!plan.tiles || current !== plan) return;
  const ground = terrain && await (await file(terrain.file))?.arrayBuffer(), map = { ...fieldMapFromManifest(place, plan.folder), ...(ground && { terrain: decodeTerrain(ground) }) };
  const [x, , z] = (chosenStart(map, plan.kind, plan.start) ?? usualStart(map, plan.kind))?.position ?? map.start, { server, folder, list, cache } = plan.tiles;
  const urls = startTiles(map, x, z, plan.scenery).filter((tile) => !isOwnTile(tile)).flatMap((tile) => {
    if (!list) return [resolveUrlPath(server, `${folder}/${tile}`)];
    const pack = packOf(tile), set = packSet(list, pack);
    return set ? [resolveUrlPath(server, `packs/${set}/${pack}`)] : [];
  });
  await all([...new Set(urls)], cache);
}
