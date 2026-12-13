// Places built by geodata (pnpm build-place): a place.json manifest (schema 1) and
// its files, turned into a FieldMap. The types mirror geodata/src/place/manifest.ts,
// which docs/POI_MANIFEST.md there describes: metres and degrees, in a map's local frame (x
// east, z north, y up from the origin; headings from true north, clockwise).
import { fromRows, type BuildingRow } from './buildings.ts';
import {
  geoToLocal, HILLS, PERIMETER, type FieldMap, type GroundImage, type Poi, type Structure,
  type SurfaceKind, type WaterGrid,
} from './map.ts';
import type { Vec3 } from './math.ts';
import { WorldGround } from './worldTiles.ts';

export const PLACE_SCHEMA = 1;
export const INDEX_SCHEMA = 1;

export interface PlaceManifest {
  schema: number;
  id: string;
  slug: string;
  name: string;
  kind: 'airport' | 'landmark' | 'area';
  version: number;
  built: string;
  builder: string;
  origin: { lat: number; lon: number; elevation_m: number; src?: { elevation_ft?: number } };
  bounds: { half_m: number; south: number; west: number; north: number; east: number };
  airport?: {
    icao: string | null;
    faaSiteNo: string;
    faaCycle: string;
    patternAltitude_m: number | null;
    src?: { patternAltitude_ft?: number | null };
    runways: PlaceRunway[];
  };
  spawn: { start: Vec3; startHeading_deg: number; pilot: Vec3 };
  flatten: Poi[];
  imagery?: {
    rings: { name: string; file: string; half_m: number; pixels: number; centre?: [number, number]; sourceId: string }[];
    tileJob: string | null;
  };
  terrain?: { file: string; format: 'FLTR'; sourceId: string };
  features?: { trees?: PlaceFeatureFile; buildings?: PlaceFeatureFile; water?: PlaceFeatureFile };
  landmarks: {
    id: string; name: string; kind: string | null; lat: number; lon: number; x: number; z: number;
    size_m: number | null; sourceId: string | null;
  }[];
  worldReach_m: number;
  sources: {
    id: string; licence: string; credit: string | null; commercialRedistribution: string | null;
    attributionRequired: string | null; termsUrl: string | null; vintage: string | null;
  }[];
  release: { shippable: boolean; reasons: string[] };
  files: { path: string; bytes: number; sha256: string }[];
}

export interface PlaceRunway {
  id: string;
  length_m: number | null;
  width_m: number | null;
  surface: string | null;
  src: { length_ft: number | null; width_ft: number | null };
  ends: {
    id: string; trueHeading_deg: number | null; lat: number | null; lon: number | null;
    elevation_m: number | null; displacedThreshold_m: number | null;
    src: { elevation_ft: number | null; displacedThreshold_ft: number | null };
  }[];
}

export interface PlaceFeatureFile { file: string; sourceId: string }

/** A single built place in places/index.json. */
export interface PlaceIndexEntry {
  id: string;
  slug: string;
  name: string;
  kind: PlaceManifest['kind'];
  lat: number;
  lon: number;
  version: number;
  path: string;
  bytes: number;
  shippable: boolean;
}

/** places/index.json. */
export interface PlaceIndex {
  schema: number;
  generated: string;
  places: PlaceIndexEntry[];
}

/** The files a place's FieldMap needs read before it is made: buildings and water are solid. */
export interface PlaceData { buildings?: readonly BuildingRow[]; water?: WaterGrid }

const DEG = Math.PI / 180;

/** What wheels roll on, from FAA or OurAirports surface codes. */
function surfaceOf(code: string | null): SurfaceKind {
  const c = (code ?? '').toUpperCase();
  if (c.startsWith('CON')) return 'concrete';
  if (c.startsWith('TURF') || c.startsWith('GRAS') || c.startsWith('GRS') || c.startsWith('DIRT') || c.startsWith('GRVL')) return 'grass';
  return 'asphalt';
}

interface RunwayLike {
  id: string;
  width_m: number | null;
  surface: string | null;
  ends: { id: string; lat: number | null; lon: number | null; displacedThreshold_m: number | null }[];
}

