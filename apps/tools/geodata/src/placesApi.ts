// What the geodata UI asks about places: one row per place (built, or only saved settings),
// a place's detail, its race tracks, the build command its settings make, and what is stored.
import { spawn } from 'node:child_process';
import { existsSync, promises as fsp, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { BUILD_CACHE, DATA, PLACES_DIR, ROOT, TILES_DIR, WEB_PLACES_DIR } from './paths.ts';
import { loadBuiltPlaces, getPoiDetail, type BuiltPlaceInfo } from './poi.ts';
import { PLACE_SCHEMA, type PlaceManifest } from './place/manifest.ts';
import { TERRAIN_HALF } from './place/terrain.ts';
import { planAreas, starterAreas } from './place/sharpAreas.ts';
import { resolveSourcesById } from './place/worldImagery.ts';
import { tileName, TIER_MAX_ZOOM } from './place/simCore.ts';
import { FEATURE_FILES } from './place/features.ts';
import { resolveSpots, runwayAxes } from './place/plan.ts';
import { imageryForSource, resolveImageryRings } from './place/recipes.ts';
import {
  DEFAULT_BUDGET_MB, DEFAULT_WORLD_KM, listSettings, readSettings, saveSettings, settingsFromManifest,
  type PlaceKind, type PlaceSettings,
} from './place/settings.ts';

import { deliveryPlan, releasedContent, targetRevision } from '../../delivery.ts';
import { BUILD_TARGETS } from '../../../../packages/core/src/place.ts';
import { mapLibrary } from '../../mapLibrary.ts';
import { library, trackStore } from '../../trackLibrary.ts';
import { MAPS } from '../../../../packages/core/src/maps.ts';
import type { BuildTarget, PlaceIndex } from '../../../../packages/core/src/place.ts';
import { parseTrack } from '../../../../packages/core/src/race/track.ts';
import { contentCatalogue, type ContentRow } from './contentCatalogue.ts';

/** One plain status for a place, named after its build (design/README.md, Published vs bundled). */
export type PlaceStatus = 'notBuilt' | 'oldBuilder' | 'newer' | 'upToDate' | 'notReleased';

export interface PlaceRow {
  slug: string;
  name: string;
  kind: PlaceKind;
  code: string | null;
  lat: number;
  lon: number;
  status: PlaceStatus;
  /** The builder can make this place (only airports today). */
  buildable: boolean;
  version: number | null;
  builderVersion: number | null;
  bundledVersion: number | null;
  shippable: boolean | null;
  reasons: string[];
  imagerySource: string | null;
  tier: string;
  totalBytes: number;
  budget_mb: number;
  updated: string;
  hasSettings: boolean;
  online: boolean;
  /** The builds that carry it offline, from its settings. */
  bundleIn: BuildTarget[];
}

/** The settings of a place, or what its last build chose when none were saved (a place built before settings). */
export function settingsOf(slug: string, built?: BuiltPlaceInfo | null): PlaceSettings | null {
  const saved = readSettings(slug);
  if (saved) return saved;
  if (!built) return null;
  return settingsFromManifest(JSON.parse(readFileSync(join(built.dir, 'place.json'), 'utf8')) as PlaceManifest);
}

/** Saves the settings settingsOf implies, so the builder and later edits start from them. */
export function ensureSettings(slug: string, built?: BuiltPlaceInfo | null): PlaceSettings | null {
  const st = settingsOf(slug, built);
  return st && !readSettings(slug) ? saveSettings(slug, {}, st) : st;
}

/** Online serves the latest build (this tool's index in dev), so an online place is never behind. */
function statusOf(b: BuiltPlaceInfo | undefined, online: boolean): PlaceStatus {
  if (!b) return 'notBuilt';
  if (b.needsRebuild) return 'oldBuilder';
  if (b.syncState === 'stale') return 'newer';
  if (b.syncState === 'synced' || online) return 'upToDate';
  return 'notReleased';
}

/** Whether the dev places index lists this place: published, or bundled in the app. */
export function isListed(slug: string, built: BuiltPlaceInfo | undefined): boolean {
  if (built && built.manifest.schema !== PLACE_SCHEMA) return false; // the game can't read it: rebuild first
  return Boolean(settingsOf(slug, built)?.online) || (built !== undefined && built.syncState !== 'unshipped');
}

export async function listPlaceRows(): Promise<PlaceRow[]> {
  const built = await loadBuiltPlaces();
  const bySlug = new Map(built.map((b) => [b.slug, b]));
  const slugs = new Set([...bySlug.keys(), ...listSettings().map((s) => s.slug)]);
  const rows: PlaceRow[] = [];
  for (const slug of slugs) {
    const b = bySlug.get(slug);
    const s = settingsOf(slug, b);
    if (!s) continue;
    const m = b?.manifest as (BuiltPlaceInfo['manifest'] & { tier?: string }) | undefined;
    rows.push({
      slug,
      name: s.name,
      kind: s.kind,
      code: s.code ?? null,
      lat: s.lat,
      lon: s.lon,
      status: statusOf(b, Boolean(s.online)),
      online: isListed(slug, b),
      buildable: s.kind !== 'airport' || Boolean(s.code),
      version: b?.version ?? null,
      builderVersion: b?.builderVersion ?? null,
      bundledVersion: b?.bundledVersion ?? null,
      shippable: b ? b.shippable : null,
      reasons: b?.reasons ?? [],
      imagerySource: s.imagerySourceId ?? m?.imagery?.rings?.[0]?.sourceId ?? null,
      tier: s.tier ?? m?.tier ?? 'high',
      totalBytes: b?.totalBytes ?? 0,
      budget_mb: s.budget_mb ?? DEFAULT_BUDGET_MB,
      updated: [b?.built ?? '', readSettings(slug)?.updated ?? ''].sort().at(-1) ?? '',
      hasSettings: Boolean(readSettings(slug)),
      bundleIn: s.bundleIn ?? [],
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** Everything a place's page shows: settings, the last build, the airport, and its tracks. */
export async function placeDetail(slug: string, db: DatabaseSync) {
  const built = (await loadBuiltPlaces()).find((b) => b.slug === slug) ?? null;
  const settings = settingsOf(slug, built);
  if (!settings) return null;
  const poi = await getPoiDetail(
    { code: settings.code, ident: settings.code, name: settings.name, lat: settings.lat, lon: settings.lon },
    db,
  );
  // Each kind's spot as the next build makes it, from these settings (the POI lookup knows only airports).
  const rb = poi.recommendedBuild;
  const airport = settings.kind === 'airport';
  const axes = airport ? runwayAxes({ ...rb.origin, elevation: 0 }, poi.faa?.runways ?? []) : [];
  try {
    rb.spots = resolveSpots(settings.spots, axes, airport);
    rb.spotsError = null;
  } catch (e) {
    rb.spots = null;
    rb.spotsError = (e as Error).message;
  }
  const native = settings.imagerySourceId ? resolveSourcesById(db, [settings.imagerySourceId])[0]?.maxZoom : undefined;
  return {
    native,
    spotAreas: rb.spots ? starterAreas(settings.kind, settings.tier ?? 'high', axes, rb.spots, true) : [],
    starters: rb.spots ? starterAreas(settings.kind, settings.tier ?? 'high', axes, rb.spots) : [],
    tierCap: TIER_MAX_ZOOM[settings.tier ?? 'high'],
    settings,
    savedSettings: Boolean(readSettings(slug)),
    status: statusOf(built ?? undefined, Boolean(settings.online)),
    /** In the places index: published, or bundled (which needs published). */
    online: isListed(slug, built ?? undefined),
    defaultBudget_mb: DEFAULT_BUDGET_MB,
    defaultWorld_km: DEFAULT_WORLD_KM,
    poi,
    tracks: await tracksFor(slug),
    estimate: await estimateNextBuild(settings, rb.airportRadius_m ?? 700, rb.origin, native),
  };
}

/** A file the next build will likely write, and its likely size. */
export interface EstimatedFile { path: string; bytes: number }

const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : undefined);
const readBuilt = (b: BuiltPlaceInfo) => {
  try {
    return JSON.parse(readFileSync(join(b.dir, 'place.json'), 'utf8')) as PlaceManifest;
  } catch {
    return undefined;
  }
};

/**
 * The next build's files and sizes before building: the rings its settings make (bytes per pixel
 * from this place's build, else the median of every build), and terrain and scenery as this
 * place's last build had them, else the median of other builds. Photo rings keep their pixels when
 * they grow, so their size barely moves; the photos' source and the scenery switch are what count.
 */
export async function estimateNextBuild(s: PlaceSettings, airportRadius_m: number, origin = s.origin ?? { lat: s.lat, lon: s.lon }, native?: number): Promise<{ files: EstimatedFile[]; fromOthers: boolean }> {
  const all = (await loadBuiltPlaces()).map((b) => ({ slug: b.slug, m: readBuilt(b) })).filter((x) => x.m) as { slug: string; m: PlaceManifest }[];
  const mine = all.find((x) => x.slug === s.slug)?.m;
  const sizeIn = (m: PlaceManifest, path: string) => m.files.find((f) => f.path === path)?.bytes;
  let fromOthers = false;
  const typical = (path: string, fallback: number) => {
    const own = mine && sizeIn(mine, path);
    if (own !== undefined) return own;
    fromOthers = true;
    return median(all.flatMap((x) => sizeIn(x.m, path) ?? [])) ?? fallback;
  };
  const perPixel = (m: PlaceManifest) => (m.imagery?.rings ?? []).flatMap((r) => {
    const bytes = sizeIn(m, r.file);
    return bytes && r.pixels ? [bytes / r.pixels ** 2] : [];
  });
  const files: EstimatedFile[] = [];
  if (s.sharpAreas?.length) {
    const plan = planAreas({ ...origin, elevation: 0 }, s.sharpAreas, s.tier, native, TERRAIN_HALF, s.includeIntermediateZooms);
    for (const [prefix, tiles, suffix, fallback] of [
      ['tiles/imagery/', plan.photos, '.jpg', 50000], ['tiles/terrain/', plan.terrain, '.bin', 16000],
    ] as const) {
      const own = new Map(mine?.files.filter(f => f.path.startsWith(prefix)).map(f => [f.path, f.bytes]));
      const typical = median([...own.values()]) ?? median(all.flatMap(x => x.m.files.filter(f => f.path.startsWith(prefix)).map(f => f.bytes))) ?? fallback;
      for (const tile of tiles) {
        const path = prefix + tileName(tile) + suffix;
        if (!own.has(path)) fromOthers = true;
        const pixels = suffix === '.jpg' ? plan.photoPixels.get(tileName(tile))! : 512;
        files.push({ path, bytes: own.get(path) ?? Math.round(typical * (pixels / 512) ** 2) });
      }
    }
  } else if (s.imagerySourceId) {
    const plan = imageryForSource(s.imagerySourceId);
    const rings = resolveImageryRings(plan.rings, airportRadius_m, plan.maxZoom, {
      overrides: { pilotHalf: s.rings?.pilot, nearHalf: s.rings?.near, farHalf: s.rings?.far },
    });
    const ownRate = mine && mine.imagery?.rings[0]?.sourceId === s.imagerySourceId ? median(perPixel(mine)) : undefined;
    if (ownRate === undefined) fromOthers = true;
    const rate = ownRate ?? median(all.flatMap((x) => perPixel(x.m))) ?? 0.45;
    for (const r of rings) files.push({ path: `${r.name}.jpg`, bytes: Math.round(r.pixels ** 2 * rate) });
  }
  files.push({ path: 'terrain.bin', bytes: typical('terrain.bin', 1_500_000) });
  if (s.features !== false) {
    for (const f of Object.values(FEATURE_FILES)) files.push({ path: f, bytes: typical(f, 0) });
  }
  files.push({ path: 'ATTRIBUTION.txt', bytes: typical('ATTRIBUTION.txt', 1500) });
  return { files: files.filter((f) => f.bytes > 0), fromOthers };
}

/** Everything that can be released, for the Releases page (contentCatalogue.ts). */
export async function contentRows(): Promise<ContentRow[]> {
  const index = JSON.parse(readFileSync(join(WEB_PLACES_DIR, 'index.json'), 'utf8')) as PlaceIndex;
  const complete = (track: unknown) => {
    try {
      parseTrack(track);
      return true;
    } catch {
      return false;
    }
  };
  const rows = contentCatalogue({
    places: await listPlaceRows(),
    released: index.places,
    maps: MAPS.map((m) => ({ id: m.id, name: m.id, objects: (m.objects?.objects.length ?? 0) + (m.objects?.roads.length ?? 0) })),
    layers: mapLibrary(join(ROOT, '../../..')).map(({ layer, base, draft, stale, paired }) => ({
      id: layer.map, draft, stale, paired, released: !!base, objects: layer.objects.length + layer.roads.length,
    })),
    tracks: library(trackStore(join(ROOT, '../../..'))).map(({ track, draft, released, stale }) => ({
      id: track.id, map: track.map, draft, released, stale, complete: complete(track), objects: track.scenery?.objects.length ?? 0,
    })),
  });
  const source = releasedContent(join(ROOT, '../../..'), index);
  const revision = targetRevision(source, index);
  const plans = BUILD_TARGETS.map(target => ({ target, ...deliveryPlan(index, source, target) }));
  for (const row of rows) {
    const file = source.payloads.find(f => f.key === row.key);
    if (file) {
      row.requested = file.bundleIn;
      const models = source.payloads.filter(p => p.key.startsWith('asset:') && file.requires.some(r => r.key === p.key));
      row.models = models.map(p => p.key.slice('asset:'.length));
      row.bytes = models.reduce((n, p) => n + p.bytes, file.bytes);
      row.revision = revision;
    }
    if (file || (row.type === 'place' && index.places.some(p => p.slug === row.id))) {
      row.bundleIn = plans.filter(p => p.selected.has(row.key)).map(p => p.target);
    }
  }
  return rows;
}

export interface TrackInfo {
  draft: boolean;
  /** The game has this track (with a draft: an older version of it). */
  released: boolean;
  /** The released file changed after the draft began. */
  stale: boolean;
  /** Race-only objects. */
  objects: number;
  id: string; layout: string | null; format: string | null; gates: number; length_m: number;
  /** Gate centres [x, z] in the place's frame, in race order. */
  path: [number, number][];
}

/** Race tracks made for this place in the track builder (their map is the place's slug). */
export async function tracksFor(slug: string, store = trackStore(join(ROOT, '../../..'))): Promise<TrackInfo[]> {
  const out: TrackInfo[] = [];
  for (const { track, draft, released, stale } of library(store)) {
    if (track.map !== slug) continue;
    const gates = new Map(track.gates.map(g => [g.id, g.position]));
    const points = track.sequence.map(step => gates.get(step.gate)!);
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]);
    }
    out.push({
      id: track.id, draft, released, stale, objects: track.scenery?.objects.length ?? 0, layout: track.layout, format: track.format, gates: track.gates.length,
      length_m: Math.round(length),
      path: points.map(([x, , z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]),
    });
  }
  return out;
}

/** build-place arguments: the builder reads the place's settings file; these are the run's own choices. */
export function buildArgs(s: PlaceSettings, run: { world?: boolean; noCache?: boolean; clean?: boolean }): string[] {
  if (s.kind === 'airport' && !s.code) throw new Error('An airport needs its code.');
  const args = [s.slug];
  if (run.world !== false) args.push('--world');
  if (run.noCache) args.push('--no-cache');
  if (run.clean) args.push('--clean');
  return args;
}

export function openFolder(dir: string): void {
  const [cmd, args] = process.platform === 'win32' ? ['explorer', [dir]] : process.platform === 'darwin' ? ['open', [dir]] : ['xdg-open', [dir]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

/** Whether a dev server on this computer answers: the game (5173, for "Open in 3D" and "Fly in the game") or the track builder (5180). */
export async function serverUp(port: number): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`, { method: 'HEAD', signal: AbortSignal.timeout(800) });
    return r.status < 500;
  } catch {
    return false;
  }
}

// ---------- storage ----------

interface DirSize { bytes: number; files: number }

async function dirSize(dir: string): Promise<DirSize> {
  const out = { bytes: 0, files: 0 };
  if (!existsSync(dir)) return out;
  const entries = await fsp.readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  for (const e of entries) {
    if (!e.isFile()) continue;
    const st = await fsp.stat(join(e.parentPath, e.name)).catch(() => null);
    if (st) {
      out.bytes += st.size;
      out.files++;
    }
  }
  return out;
}

export interface StorageReport {
  data: string;
  total: number;
  parts: { key: 'photos' | 'terrain' | 'places' | 'raw' | 'other'; bytes: number }[];
  cache: { source: string; kind: 'terrain' | 'photos'; zooms: number[]; bytes: number; files: number; usedBy: string[] }[];
  scanned: string;
}

let storageMemo: { at: number; report: StorageReport } | null = null;

/** Sizes of what data/ holds; walks the cache, so it is kept for a minute unless refreshed. */
export async function storageReport(refresh = false): Promise<StorageReport> {
  if (!refresh && storageMemo && Date.now() - storageMemo.at < 60_000) return storageMemo.report;
  const built = await loadBuiltPlaces();
  const tilesRoot = join(BUILD_CACHE, 'tiles');
  const cache: StorageReport['cache'] = [];
  if (existsSync(tilesRoot)) {
    for (const d of await fsp.readdir(tilesRoot, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const dir = join(tilesRoot, d.name);
      const zooms = (await fsp.readdir(dir)).filter((z) => /^\d+$/.test(z)).map(Number).sort((a, b) => a - b);
      const size = await dirSize(dir);
      const terrain = d.name === 'terrarium';
      const usedBy = built
        .filter((b) => terrain ? Boolean(b.manifest.terrain) : (b.manifest.sources ?? []).some((s) => s.id === d.name))
        .map((b) => b.slug);
      cache.push({ source: d.name, kind: terrain ? 'terrain' : 'photos', zooms, ...size, usedBy });
    }
  }
  const sum = (k: 'terrain' | 'photos') => cache.filter((c) => c.kind === k).reduce((n, c) => n + c.bytes, 0);
  const places = await dirSize(PLACES_DIR);
  const raw = await dirSize(TILES_DIR);
  const all = await dirSize(DATA);
  const known = sum('photos') + sum('terrain') + places.bytes + raw.bytes;
  const report: StorageReport = {
    data: DATA,
    total: all.bytes,
    parts: [
      { key: 'photos', bytes: sum('photos') },
      { key: 'terrain', bytes: sum('terrain') },
      { key: 'places', bytes: places.bytes },
      { key: 'raw', bytes: raw.bytes },
      { key: 'other', bytes: Math.max(0, all.bytes - known) },
    ],
    cache: cache.sort((a, b) => b.bytes - a.bytes),
    scanned: new Date().toISOString(),
  };
  storageMemo = { at: Date.now(), report };
  return report;
}

/** Deletes a source's cached tiles when no built place uses them. */
export async function deleteUnusedCache(source: string): Promise<void> {
  const report = await storageReport(true);
  const entry = report.cache.find((c) => c.source === source);
  if (!entry) throw new Error('No such cached source.');
  if (entry.usedBy.length) throw new Error(`Still used by ${entry.usedBy.join(', ')}.`);
  const dir = join(BUILD_CACHE, 'tiles', source);
  if (relative(join(BUILD_CACHE, 'tiles'), dir).startsWith('..')) throw new Error('forbidden');
  await fsp.rm(dir, { recursive: true, force: true });
  storageMemo = null;
}

/** Removes a place from the app's bundled places (apps/web/public/places) and its index.json. */
export async function unbundlePlace(slug: string): Promise<void> {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error('invalid place slug');
  await fsp.rm(join(WEB_PLACES_DIR, slug), { recursive: true, force: true });
  const indexPath = join(WEB_PLACES_DIR, 'index.json');
  try {
    const index = JSON.parse(await fsp.readFile(indexPath, 'utf8')) as { places?: { slug: string }[]; generated?: string };
    index.places = (index.places ?? []).filter((p) => p.slug !== slug);
    index.generated = new Date().toISOString();
    await fsp.writeFile(indexPath, JSON.stringify(index, null, 2) + '\n');
  } catch {
    /* no bundled index */
  }
}
