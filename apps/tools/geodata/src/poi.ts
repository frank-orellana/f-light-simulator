// POI (airport / landmark) inspection: aggregates OurAirports + FAA NASR metadata,
// built places (data/places/), recipes, downloaded tile jobs, SQLite assets, and build cache.
import { existsSync, promises as fsp } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { lookupFaaAirport } from './db.ts';
import type { AssetRecord, FaaAirportDetail } from './db.ts';
import { JOBS, jobSummary } from './jobs.ts';
import { findAirportByCode, getOurAirportRunways } from './ourairports.ts';
import type { AirportItem } from './ourairports.ts';
import { BUILD_CACHE, PLACES_DIR, WEB_PLACES_DIR } from './paths.ts';
import { BUILDER_VERSION, parseBuilderVersion, type PlaceDetailZone, type PlaceFlyingArea } from './place/manifest.ts';
import { defaultDetailZone, regionalDefaultsFor, resolveImageryRings } from './place/recipes.ts';
import { listSettings, placeLocation, type PlaceSettings } from './place/settings.ts';

type PlaceRecipe = NonNullable<ReturnType<typeof placeLocation>>;
import { defaultFlyingArea, flattenFor, FLYING_AREA_HALF, runwayAxes, resolveSpots } from './place/plan.ts';
import { pointInBBoxes } from './sources.ts';
import type { TileSource } from './sources.ts';
import { lat2y, lon2x } from './tiles.ts';

export interface PlaceManifestFile {
  path: string;
  bytes: number;
  sha256?: string;
}

export interface PlaceManifestLike {
  schema?: number;
  id: string;
  slug: string;
  name: string;
  kind: string;
  version: number;
  built: string;
  builder?: string;
  origin?: { lat: number; lon: number; elevation_m?: number };
  bounds?: { half_m?: number; south: number; west: number; north: number; east: number };
  airport?: { icao?: string; faaSiteNo?: string; faaCycle?: string; patternAltitude_m?: number | null };
  spots?: Record<string, { start: number[]; startHeading_deg: number; pilot?: number[] }>;
  imagery?: {
    rings?: { name: string; file: string; half_m: number; pixels: number; sourceId: string; centre?: number[] }[];
    tileJob?: string | null;
  };
  terrain?: { file: string; format?: string; sourceId?: string };
  features?: Record<string, { file: string; sourceId?: string } | undefined>;
  worldReach_m?: number;
  flyingArea?: PlaceFlyingArea;
  detailZones?: PlaceDetailZone[];
  detailPolygons?: { points: [number, number][]; maxZoom: number }[];
  detailTiles?: { z: number; x: number; y: number }[];
  sources?: {
    id: string;
    licence?: string;
    credit?: string | null;
    commercialRedistribution?: string;
    attributionRequired?: string;
    termsUrl?: string | null;
    vintage?: string | null;
  }[];
  release?: { shippable: boolean; reasons: string[] };
  files?: PlaceManifestFile[];
}

export type PlaceSyncState = 'synced' | 'stale' | 'unshipped';

export interface BuiltPlaceInfo {
  id: string;
  slug: string;
  name: string;
  kind: string;
  icao: string | null;
  lat: number;
  lon: number;
  version: number;
  built: string;
  builder: string | null;
  builderVersion: number;
  currentBuilderVersion: number;
  needsRebuild: boolean;
  shippable: boolean;
  reasons: string[];
  syncState: PlaceSyncState;
  bundledVersion: number | null;
  bundledBuilt: string | null;
  totalBytes: number;
  dir: string;
  manifest: PlaceManifestLike;
}

export interface PoiMapSummary {
  hasPlace: boolean;
  placeSlug: string | null;
  placeBytes: number;
  placeShippable: boolean;
  placeBuilderVersion: number;
  currentBuilderVersion: number;
  placeNeedsRebuild: boolean;
  placeSyncState: PlaceSyncState | null;
  placeBundledVersion: number | null;
  hasRecipe: boolean;
  recipeSlug: string | null;
  tileJobs: number;
  inRegionRecommended: number;
}