/** Each runway with both ends located: a box from end to end, with procedural overlay metadata. */
function runwayStructuresFrom(
  origin: { lat: number; lon: number; elevation: number },
  runways: readonly RunwayLike[],
): Structure[] {
  return runways.flatMap((r): Structure[] => {
    const [a, b] = r.id.split('/').map((id) => r.ends.find((e) => e.id === id));
    if (a?.lat == null || a.lon == null || b?.lat == null || b.lon == null) return [];
    const [ax, az] = geoToLocal(origin, a.lat, a.lon), [bx, bz] = geoToLocal(origin, b.lat, b.lon);
    return [{
      kind: 'runway', x: (ax + bx) / 2, z: (az + bz) / 2,
      width: r.width_m ?? 23, length: Math.hypot(bx - ax, bz - az),
      heading: Math.atan2(bx - ax, bz - az), top: 0.05, surface: surfaceOf(r.surface),
      runway: {
        id: r.id,
        ends: [
          { id: a.id, displacedThreshold_m: a.displacedThreshold_m ?? 0 },
          { id: b.id, displacedThreshold_m: b.displacedThreshold_m ?? 0 },
        ],
      },
    }];
  });
}

function runwayStructures(place: PlaceManifest): Structure[] {
  const origin = { lat: place.origin.lat, lon: place.origin.lon, elevation: place.origin.elevation_m };
  return runwayStructuresFrom(origin, place.airport?.runways ?? []);
}

/** The credits of the sources with these ids, as they ask to be credited. */
const credits = (place: PlaceManifest, ids: (string | undefined)[]) => {
  const out = place.sources.filter((s) => ids.includes(s.id)).map((s) => s.credit ?? s.id);
  return out.length ? out.join('; ') : undefined;
};

/**
 * A FieldMap from a built place: files under basePath (the place's folder as the web app serves
 * it, e.g. 'maps/plymouth'), buildings and water from data (read beforehand: placeDataFiles).
 * Taxiways and aprons are not in the manifest yet: only runways and buildings stand on it.
 */
export function fieldMapFromManifest(place: PlaceManifest, basePath: string, data: PlaceData = {}): FieldMap {
  if (place.schema !== PLACE_SCHEMA) throw new Error(`${place.id}: place schema ${place.schema}, expected ${PLACE_SCHEMA}`);
  const base = basePath.replace(/\/+$/, '');
  const at = (file: string) => (base ? `${base}/${file}` : file);
  const imagery: GroundImage[] | undefined = place.imagery?.rings.map((r) => ({
    file: at(r.file), half: r.half_m, pixels: r.pixels, ...(r.centre ? { centre: r.centre } : {}),
  }));
  return {
    id: place.slug,
    origin: { lat: place.origin.lat, lon: place.origin.lon, elevation: place.origin.elevation_m },
    perimeter: PERIMETER,
    worldReach: place.worldReach_m,
    start: place.spawn.start,
    startHeading: place.spawn.startHeading_deg * DEG,
    pilot: place.spawn.pilot,
    hills: HILLS,
    trees: [],
    ...(place.features?.trees ? { treeFile: at(place.features.trees.file) } : {}),
    ...(data.water ? { water: data.water } : {}),
    structures: [...runwayStructures(place), ...fromRows(data.buildings ?? [])],
    ...(imagery ? { imagery, imageryCredit: credits(place, place.imagery!.rings.map((r) => r.sourceId)) } : {}),
    pois: place.flatten,
    ...(place.terrain ? { terrainFile: at(place.terrain.file), terrainCredit: credits(place, [place.terrain.sourceId]) } : {}),
  };
}

/** The files to read for fieldMapFromManifest's data, relative to the place's folder. */
export const placeDataFiles = (place: PlaceManifest) => ({
  buildings: place.features?.buildings?.file,
  water: place.features?.water?.file,
});

export interface BasicAirportRunwayEnd {
  id: string;
  lat: number | null;
  lon: number | null;
  displacedThreshold_m: number | null;
}

export interface BasicAirportRunway {
  id: string;
  length_m: number | null;
  width_m: number | null;
  surface: string | null;
  ends: BasicAirportRunwayEnd[];
}

/** Minimal metadata for flying any worldwide airport without a pre-baked place.json package. */
export interface BasicAirportSpec {
  code: string;
  slug: string;
  name: string;
  city?: string;
  country?: string;
  lat: number;
  lon: number;
  elevation_m: number;
  runways: BasicAirportRunway[];
}

/**
 * Builds an immediately flyable fallback FieldMap for any airport (OurAirports / FAA NASR)
 * with procedural runways and world-tile streaming hooks, when no built place.json exists.
 */
