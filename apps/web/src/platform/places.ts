// Loads built places (place.json manifests and their data files) into FieldMaps.
// Bundled places live under public/places/index.json; remote/dev places are merged in later.
import type { BuildingRow } from '@f-light/core/buildings';
import type { FieldMap, WaterGrid } from '@f-light/core/map';
import { findMap, MAPS } from '@f-light/core/maps';
import {
  fieldMapFromManifest, placeDataFiles, PLACE_SCHEMA,
  type PlaceIndex, type PlaceIndexEntry, type PlaceManifest,
} from '@f-light/core/place';

export const INDEX_SCHEMA = 1;

export interface ResolvedPlaceEntry extends PlaceIndexEntry {
  /** URL to fetch place.json from (relative to app base or absolute). */
  manifestUrl: string;
  /** Folder URL prefix for files named in place.json (without trailing slash). */
  basePath: string;
  /** Where this entry came from. */
  origin: 'bundled' | 'remote';
}

/** Resolves a relative path against a directory base (handles '../' segments). */
export function resolveUrlPath(dir: string, rel: string): string {
  if (/^https?:\/\//i.test(rel) || rel.startsWith('/')) return rel;
  const base = dir.replace(/\/+$/, '');
  const parts = (base ? `${base}/${rel}` : rel).split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..' && out.length && out[out.length - 1] !== '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/** Strips the trailing filename from a URL/path to get its containing folder. */
export function dirnameUrl(url: string): string {
  const i = url.lastIndexOf('/');
  return i >= 0 ? url.slice(0, i) : '';
}

/** Fetches a PlaceIndex JSON and resolves each entry's manifestUrl and basePath. */
export async function fetchPlaceIndex(
  indexUrl: string,
  origin: 'bundled' | 'remote',
): Promise<ResolvedPlaceEntry[]> {
  try {
    const res = await fetch(indexUrl);
    if (!res.ok) return [];
    const index = (await res.json()) as PlaceIndex;
    if (index.schema !== INDEX_SCHEMA || !Array.isArray(index.places)) return [];
    const indexDir = dirnameUrl(indexUrl);
    return index.places.map((entry) => {
      const manifestUrl = resolveUrlPath(indexDir, entry.path);
      return {
        ...entry,
        manifestUrl,
        basePath: dirnameUrl(manifestUrl),
        origin,
      };
    });
  } catch {
    return [];
  }
}

/** Loads the bundled places catalog from public/places/index.json. */
export function loadBundledPlaceIndex(): Promise<ResolvedPlaceEntry[]> {
  return fetchPlaceIndex('places/index.json', 'bundled');
}

const loadedCache = new Map<string, Promise<FieldMap>>();

/** Clears cached loaded FieldMaps (e.g. when a place version updates). */
export function clearPlaceCache(slug?: string): void {
  if (!slug) {
    loadedCache.clear();
    return;
  }
  for (const key of loadedCache.keys()) {
    if (key.startsWith(`${slug}@`)) loadedCache.delete(key);
  }
}

/**
 * Loads a place's place.json, its buildings and water JSON files, and builds a FieldMap.
 * If a built-in fallback map exists for the same id, preserves fields not yet represented
 * in place.json v1 (droneStart, anchors, hand-traced taxiways/aprons).
 */
export function loadPlaceMap(entry: ResolvedPlaceEntry, fallback?: FieldMap): Promise<FieldMap> {
  const key = `${entry.slug}@${entry.version}:${entry.manifestUrl}`;
  let pending = loadedCache.get(key);
  if (!pending) {
    pending = (async () => {
      const res = await fetch(entry.manifestUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status} loading ${entry.manifestUrl}`);
      const manifest = (await res.json()) as PlaceManifest;
      if (manifest.schema !== PLACE_SCHEMA) {
        throw new Error(`${manifest.id}: unsupported place schema ${manifest.schema}`);
      }
      const files = placeDataFiles(manifest);
      const [buildings, water] = await Promise.all([
        files.buildings
          ? fetch(resolveUrlPath(entry.basePath, files.buildings))
              .then((r) => (r.ok ? (r.json() as Promise<BuildingRow[]>) : undefined))
              .catch(() => undefined)
          : undefined,
        files.water
          ? fetch(resolveUrlPath(entry.basePath, files.water))
              .then((r) => (r.ok ? (r.json() as Promise<WaterGrid>) : undefined))
              .catch(() => undefined)
          : undefined,
      ]);
      const built = fieldMapFromManifest(manifest, entry.basePath, { buildings, water });
      if (!fallback || fallback.id !== built.id) return built;
      // Preserve hand-crafted fields not yet in place.json v1 (taxiways, aprons, droneStart, anchors).
      const extraPaving = fallback.structures.filter((s) => s.kind === 'taxiway' || s.kind === 'apron');
      return {
        ...built,
        ...(fallback.droneStart ? { droneStart: fallback.droneStart } : {}),
        ...(fallback.anchors ? { anchors: fallback.anchors } : {}),
        structures: extraPaving.length ? [...built.structures, ...extraPaving] : built.structures,
      };
    })().catch((err) => {
      loadedCache.delete(key);
      throw err;
    });
    loadedCache.set(key, pending);
  }
  return pending;
}

/**
 * Resolves a map id to a FieldMap, preferring a place.json entry from the catalog when present
 * and falling back to the built-in MAPS list if unavailable or if loading fails.
 */
export async function resolveMap(
  id: string | undefined,
  catalog: readonly ResolvedPlaceEntry[],
): Promise<FieldMap> {
  const targetId = id ?? MAPS[0].id;
  const builtin = MAPS.find((m) => m.id === targetId);
  const entry = catalog.find((p) => p.slug === targetId);
  if (entry) {
    try {
      return await loadPlaceMap(entry, builtin);
    } catch (err) {
      console.warn(`Failed to load place ${entry.slug} from ${entry.manifestUrl}, falling back:`, err);
    }
  }
  return findMap(id);
}