export interface AirportMapItem {
  ident: string;
  code: string;
  iata: string;
  local: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  country: string;
  region: string;
  city: string;
  elevation_ft: number | null;
  faaSummary: {
    elevation_ft: number | null;
    use: string | null;
    pattern_altitude_ft: number | null;
    runwayCount: number;
    longestRunway: { id: string; length_ft: number | null; width_ft: number | null; surface: string | null } | null;
  } | null;
  poi: PoiMapSummary;
}

function sameManifestFiles(a?: PlaceManifestFile[], b?: PlaceManifestFile[]): boolean {
  const la = a ?? [], lb = b ?? [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) {
    if (la[i].path !== lb[i].path || la[i].bytes !== lb[i].bytes || la[i].sha256 !== lb[i].sha256) return false;
  }
  return true;
}

async function readBundledIndexVersions(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  try {
    const raw = JSON.parse(await fsp.readFile(join(WEB_PLACES_DIR, 'index.json'), 'utf8')) as {
      places?: { slug?: string; version?: number }[];
    };
    for (const p of raw.places ?? []) {
      if (p.slug && typeof p.version === 'number') map.set(p.slug, p.version);
    }
  } catch {
    /* no bundled index yet */
  }
  return map;
}

async function compareBundled(
  slug: string,
  draft: PlaceManifestLike,
  indexVersions: Map<string, number>,
): Promise<{ syncState: PlaceSyncState; bundledVersion: number | null; bundledBuilt: string | null }> {
  const mf = join(WEB_PLACES_DIR, slug, 'place.json');
  if (!existsSync(mf)) return { syncState: 'unshipped', bundledVersion: null, bundledBuilt: null };
  try {
    const bm = JSON.parse(await fsp.readFile(mf, 'utf8')) as PlaceManifestLike;
    const bundledVersion = bm.version ?? null;
    const bundledBuilt = bm.built ?? null;
    const inIndex = indexVersions.get(slug) === (draft.version ?? 1);
    const matches =
      inIndex
      && bundledVersion === (draft.version ?? 1)
      && (bm.builder ?? null) === (draft.builder ?? null)
      && sameManifestFiles(bm.files, draft.files);
    return { syncState: matches ? 'synced' : 'stale', bundledVersion, bundledBuilt };
  } catch {
    return { syncState: 'stale', bundledVersion: null, bundledBuilt: null };
  }
}

export async function loadBuiltPlaces(): Promise<BuiltPlaceInfo[]> {
  if (!existsSync(PLACES_DIR)) return [];
  const [entries, indexVersions] = await Promise.all([
    fsp.readdir(PLACES_DIR, { withFileTypes: true }).catch(() => []),
    readBundledIndexVersions(),
  ]);
  const out: BuiltPlaceInfo[] = [];
  for (const d of entries) {
    if (!d.isDirectory()) continue;
    const dir = join(PLACES_DIR, d.name);
    const mf = join(dir, 'place.json');
    try {
      const m = JSON.parse(await fsp.readFile(mf, 'utf8')) as PlaceManifestLike;
      const slug = m.slug || d.name;
      const totalBytes = (m.files ?? []).reduce((a, f) => a + (f.bytes || 0), 0);
      const idIcao = m.id?.startsWith('airport:') ? m.id.slice('airport:'.length).toUpperCase() : null;
      const builderVersion = parseBuilderVersion(m.builder);
      const bundled = await compareBundled(slug, m, indexVersions);
      out.push({
        id: m.id,
        slug,
        name: m.name || d.name,
        kind: m.kind || 'airport',
        icao: (m.airport?.icao || idIcao || null)?.toUpperCase() ?? null,
        lat: m.origin?.lat ?? 0,
        lon: m.origin?.lon ?? 0,
        version: m.version ?? 1,
        built: m.built ?? '',
        builder: m.builder ?? null,
        builderVersion,
        currentBuilderVersion: BUILDER_VERSION,
        needsRebuild: builderVersion < BUILDER_VERSION,
        shippable: m.release?.shippable ?? false,
        reasons: m.release?.reasons ?? [],
        syncState: bundled.syncState,
        bundledVersion: bundled.bundledVersion,
        bundledBuilt: bundled.bundledBuilt,
        totalBytes,
        dir,
        manifest: m,
      });
    } catch {
      /* skip non-place folders */
    }
  }
  return out.sort((a, b) => a.slug.localeCompare(b.slug));
}