export function fieldMapFromAirport(airport: BasicAirportSpec): FieldMap {
  const origin = { lat: airport.lat, lon: airport.lon, elevation: airport.elevation_m };
  const built = runwayStructuresFrom(origin, airport.runways);
  const structures: Structure[] = built.length
    ? built
    : [{
      kind: 'runway', x: 0, z: 0, width: 23, length: 900, heading: 0, top: 0.05, surface: 'asphalt',
      runway: { id: '36/18', ends: [{ id: '36', displacedThreshold_m: 0 }, { id: '18', displacedThreshold_m: 0 }] },
    }];
  const longest = [...structures].sort((a, b) => b.length - a.length)[0];
  const heading = longest.heading ?? 0;
  const sin = Math.sin(heading), cos = Math.cos(heading);
  const startAlong = -Math.max(0, longest.length / 2 - Math.min(120, longest.length * 0.2));
  const start: Vec3 = [longest.x + startAlong * sin, 0, longest.z + startAlong * cos];
  const pilot: Vec3 = [
    longest.x + (startAlong - 15) * sin - 30 * cos,
    1.7,
    longest.z + (startAlong - 15) * cos + 30 * sin,
  ];
  const ends = structures.flatMap((s) => {
    const h = s.heading ?? 0;
    const sh = Math.sin(h) * (s.length / 2), ch = Math.cos(h) * (s.length / 2);
    return [[s.x - sh, s.z - ch], [s.x + sh, s.z + ch]];
  });
  const xs = ends.map((e) => e[0]), zs = ends.map((e) => e[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const radius = Math.max(...ends.map(([x, z]) => Math.hypot(x - cx, z - cz))) + 100;
  const pois: Poi[] = [{ name: airport.code, x: cx, z: cz, radius, flatten: 0, blend: 300 }];
  return {
    id: airport.slug,
    origin,
    perimeter: PERIMETER,
    worldReach: 10000,
    start,
    startHeading: heading,
    pilot,
    hills: { from: 4000, ramp: 2000, height: 0 },
    trees: [],
    structures,
    pois,
    world: new WorldGround(origin),
  };
}

/** Default client cache budget for downloaded online places (300 MB). */
export const PLACE_CACHE_BUDGET_BYTES = 300 * 1024 * 1024;

export interface MergeCatalogOptions {
  /** Allow remote places with shippable === false (dev / local geodata testing only). */
  allowUnshippable?: boolean;
}

/**
 * Merges bundled places with remote/online places by slug.
 * Remote entries override bundled entries when remote.version > bundled.version (enabling
 * over-the-air updates to bundled airports). Non-shippable remote entries are filtered out
 * unless allowUnshippable is true (local dev testing).
 */
export function mergePlaceCatalog<T extends PlaceIndexEntry>(
  bundled: readonly T[],
  remote: readonly T[],
  options: MergeCatalogOptions = {},
): T[] {
  const bySlug = new Map<string, T>();
  for (const entry of bundled) bySlug.set(entry.slug, entry);
  for (const entry of remote) {
    if (!entry.shippable && !options.allowUnshippable) continue;
    const existing = bySlug.get(entry.slug);
    if (!existing || entry.version > existing.version) {
      bySlug.set(entry.slug, entry);
    }
  }
  return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

export interface CachedPlaceMeta {
  slug: string;
  bytes: number;
  lastUsed: number;
  pinned?: boolean;
}

/**
 * Returns the slugs of cached online places to evict (oldest lastUsed first) so total cached
 * bytes stay within maxBytes. Pinned entries are never evicted.
 */
export function selectCacheEvictions(
  entries: readonly CachedPlaceMeta[],
  maxBytes = PLACE_CACHE_BUDGET_BYTES,
): string[] {
  let total = entries.reduce((sum, e) => sum + Math.max(0, e.bytes), 0);
  if (total <= maxBytes) return [];
  const evictable = entries.filter((e) => !e.pinned).sort((a, b) => a.lastUsed - b.lastUsed);
  const evict: string[] = [];
  for (const entry of evictable) {
    if (total <= maxBytes) break;
    evict.push(entry.slug);
    total -= Math.max(0, entry.bytes);
  }
  return evict;
}

export interface SearchablePlace {
  id: string;
  name: string;
  code?: string;
  description?: string;
}

/**
 * Filters and ranks maps/airports by ICAO/FAA code, slug, name, or description.
 * Empty query returns items unchanged.
 */
export function filterPlaces<T extends SearchablePlace>(items: readonly T[], rawQuery: string): T[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...items];
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    const code = (item.code ?? '').toLowerCase();
    const id = item.id.toLowerCase();
    const name = item.name.toLowerCase();
    const desc = (item.description ?? '').toLowerCase();
    const shortCode = code.length === 4 && code.startsWith('k') ? code.slice(1) : '';
    let score = 0;
    if (code === q || shortCode === q || id === q) score = 100;
    else if (code.startsWith(q) || shortCode.startsWith(q) || id.startsWith(q)) score = 80;
    else if (name.startsWith(q)) score = 70;
    else if (name.includes(q)) score = 50;
    else if (code.includes(q) || id.includes(q)) score = 40;
    else if (desc.includes(q)) score = 20;
    if (score > 0) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name)).map((s) => s.item);
}
