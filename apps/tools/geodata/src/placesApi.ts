// What the geodata UI asks about places: one row per place (built, or only saved settings),
// a place's detail, its race tracks, the build command its settings make, and what is stored.
import { spawn } from 'node:child_process';
import { existsSync, promises as fsp } from 'node:fs';
import { join, relative } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { BUILD_CACHE, DATA, PLACES_DIR, ROOT, TILES_DIR, WEB_PLACES_DIR } from './paths.ts';
import { loadBuiltPlaces, getPoiDetail, type BuiltPlaceInfo } from './poi.ts';
import { DEFAULT_BUDGET_MB, listSettings, readSettings, type PlaceKind, type PlaceSettings } from './place/settings.ts';

const TRACKS_DIR = join(ROOT, '../../../packages/core/src/data/tracks');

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
}

function kindOf(k: string | undefined): PlaceKind {
  return k === 'nature' || k === 'city' || k === 'field' ? k : 'airport';
}

/** The settings of a place, or those its last build implies when none were saved. */
export function settingsOf(slug: string, built?: BuiltPlaceInfo | null): PlaceSettings | null {
  const saved = readSettings(slug);
  if (saved) return saved;
  if (!built) return null;
  return {
    slug,
    kind: kindOf(built.kind),
    name: built.name,
    ...(built.icao ? { code: built.icao } : {}),
    lat: built.lat,
    lon: built.lon,
    created: built.built,
    updated: built.built,
  };
}

function statusOf(b: BuiltPlaceInfo | undefined): PlaceStatus {
  if (!b) return 'notBuilt';
  if (b.needsRebuild) return 'oldBuilder';
  if (b.syncState === 'stale') return 'newer';
  if (b.syncState === 'synced') return 'upToDate';
  return 'notReleased';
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
      status: statusOf(b),
      buildable: s.kind === 'airport' && Boolean(s.code),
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
  return {
    settings,
    savedSettings: Boolean(readSettings(slug)),
    status: statusOf(built ?? undefined),
    defaultBudget_mb: DEFAULT_BUDGET_MB,
    poi,
    tracks: await tracksFor(slug),
  };
}

export interface TrackInfo { id: string; layout: string | null; format: string | null; gates: number; length_m: number }

/** Race tracks made for this place in the track builder (their map is the place's slug). */
export async function tracksFor(slug: string): Promise<TrackInfo[]> {
  if (!existsSync(TRACKS_DIR)) return [];
  const out: TrackInfo[] = [];
  for (const f of await fsp.readdir(TRACKS_DIR)) {
    if (!f.endsWith('.json')) continue;
    try {
      const t = JSON.parse(await fsp.readFile(join(TRACKS_DIR, f), 'utf8')) as {
        id: string; map: string; layout?: string; format?: string; gates?: { position: number[] }[];
      };
      if (t.map !== slug) continue;
      const g = t.gates ?? [];
      let length = 0;
      for (let i = 1; i < g.length; i++) length += Math.hypot(g[i].position[0] - g[i - 1].position[0], g[i].position[2] - g[i - 1].position[2]);
      out.push({ id: t.id, layout: t.layout ?? null, format: t.format ?? null, gates: g.length, length_m: Math.round(length) });
    } catch {
      /* not a track */
    }
  }
  return out;
}

/** build-place arguments for a place's settings, plus the run's own choices. */
export function buildArgs(s: PlaceSettings, run: { world?: boolean; noCache?: boolean; clean?: boolean }): string[] {
  if (s.kind !== 'airport' || !s.code) throw new Error('The builder only builds airports so far.');
  const args = [s.code];
  if (s.imagerySourceId) args.push(`--source=${s.imagerySourceId}`);
  if (run.world !== false) args.push(s.worldReach_km !== undefined ? `--world=${s.worldReach_km}` : '--world');
  if (s.features === false) args.push('--no-features');
  if (run.noCache) args.push('--no-cache');
  if (run.clean) args.push('--clean');
  if (s.tier) args.push(`--tier=${s.tier}`);
  if (s.rings?.pilot) args.push(`--pilot-half=${Math.round(s.rings.pilot)}`);
  if (s.rings?.near) args.push(`--near-half=${Math.round(s.rings.near)}`);
  if (s.rings?.far) args.push(`--far-half=${Math.round(s.rings.far)}`);
  if (s.detailZone?.radius_m !== undefined) args.push(`--detail-radius=${Math.round(s.detailZone.radius_m)}`);
  if (s.detailZone?.maxZoom !== undefined) args.push(`--detail-zoom=${s.detailZone.maxZoom}`);
  return args;
}

export function openFolder(dir: string): void {
  const [cmd, args] = process.platform === 'win32' ? ['explorer', [dir]] : process.platform === 'darwin' ? ['open', [dir]] : ['xdg-open', [dir]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

/** Whether the game's dev server answers, for "Open in 3D" and "Fly in the game". */
export async function gameServerUp(): Promise<boolean> {
  try {
    const r = await fetch('http://127.0.0.1:5173/', { method: 'HEAD', signal: AbortSignal.timeout(800) });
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