function matchCodes(codes: (string | null | undefined)[]): Set<string> {
  const s = new Set<string>();
  for (const c of codes) {
    const clean = (c || '').trim().toUpperCase();
    if (!clean) continue;
    s.add(clean);
    if (clean.length === 3 && /^[A-Z0-9]{3}$/.test(clean)) s.add('K' + clean);
    if (clean.length === 4 && clean.startsWith('K')) s.add(clean.slice(1));
  }
  return s;
}

function findMatchingPlace(places: BuiltPlaceInfo[], codes: Set<string>, recipe: PlaceRecipe | undefined): BuiltPlaceInfo | null {
  for (const p of places) {
    if (p.icao && codes.has(p.icao)) return p;
    if (recipe && p.slug === recipe.slug) return p;
  }
  return null;
}

function findMatchingRecipe(codes: Set<string>, all: PlaceSettings[]): PlaceRecipe | undefined {
  for (const c of codes) {
    const r = placeLocation(c, all);
    if (r) return r;
  }
  return undefined;
}

function pointInBox(lat: number, lon: number, box: [number, number, number, number] | undefined): boolean {
  if (!box || box.length !== 4) return false;
  const [w, s, e, n] = box;
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

function matchingJobsFor(codes: Set<string>, lat: number, lon: number) {
  const hits: (ReturnType<typeof jobSummary> & { match: 'airport' | 'area' })[] = [];
  for (const job of JOBS.values()) {
    const jCode = job.manifest.airport?.code?.trim().toUpperCase();
    if (jCode && codes.has(jCode)) {
      hits.push({ ...jobSummary(job), match: 'airport' });
    } else if (pointInBox(lat, lon, job.manifest.bbox_wgs84)) {
      hits.push({ ...jobSummary(job), match: 'area' });
    }
  }
  return hits.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

function summarizeFaa(faa: FaaAirportDetail | null | undefined): AirportMapItem['faaSummary'] {
  if (!faa) return null;
  const longest = faa.runways[0] ?? null;
  return {
    elevation_ft: faa.elevation_ft,
    use: faa.use,
    pattern_altitude_ft: faa.pattern_altitude_ft,
    runwayCount: faa.runways.length,
    longestRunway: longest
      ? { id: longest.id, length_ft: longest.length_ft, width_ft: longest.width_ft, surface: longest.surface }
      : null,
  };
}

export async function enrichAirportMapItems(
  airports: AirportItem[],
  sources: TileSource[],
): Promise<AirportMapItem[]> {
  const places = await loadBuiltPlaces();
  const recSources = sources.filter((s) => s.recommended);
  const settings = listSettings();

  return airports.map((a) => {
    const codes = matchCodes([a.code, a.ident, a.local, a.iata, a.faa?.icao, a.faa?.id]);
    const recipe = findMatchingRecipe(codes, settings);
    const place = findMatchingPlace(places, codes, recipe);
    const tileJobs = matchingJobsFor(codes, a.lat, a.lon).length;
    const inRegionRecommended = recSources.filter((s) => pointInBBoxes(s.bboxes, a.lat, a.lon)).length;

    return {
      ident: a.ident,
      code: a.code,
      iata: a.iata,
      local: a.local,
      name: a.name,
      type: a.type,
      lat: a.lat,
      lon: a.lon,
      country: a.country,
      region: a.region,
      city: a.city,
      elevation_ft: a.faa?.elevation_ft ?? a.elevation_ft ?? null,
      faaSummary: summarizeFaa(a.faa),
      poi: {
        hasPlace: Boolean(place),
        placeSlug: place?.slug ?? null,
        placeBytes: place?.totalBytes ?? 0,
        placeShippable: place?.shippable ?? false,
        placeBuilderVersion: place?.builderVersion ?? 0,
        currentBuilderVersion: BUILDER_VERSION,
        placeNeedsRebuild: place?.needsRebuild ?? false,
        placeSyncState: place?.syncState ?? null,
        placeBundledVersion: place?.bundledVersion ?? null,
        hasRecipe: Boolean(recipe),
        recipeSlug: recipe?.slug ?? null,
        tileJobs,
        inRegionRecommended,
      },
    };
  });
}

/** Featured POIs (built places + recipe airports) always shown on the map at any zoom level. */
export async function listFeaturedPois(sources: TileSource[], db: DatabaseSync | null): Promise<AirportMapItem[]> {
  const places = await loadBuiltPlaces();
  const seen = new Set<string>();
  const items: AirportItem[] = [];

  const addByCode = async (code: string | null, fallback?: { name: string; lat: number; lon: number }) => {
    const key = (code || fallback?.name || '').toUpperCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    const hit = code ? await findAirportByCode(code, db) : null;
    if (hit) {
      items.push(hit);
    } else if (fallback) {
      const faa = code && db ? lookupFaaAirport(db, [code]) : null;
      items.push({
        ident: code || fallback.name,
        code: code || fallback.name,
        iata: '',
        local: faa?.id || '',
        name: fallback.name,
        type: 'small_airport',
        lat: fallback.lat,
        lon: fallback.lon,
        country: 'US',
        region: faa?.state ? `US-${faa.state}` : '',
        city: faa?.city || '',
        elevation_ft: faa?.elevation_ft ?? null,
        faa,
      });
    }
  };

  for (const p of places) {
    await addByCode(p.icao, { name: p.name, lat: p.lat, lon: p.lon });
  }
  for (const r of listSettings()) {
    if (r.code) await addByCode(r.code);
  }

  return enrichAirportMapItems(items, sources);
}

async function scanDirStats(dir: string): Promise<{ files: number; bytes: number }> {
  if (!existsSync(dir)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (!e.isFile()) continue;
    const st = await fsp.stat(join(dir, e.name)).catch(() => null);
    if (st) {
      files++;
      bytes += st.size;
    }
  }
  return { files, bytes };
}

export interface BuildCacheTileGroup {
  sourceKey: string;
  tiles: number;
  bytes: number;
  zooms: number[];
}

export interface PoiBuildCache {
  root: string;
  footprints: { dir: string; files: number; bytes: number } | null;
  landcover: { files: number; bytes: number; items: { name: string; bytes: number }[] } | null;
  tiles: BuildCacheTileGroup[];
  totalBytes: number;
}

async function scanBuildCacheForPoi(
  slug: string | null,
  lat: number,
  lon: number,
  bounds?: { south: number; west: number; north: number; east: number },
): Promise<PoiBuildCache> {
  let footprints: PoiBuildCache['footprints'] = null;
  let landcover: PoiBuildCache['landcover'] = null;
  const tiles: BuildCacheTileGroup[] = [];

  if (slug) {
    const fpDir = join(BUILD_CACHE, 'footprints', slug);
    const fp = await scanDirStats(fpDir);
    if (fp.files > 0) footprints = { dir: fpDir, ...fp };

    const lcDir = join(BUILD_CACHE, 'landcover');
    if (existsSync(lcDir)) {
      const lcEntries = await fsp.readdir(lcDir, { withFileTypes: true }).catch(() => []);
      const items: { name: string; bytes: number }[] = [];
      let lcBytes = 0;
      for (const e of lcEntries) {
        if (!e.isFile() || !e.name.startsWith(slug + '_')) continue;
        const st = await fsp.stat(join(lcDir, e.name)).catch(() => null);
        if (st) {
          items.push({ name: e.name, bytes: st.size });
          lcBytes += st.size;
        }
      }
      if (items.length) landcover = { files: items.length, bytes: lcBytes, items };
    }
  }

  // Scan cached Web Mercator tiles intersecting this POI's footprint (or ±5 km fallback)
  const km = 5;
  const dLat = km / 111.32;
  const dLon = km / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const south = bounds?.south ?? lat - dLat;
  const north = bounds?.north ?? lat + dLat;
  const west = bounds?.west ?? lon - dLon;
  const east = bounds?.east ?? lon + dLon;

  const tilesRoot = join(BUILD_CACHE, 'tiles');
  if (existsSync(tilesRoot)) {
    const srcDirs = await fsp.readdir(tilesRoot, { withFileTypes: true }).catch(() => []);
    for (const sd of srcDirs) {
      if (!sd.isDirectory()) continue;
      const srcPath = join(tilesRoot, sd.name);
      const zDirs = await fsp.readdir(srcPath, { withFileTypes: true }).catch(() => []);
      let tileCount = 0;
      let tileBytes = 0;
      const zooms: number[] = [];

      for (const zd of zDirs) {
        if (!zd.isDirectory() || !/^\d+$/.test(zd.name)) continue;
        const z = Number(zd.name);
        const maxIdx = 2 ** z - 1;
        const x0 = Math.max(0, Math.min(maxIdx, lon2x(west, z)));
        const x1 = Math.max(0, Math.min(maxIdx, lon2x(east, z)));
        const y0 = Math.max(0, Math.min(maxIdx, lat2y(north, z)));
        const y1 = Math.max(0, Math.min(maxIdx, lat2y(south, z)));
        let zCount = 0;
        const zPath = join(srcPath, zd.name);
        const yDirs = await fsp.readdir(zPath, { withFileTypes: true }).catch(() => []);
        for (const yd of yDirs) {
          if (!yd.isDirectory() || !/^\d+$/.test(yd.name)) continue;
          const y = Number(yd.name);
          if (y < y0 || y > y1) continue;
          const yPath = join(zPath, yd.name);
          const xFiles = await fsp.readdir(yPath, { withFileTypes: true }).catch(() => []);
          for (const xf of xFiles) {
            if (!xf.isFile()) continue;
            const x = Number(xf.name.split('.')[0]);
            if (!Number.isInteger(x) || x < x0 || x > x1) continue;
            const st = await fsp.stat(join(yPath, xf.name)).catch(() => null);
            if (st) {
              zCount++;
              tileCount++;
              tileBytes += st.size;
            }
          }
        }
        if (zCount > 0) zooms.push(z);
      }

      if (tileCount > 0) {
        zooms.sort((a, b) => a - b);
        tiles.push({ sourceKey: sd.name, tiles: tileCount, bytes: tileBytes, zooms });
      }
    }
  }

  const totalBytes =
    (footprints?.bytes ?? 0) +
    (landcover?.bytes ?? 0) +
    tiles.reduce((a, t) => a + t.bytes, 0);

  return { root: BUILD_CACHE, footprints, landcover, tiles, totalBytes };
}

export interface PoiQueryParams {
  code?: string;
  ident?: string;
  lat?: number;
  lon?: number;
  name?: string;
}

export async function getPoiDetail(params: PoiQueryParams, db: DatabaseSync | null) {
  const codeIn = (params.code || params.ident || '').trim();
  const airport = codeIn ? await findAirportByCode(codeIn, db) : null;
  const faaRaw = airport?.faa ?? (db && codeIn ? lookupFaaAirport(db, [codeIn]) : null);
  const ourRunways = !faaRaw && airport
    ? await getOurAirportRunways(airport.ident, { lat: airport.lat, lon: airport.lon, elevation_ft: airport.elevation_ft })
    : [];
  const faa: FaaAirportDetail | null = faaRaw ?? (ourRunways.length && airport
    ? {
      site_no: '',
      id: airport.local || airport.code || airport.ident,
      icao: airport.code || airport.ident,
      name: airport.name,
      type: airport.type,
      use: null,
      status: 'O',
      city: airport.city || null,
      state: airport.region?.startsWith('US-') ? airport.region.slice(3) : null,
      elevation_ft: airport.elevation_ft,
      pattern_altitude_ft: null,
      cycle: 'OurAirports',
      runways: ourRunways,
    }
    : null);

  const lat = airport?.lat ?? params.lat ?? 0;
  const lon = airport?.lon ?? params.lon ?? 0;
  const codes = matchCodes([params.code, params.ident, airport?.code, airport?.ident, airport?.local, airport?.iata, faa?.icao, faa?.id]);

  const places = await loadBuiltPlaces();
  const recipe = findMatchingRecipe(codes, listSettings());
  const place = findMatchingPlace(places, codes, recipe);
  const tileJobs = matchingJobsFor(codes, lat, lon);

  // SQLite assets matching this airport or place slug
  const assets: AssetRecord[] = [];
  if (db) {
    const placeKeys = new Set<string>();
    for (const c of codes) placeKeys.add(`airport:${c}`);
    if (place?.slug) placeKeys.add(`area:${place.slug}`);
    if (recipe?.slug) placeKeys.add(`area:${recipe.slug}`);
    const q = db.prepare('SELECT place, source, what, path, bytes, status, updated FROM assets WHERE place = ? ORDER BY updated DESC');
    for (const k of placeKeys) {
      const rows = q.all(k) as unknown as AssetRecord[];
      assets.push(...rows);
    }
  }

  // Nearby landmarks (within 25 km) + total landmarks count in DB
  let totalLandmarksInDb = 0;
  let nearbyLandmarks: { id: string; name: string; kind: string | null; lat: number; lon: number; size_m: number | null; dist_km: number }[] = [];
  if (db) {
    totalLandmarksInDb = (db.prepare('SELECT count(*) AS n FROM landmarks').get() as { n: number }).n;
    if (totalLandmarksInDb > 0 && Number.isFinite(lat) && Number.isFinite(lon)) {
      const dLat = 25 / 111.32;
      const dLon = 25 / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
      const rows = db
        .prepare('SELECT id, name, kind, lat, lon, size_m FROM landmarks WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? LIMIT 50')
        .all(lat - dLat, lat + dLat, lon - dLon, lon + dLon) as {
        id: string;
        name: string;
        kind: string | null;
        lat: number;
        lon: number;
        size_m: number | null;
      }[];
      nearbyLandmarks = rows
        .map((r) => ({
          ...r,
          dist_km: Math.hypot((r.lat - lat) * 111.32, (r.lon - lon) * 111.32 * Math.cos((lat * Math.PI) / 180)),
        }))
        .filter((r) => r.dist_km <= 25)
        .sort((a, b) => a.dist_km - b.dist_km);
    }
  }

  // The region for its sources: the airport's; elsewhere the nearest indexed airport's, as build-place picks.
  const region: { state: string | null; country: string | null } = faa?.state || airport?.country
    ? { state: faa?.state ?? null, country: airport?.country ?? (faa?.state ? 'US' : null) }
    : (db?.prepare(`SELECT state, country FROM airports WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
      ORDER BY (lat - ?) * (lat - ?) + (lon - ?) * (lon - ?) LIMIT 1`)
      .get(lat - 1, lat + 1, lon - 1.5, lon + 1.5, lat, lat, lon, lon) as { state: string | null; country: string | null } | undefined)
      ?? { state: null, country: 'ZZ' };
  const cache = await scanBuildCacheForPoi(place?.slug ?? recipe?.slug ?? null, lat, lon, place?.manifest.bounds);

  return {
    kind: 'airport' as const,
    code: airport?.code || faa?.icao || faa?.id || codeIn || null,
    ident: airport?.ident || faa?.icao || codeIn || null,
    iata: airport?.iata || null,
    local: airport?.local || faa?.id || null,
    name: airport?.name || place?.name || faa?.name || params.name || codeIn || 'Point of interest',
    type: airport?.type || (faa?.type ? faa.type.toLowerCase().replace(/\s+/g, '_') : null),
    city: airport?.city || faa?.city || null,
    region: airport?.region || (faa?.state ? `US-${faa.state}` : null),
    country: airport?.country || (faa ? 'US' : null),
    lat,
    lon,
    elevation_ft: faa?.elevation_ft ?? airport?.elevation_ft ?? null,
    faa,
    place: place
      ? {
          id: place.id,
          slug: place.slug,
          name: place.name,
          version: place.version,
          built: place.built,
          builder: place.builder,
          builderVersion: place.builderVersion,
          currentBuilderVersion: place.currentBuilderVersion,
          needsRebuild: place.needsRebuild,
          shippable: place.shippable,
          reasons: place.reasons,
          syncState: place.syncState,
          bundledVersion: place.bundledVersion,
          bundledBuilt: place.bundledBuilt,
          totalBytes: place.totalBytes,
          dir: place.dir,
          origin: place.manifest.origin ?? null,
          bounds: place.manifest.bounds ?? null,
          flyingArea: place.manifest.flyingArea ?? null,
          worldReach_m: place.manifest.worldReach_m ?? null,
          detailZones: place.manifest.detailZones ?? [],
          spots: place.manifest.spots ?? null,
          imagery: place.manifest.imagery ?? null,
          tileSourceId: place.manifest.files?.some(f => f.path.startsWith('tiles/imagery/'))
            ? place.manifest.sources?.find(s => db?.prepare("SELECT 1 FROM sources WHERE id = ? AND kind = 'imagery'").get(s.id))?.id
            : undefined,
          detailPolygons: place.manifest.detailPolygons ?? [],
          detailTiles: place.manifest.detailTiles ?? [],
          terrain: place.manifest.terrain ?? null,
          features: place.manifest.features ?? null,
          sources: place.manifest.sources ?? [],
          files: place.manifest.files ?? [],
        }
      : null,
    recipe: recipe
      ? {
          icao: recipe.icao,
          slug: recipe.slug,
          name: recipe.name,
          worldReach_m: recipe.worldReach_m,
          imagerySourceId: recipe.imagerySourceId ?? null,
          buildCommand: `pnpm places build ${recipe.slug}`,
        }
      : null,
    regionalFeatures: (() => {
      const reg = regionalDefaultsFor(region.state, region.country);
      const f = reg?.features?.([]);
      const reach = f && { buildings: f.buildingReach, trees: f.treeReach, water: f.waterReach };
      return reg ? { reach, label: reg.label, hasFeatures: !!reg.features, imagerySourceId: reg.imagery?.sourceId ?? null } : null;
    })(),
    recommendedBuild: (() => {
      const reg = regionalDefaultsFor(region.state, region.country);
      const baseRings = reg?.imagery?.rings ?? [
        { name: 'far', half: 2500, pixels: 2048 },
        { name: 'near', half: 1000, pixels: 2048 },
        { name: 'pilot', half: 300, pixels: 2048, centre: 'pilot' as const },
      ];
      const maxZ = reg?.imagery?.maxZoom ?? 19;
      // The same plan buildPlace.ts makes, so the map can show a build before it runs.
      const at = recipe?.origin ?? { lat: faa?.lat ?? lat, lon: faa?.lon ?? lon };
      const origin = { lat: at.lat, lon: at.lon, elevation: 0 };
      const axes = runwayAxes(origin, faa?.runways ?? []);
      const name = airport?.code || faa?.icao || 'POI';
      const [level] = flattenFor(name, axes);
      const airportRadiusM = level?.radius ?? 700;
      // Each kind's spot as the next build makes it from the settings; null with why when it can't.
      let spots: ReturnType<typeof resolveSpots> | null = null;
      let spotsError: string | null = null;
      try {
        spots = resolveSpots(recipe?.spots, axes, (recipe?.kind ?? 'airport') === 'airport');
      } catch (e) {
        spotsError = (e as Error).message;
      }
      const spawn = spots?.rcAirplane ?? null;
      const rings = resolveImageryRings(baseRings, airportRadiusM, maxZ, {}).map((r) => ({
        ...r,
        centre: r.centre === 'pilot' && spawn?.pilot ? [Math.round(spawn.pilot[0]), Math.round(spawn.pilot[2])] : [0, 0],
      }));
      const detailZone = defaultDetailZone(name, level?.x ?? 0, level?.z ?? 0, airportRadiusM, maxZ >= 16);
      return {
        origin: { lat: origin.lat, lon: origin.lon },
        airportRadius_m: Math.round(airportRadiusM),
        rings,
        detailZone,
        spots,
        spotsError,
        flyingArea: spawn?.pilot ? defaultFlyingArea(spawn.pilot) : null,
        flyingAreaHalf: FLYING_AREA_HALF,
      };
    })(),
    tileJobs,
    assets,
    cache,
    nearbyLandmarks,
    totalLandmarksInDb,
  };
}
