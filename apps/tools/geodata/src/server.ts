// f-light geodata local web server & tile fetcher UI.
// Reads sources directly from data/index.sqlite, probes coverage, estimates tile sizes,
// downloads z/x/y tiles to disk, and keeps `assets` in data/index.sqlite in sync.
import { spawn, type ChildProcess } from 'node:child_process';
import fs, { promises as fsp } from 'node:fs';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { ensureSourcesSeeded, getSource, lookupFaaAirport, openIndex, updateSource, upsertSources } from './db.ts';
import { DEFAULT_SOURCES } from './defaultSources.ts';
import { createJob, JOBS, jobSummary, listJobSummaries, loadJobs, rebuildIndex, runJob, writeConsumerDoc } from './jobs.ts';
import type { CreateJobInput } from './jobs.ts';
import {
  airportsInBounds, getNearbyNavaids, getOurAirportFrequencies, getOurAirportRunways, searchAirports,
} from './ourairports.ts';
import { CACHE, DATA, INDEX_DB, PLACES_DIR, PUBLIC_DIR, ROOT, TILES_DIR, UA } from './paths.ts';
import { airportAeroways } from './place/airportAeroways.ts';
import { saveFlyingArea } from './place/flyingArea.ts';
import { BUILDER_VERSION, ftToM } from './place/manifest.ts';
import { writePlacesIndex } from './place/placesIndex.ts';
import { getOrBakeWorldTile, type DynamicTileKind } from './place/onDemandTiles.ts';
import { SyncError, syncPlaceToWeb, type SyncPlaceResult } from './place/sync.ts';
import { enrichAirportMapItems, getPoiDetail, listFeaturedPois, loadBuiltPlaces } from './poi.ts';
import { checkSourceEdit, testPoint } from './sourceEdit.ts';
import { boxesIntersect, loadTileSourcesFromDb, publicSource, toTileSources } from './sources.ts';
import type { SourceRecord, TileSource } from './sources.ts';
import {
  estimateSelection,
  getTile,
  HttpError,
  httpErr,
  isBlankTile,
  lat2y,
  lon2x,
  probeAll,
  sleep,
  tileWgsBBox,
} from './tiles.ts';
import type { EstimateRequest } from './tiles.ts';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 8790;

let db: DatabaseSync;
let SOURCES: TileSource[] = [];
let sourcesFingerprint = '';

function reloadSourcesFromDb(): boolean {
  const next = loadTileSourcesFromDb(db);
  const fp = JSON.stringify(next);
  SOURCES = next;
  if (fp === sourcesFingerprint) return false;
  sourcesFingerprint = fp;
  return true;
}

// ---------- live reload (SSE) ----------
const BOOT_ID = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
const LIVE = new Set<ServerResponse>();

function notifyLive(msg = 'reload'): void {
  for (const res of LIVE) {
    try {
      res.write(`data: ${msg}\n\n`);
    } catch {
      LIVE.delete(res);
    }
  }
}

function watchFiles(): void {
  let pubT: ReturnType<typeof setTimeout> | undefined;
  let dbT: ReturnType<typeof setTimeout> | undefined;
  try {
    fs.watch(PUBLIC_DIR, () => {
      clearTimeout(pubT);
      pubT = setTimeout(() => notifyLive('reload'), 80);
    }).unref();
  } catch {
    /* ignore */
  }
  try {
    const dbBase = path.basename(INDEX_DB).toLowerCase();
    fs.watch(DATA, (_, fn) => {
      if (fn && !fn.toLowerCase().startsWith(dbBase)) return;
      clearTimeout(dbT);
      dbT = setTimeout(() => {
        try {
          if (reloadSourcesFromDb()) {
            console.log(`Reloaded ${SOURCES.length} tile sources from SQLite`);
            notifyLive('reload');
          }
        } catch (e) {
          console.error('SQLite reload error:', e instanceof Error ? e.message : e);
        }
      }, 200);
    }).unref();
  } catch {
    /* ignore */
  }
}

// ---------- HTTP helpers ----------
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bin': 'application/octet-stream',
  '.jsonl': 'text/plain',
  '.txt': 'text/plain',
};

interface BuildPlaceJob {
  id: string;
  icao: string;
  sourceId?: string;
  world: boolean;
  offline: boolean;
  noCache?: boolean;
  clean?: boolean;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  stage: string;
  startedAt: string;
  finishedAt?: string;
  log: string[];
  error?: string;
}
const BUILD_JOBS = new Map<string, BuildPlaceJob>();
const BUILD_PROCS = new Map<string, ChildProcess>();

function startBuildPlace(input: {
  icao: string;
  sourceId?: string;
  world?: boolean;
  features?: boolean;
  offline?: boolean;
  noCache?: boolean;
  clean?: boolean;
  pilotHalf?: number;
  nearHalf?: number;
  farHalf?: number;
  detailRadius?: number;
  detailZoom?: number;
  flyingArea?: { x: number; z: number; half_m: number } | null;
}): BuildPlaceJob {
  const icao = String(input.icao || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,10}$/.test(icao)) throw httpErr(400, 'invalid airport code');
  const id = `${Date.now().toString(36)}-${icao.toLowerCase()}`;
  const args = [path.join(ROOT, 'src', 'buildPlace.ts'), icao];
  if (input.sourceId) args.push(`--source=${input.sourceId}`);
  if (input.world) args.push('--world');
  if (input.features === false) args.push('--no-features');
  if (input.offline) args.push('--offline');
  if (input.noCache) args.push('--no-cache');
  if (input.clean) args.push('--clean');
  if (input.pilotHalf != null && Number.isFinite(input.pilotHalf) && input.pilotHalf > 0) args.push(`--pilot-half=${Math.round(input.pilotHalf)}`);
  if (input.nearHalf != null && Number.isFinite(input.nearHalf) && input.nearHalf > 0) args.push(`--near-half=${Math.round(input.nearHalf)}`);
  if (input.farHalf != null && Number.isFinite(input.farHalf) && input.farHalf > 0) args.push(`--far-half=${Math.round(input.farHalf)}`);
  if (input.detailRadius != null && Number.isFinite(input.detailRadius) && input.detailRadius >= 0) args.push(`--detail-radius=${Math.round(input.detailRadius)}`);
  if (input.detailZoom != null && Number.isFinite(input.detailZoom) && input.detailZoom >= 13) args.push(`--detail-zoom=${Math.round(input.detailZoom)}`);
  if (input.flyingArea === null) args.push('--flying-area=auto');
  else if (input.flyingArea) args.push(`--flying-area=${[input.flyingArea.x, input.flyingArea.z, input.flyingArea.half_m].map(Number).join(',')}`);
  const job: BuildPlaceJob = {
    id,
    icao,
    sourceId: input.sourceId || undefined,
    world: !!input.world,
    offline: !!input.offline,
    noCache: !!input.noCache,
    clean: !!input.clean,
    status: 'running',
    progress: 5,
    stage: 'Starting…',
    startedAt: new Date().toISOString(),
    log: [`$ node src/buildPlace.ts ${args.slice(1).join(' ')}`],
  };
  BUILD_JOBS.set(id, job);
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  BUILD_PROCS.set(id, child);
  const push = (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      job.log.push(trimmed);
      if (job.log.length > 200) job.log.shift();
      const stepMatch = /^\[step (\d+)\/(\d+)\]\s*(.+)$/.exec(trimmed);
      if (stepMatch) {
        const cur = Number(stepMatch[1]), tot = Math.max(1, Number(stepMatch[2]));
        job.stage = stepMatch[3];
        job.progress = Math.min(95, Math.max(8, Math.round(((cur - 0.5) / tot) * 95)));
      }
    }
  };
  child.stdout.on('data', push);
  child.stderr.on('data', push);
  child.on('error', (err) => {
    BUILD_PROCS.delete(id);
    if (job.status === 'cancelled') return;
    job.status = 'failed';
    job.stage = 'Failed';
    job.error = err.message;
    job.finishedAt = new Date().toISOString();
  });
  child.on('close', (code) => {
    BUILD_PROCS.delete(id);
    job.finishedAt = new Date().toISOString();
    if (job.status === 'cancelled') return;
    if (code === 0) {
      job.status = 'done';
      job.progress = 100;
      job.stage = 'Done';
    } else {
      job.status = 'failed';
      job.stage = 'Failed';
      job.error = job.log[job.log.length - 1] || `exited with code ${code}`;
    }
  });
  return job;
}

function cancelBuildPlace(id: string): BuildPlaceJob {
  const job = BUILD_JOBS.get(id);
  if (!job) throw httpErr(404, 'no such build job');
  if (job.status !== 'running') return job;
  job.status = 'cancelled';
  job.stage = 'Cancelled';
  job.finishedAt = new Date().toISOString();
  job.log.push('Build cancelled by user.');
  const proc = BUILD_PROCS.get(id);
  if (proc) {
    BUILD_PROCS.delete(id);
    try {
      proc.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
  return job;
}

interface BatchPlaceResult {
  slug: string;
  icao: string;
  name: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled';
  synced?: boolean;
  error?: string;
}

interface BatchBuildJob {
  id: string;
  mode: 'outdated' | 'all' | 'slugs';
  world: boolean;
  autoSync: boolean;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  currentIndex: number;
  total: number;
  currentSlug?: string;
  currentIcao?: string;
  stage: string;
  startedAt: string;
  finishedAt?: string;
  results: BatchPlaceResult[];
  log: string[];
}

let ACTIVE_BATCH: BatchBuildJob | null = null;
let ACTIVE_BATCH_PROC: ChildProcess | null = null;
let BATCH_CANCEL = false;

async function startBatchBuild(input: {
  mode?: 'outdated' | 'all' | 'slugs';
  slugs?: string[];
  world?: boolean;
  features?: boolean;
  noCache?: boolean;
  clean?: boolean;
  autoSync?: boolean;
}): Promise<BatchBuildJob> {
  if (ACTIVE_BATCH?.status === 'running') {
    throw httpErr(409, 'A batch build is already running.');
  }
  const mode = input.mode ?? 'outdated';
  const places = await loadBuiltPlaces();
  const slugSet = new Set((input.slugs ?? []).map((s) => s.toLowerCase()));
  const targets = places.filter((p) => {
    if (!p.icao) return false;
    if (mode === 'outdated') return p.needsRebuild;
    if (mode === 'slugs') return slugSet.has(p.slug);
    return true;
  });
  if (!targets.length) {
    throw httpErr(400, mode === 'outdated' ? 'All built places are already up to date.' : 'No built places selected.');
  }
  const world = input.world !== false;
  const autoSync = input.autoSync !== false;
  const batch: BatchBuildJob = {
    id: `batch-${Date.now().toString(36)}`,
    mode,
    world,
    autoSync,
    status: 'running',
    progress: 2,
    currentIndex: 0,
    total: targets.length,
    stage: `Queued ${targets.length} place(s)…`,
    startedAt: new Date().toISOString(),
    results: targets.map((p) => ({ slug: p.slug, icao: p.icao!, name: p.name, status: 'pending' })),
    log: [`Batch build (${mode}): ${targets.map((p) => p.icao).join(', ')}`],
  };
  ACTIVE_BATCH = batch;
  BATCH_CANCEL = false;

  const pushLog = (line: string) => {
    batch.log.push(line);
    if (batch.log.length > 250) batch.log.shift();
  };

  void (async () => {
    let anyFailed = false;
    for (let i = 0; i < targets.length; i++) {
      if (BATCH_CANCEL) {
        batch.results[i].status = 'cancelled';
        continue;
      }
      const p = targets[i];
      const item = batch.results[i];
      item.status = 'running';
      batch.currentIndex = i;
      batch.currentSlug = p.slug;
      batch.currentIcao = p.icao!;
      batch.stage = `[${i + 1}/${targets.length}] ${p.icao} — Starting…`;
      batch.progress = Math.max(2, Math.round((i / targets.length) * 100));
      pushLog(`\n=== [${i + 1}/${targets.length}] ${p.icao} (${p.slug}) ===`);

      const args = [path.join(ROOT, 'src', 'buildPlace.ts'), p.icao!];
      if (world) args.push('--world');
      if (input.features === false) args.push('--no-features');
      if (input.noCache) args.push('--no-cache');
      if (input.clean) args.push('--clean');

      const exitCode = await new Promise<number>((resolve) => {
        const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
        ACTIVE_BATCH_PROC = child;
        const onData = (chunk: Buffer) => {
          for (const raw of chunk.toString('utf8').split(/\r?\n/)) {
            const line = raw.trim();
            if (!line) continue;
            pushLog(line);
            const sm = /^\[step (\d+)\/(\d+)\]\s*(.+)$/.exec(line);
            if (sm) {
              const cur = Number(sm[1]), tot = Math.max(1, Number(sm[2]));
              batch.stage = `[${i + 1}/${targets.length}] ${p.icao} — ${sm[3]}`;
              batch.progress = Math.min(99, Math.round(((i + (cur - 0.5) / tot) / targets.length) * 100));
            }
          }
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        child.on('error', (err) => {
          pushLog(`error: ${err.message}`);
          resolve(1);
        });
        child.on('close', (code) => {
          ACTIVE_BATCH_PROC = null;
          resolve(code ?? 1);
        });
      });

      if (BATCH_CANCEL) {
        item.status = 'cancelled';
        continue;
      }
      if (exitCode !== 0) {
        item.status = 'failed';
        item.error = `exit code ${exitCode}`;
        anyFailed = true;
        pushLog(`✗ Failed ${p.icao} (exit ${exitCode})`);
        continue;
      }
      item.status = 'done';
      if (autoSync) {
        try {
          const r = await syncPlaceToWeb(p.slug);
          item.synced = true;
          pushLog(`✓ Synced ${r.slug} v${r.version} (${(r.bytes / 1e6).toFixed(2)} MB, ${r.files} files)`);
        } catch (e) {
          item.synced = false;
          pushLog(`↷ Sync skipped for ${p.slug}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    batch.finishedAt = new Date().toISOString();
    if (BATCH_CANCEL) {
      batch.status = 'cancelled';
      batch.stage = 'Cancelled';
    } else if (anyFailed) {
      batch.status = 'failed';
      batch.progress = 100;
      batch.stage = 'Finished with errors';
    } else {
      batch.status = 'done';
      batch.progress = 100;
      batch.stage = `Done (${targets.length}/${targets.length})`;
    }
  })();

  return batch;
}

function cancelBatchBuild(): BatchBuildJob | null {
  if (!ACTIVE_BATCH) return null;
  if (ACTIVE_BATCH.status !== 'running') return ACTIVE_BATCH;
  BATCH_CANCEL = true;
  ACTIVE_BATCH.log.push('Batch build cancelled by user.');
  if (ACTIVE_BATCH_PROC) {
    try {
      ACTIVE_BATCH_PROC.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
  return ACTIVE_BATCH;
}

async function syncAllPlaces(onlyNeeded = true): Promise<{
  synced: SyncPlaceResult[];
  skipped: number;
  totalBytes: number;
}> {
  const places = await loadBuiltPlaces();
  const synced: SyncPlaceResult[] = [];
  let skipped = 0, totalBytes = 0;
  for (const p of places) {
    if (!p.shippable || (onlyNeeded && p.syncState === 'synced')) {
      skipped++;
      continue;
    }
    const r = await syncPlaceToWeb(p.slug);
    synced.push(r);
    totalBytes += r.bytes;
  }
  return { synced, skipped, totalBytes };
}

function send(res: ServerResponse, code: number, body: unknown, type = 'application/json'): void {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody<T = Record<string, unknown>>(req: IncomingMessage): Promise<T> {
  return new Promise((ok, no) => {
    let b = '';
    req.on('data', (c: Buffer | string) => {
      b += c;
      if (b.length > 8e6) {
        no(httpErr(413, 'too big'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        ok((b ? JSON.parse(b) : {}) as T);
      } catch {
        no(httpErr(400, 'bad json'));
      }
    });
  });
}

let lastGeocode = 0;

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const u = new URL(req.url || '/', 'http://x');
  const p = u.pathname;
  const q = u.searchParams;

  if (req.method === 'GET' && p === '/api/live') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`retry: 500\ndata: ${BOOT_ID}\n\n`);
    LIVE.add(res);
    req.on('close', () => LIVE.delete(res));
    return;
  }

  if (req.method === 'GET' && p === '/api/sources') {
    reloadSourcesFromDb();
    return send(res, 200, SOURCES.map(publicSource));
  }
  if (req.method === 'POST' && p === '/api/sources') {
    const { fields, errors } = checkSourceEdit(await readBody(req), true);
    if (errors.length) throw httpErr(400, errors.join(' '));
    if (getSource(db, fields.id!)) throw httpErr(409, 'A source with that id already exists.');
    const kind = fields.sample_type === 'terrarium' ? 'dem' : 'imagery';
    upsertSources(db, [{ kind, coverage: '', licence: '', verification: 'unverified', ...fields } as SourceRecord]);
    reloadSourcesFromDb();
    return send(res, 200, getSource(db, fields.id!));
  }
  const srcM = p.match(/^\/api\/sources\/([^/]+)(\/test)?$/);
  if (srcM) {
    const row = getSource(db, decodeURIComponent(srcM[1]));
    if (!row) throw httpErr(404, 'no such source');
    if (req.method === 'GET' && !srcM[2]) return send(res, 200, row);
    if (req.method === 'PATCH' && !srcM[2]) {
      const { fields, errors } = checkSourceEdit(await readBody(req));
      if (errors.length) throw httpErr(400, errors.join(' '));
      updateSource(db, row.id, fields);
      reloadSourcesFromDb();
      return send(res, 200, getSource(db, row.id));
    }
    if (req.method === 'POST' && srcM[2]) {
      const [s] = toTileSources([row]);
      if (!s) throw httpErr(400, 'This source has no tile endpoint to test.');
      const at = testPoint(row, s.bboxes);
      const z = Math.min(Number(row.sample_zoom) || 15, s.maxZoom);
      const [x, y] = [lon2x(at.lon, z), lat2y(at.lat, z)];
      const t0 = Date.now();
      const r = await getTile(s, z, x, y, 1);
      return send(res, 200, {
        ...at,
        z,
        x,
        y,
        status: r.status,
        ms: Date.now() - t0,
        bytes: r.status === 'ok' ? r.buf.length : 0,
        type: r.status === 'ok' ? r.ct : undefined,
        blank: r.status === 'ok' ? isBlankTile(r.buf, r.ct) : undefined,
        error: r.status === 'failed' ? r.error : r.status === 'missing' ? 'HTTP ' + r.code : undefined,
      });
    }
  }
  if (req.method === 'GET' && p === '/api/airports') {
    return send(res, 200, await searchAirports(q.get('q') || '', db));
  }
  if (req.method === 'GET' && p === '/api/airports-in') {
    const [s, w, n, e] = ['s', 'w', 'n', 'e'].map((k) => Number(q.get(k)));
    const all = q.get('all') === '1';
    const items = await airportsInBounds(s, w, n, e, all, db);
    return send(res, 200, await enrichAirportMapItems(items, SOURCES));
  }
  if (req.method === 'GET' && p === '/api/pois') {
    return send(res, 200, await listFeaturedPois(SOURCES, db));
  }
  if (req.method === 'GET' && p === '/api/poi') {
    const lat = q.has('lat') ? Number(q.get('lat')) : undefined;
    const lon = q.has('lon') ? Number(q.get('lon')) : undefined;
    return send(
      res,
      200,
      await getPoiDetail(
        {
          code: q.get('code') || undefined,
          ident: q.get('ident') || undefined,
          name: q.get('name') || undefined,
          lat: Number.isFinite(lat) ? lat : undefined,
          lon: Number.isFinite(lon) ? lon : undefined,
        },
        db,
      ),
    );
  }

  let m: RegExpExecArray | null;
  if (req.method === 'GET' && (m = /^\/api\/faa\/([^/]+)$/.exec(p))) {
    const code = decodeURIComponent(m[1]);
    return send(res, 200, lookupFaaAirport(db, [code]));
  }

  if (req.method === 'GET' && p === '/api/geocode') {
    const wait = lastGeocode + 1100 - Date.now();
    if (wait > 0) await sleep(wait);
    lastGeocode = Date.now();
    const r = await fetch(
      'https://nominatim.openstreetmap.org/search?format=json&limit=6&q=' + encodeURIComponent(q.get('q') || ''),
      { headers: { 'User-Agent': UA } },
    );
    const items = (await r.json()) as { display_name: string; lat: string; lon: string }[];
    return send(
      res,
      200,
      items.map((o) => ({ name: o.display_name, lat: +o.lat, lon: +o.lon })),
    );
  }

  if (req.method === 'GET' && p === '/api/probe') {
    return send(res, 200, await probeAll(SOURCES, Number(q.get('lat')), Number(q.get('lon'))));
  }
  if (req.method === 'POST' && p === '/api/estimate') {
    return send(res, 200, await estimateSelection(SOURCES, await readBody<EstimateRequest>(req)));
  }
  if (req.method === 'POST' && p === '/api/jobs') {
    return send(res, 200, await createJob(SOURCES, db, await readBody<CreateJobInput>(req)));
  }
  if (req.method === 'GET' && p === '/api/jobs') return send(res, 200, listJobSummaries());

  if (req.method === 'POST' && p === '/api/build-place') {
    const body = await readBody<{
      icao: string;
      sourceId?: string;
      world?: boolean;
      features?: boolean;
      offline?: boolean;
      noCache?: boolean;
      clean?: boolean;
      pilotHalf?: number;
      nearHalf?: number;
      farHalf?: number;
      detailRadius?: number;
      detailZoom?: number;
      flyingArea?: { x: number; z: number; half_m: number } | null;
    }>(req);
    return send(res, 200, startBuildPlace(body));
  }
  if (req.method === 'GET' && p === '/api/build-place') {
    return send(res, 200, [...BUILD_JOBS.values()].reverse());
  }
  if (req.method === 'GET' && (m = /^\/api\/build-place\/([^/]+)$/.exec(p))) {
    const job = BUILD_JOBS.get(m[1]);
    if (!job) throw httpErr(404, 'no such build job');
    return send(res, 200, job);
  }
  if (req.method === 'POST' && (m = /^\/api\/build-place\/([^/]+)\/cancel$/.exec(p))) {
    return send(res, 200, cancelBuildPlace(m[1]));
  }
  if (req.method === 'GET' && p === '/api/places') {
    const list = await loadBuiltPlaces();
    return send(res, 200, {
      currentBuilderVersion: BUILDER_VERSION,
      places: list.map(({ manifest, ...rest }) => ({
        ...rest,
        imagerySource: manifest.imagery?.rings?.[0]?.sourceId ?? null,
        rings: (manifest.imagery?.rings ?? []).map((r) => ({ name: r.name, half_m: r.half_m, pixels: r.pixels })),
        detailZones: manifest.detailZones ?? [],
        hasTerrain: Boolean(manifest.terrain),
        featureKinds: manifest.features
          ? Object.entries(manifest.features).filter(([, v]) => Boolean(v)).map(([k]) => k)
          : [],
      })),
    });
  }
  if (req.method === 'POST' && (m = /^\/api\/places\/([^/]+)\/archive$/.exec(p))) {
    // Moves a built place out of the places folder (kept, not deleted) and rewrites index.json.
    const slug = decodeURIComponent(m[1]);
    const dir = path.join(PLACES_DIR, slug);
    if (!/^[\w.-]+$/.test(slug) || slug.startsWith('.') || !fs.existsSync(path.join(dir, 'place.json'))) {
      throw httpErr(404, 'no such built place');
    }
    const building = [...BUILD_JOBS.values()].some((j) => j.status === 'running') || ACTIVE_BATCH?.status === 'running';
    if (building) throw httpErr(409, 'Wait for the running build to finish.');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const archive = path.join(DATA, 'places-archive');
    const to = path.join(archive, `${slug}-${stamp}`);
    await fsp.mkdir(archive, { recursive: true });
    try {
      await fsp.rename(dir, to);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
      await fsp.cp(dir, to, { recursive: true });
      await fsp.rm(dir, { recursive: true });
    }
    writePlacesIndex(PLACES_DIR);
    return send(res, 200, { slug, archivedTo: to });
  }
  if (req.method === 'PUT' && (m = /^\/api\/places\/([^/]+)\/flying-area$/.exec(p))) {
    const building = [...BUILD_JOBS.values()].some((j) => j.status === 'running') || ACTIVE_BATCH?.status === 'running';
    if (building) throw httpErr(409, 'Wait for the running build to finish.');
    const body = await readBody<{ area: { x?: unknown; z?: unknown; half_m?: unknown } | null }>(req);
    try {
      const saved = saveFlyingArea(PLACES_DIR, decodeURIComponent(m[1]), body.area ?? null);
      return send(res, 200, { slug: saved.slug, version: saved.version, flyingArea: saved.flyingArea ?? null });
    } catch (e) {
      throw httpErr(400, e instanceof Error ? e.message : String(e));
    }
  }
  if (req.method === 'GET' && p === '/api/aeroways') {
    const lat = Number(q.get('lat') ?? NaN), lon = Number(q.get('lon') ?? NaN);
    const radius = Math.min(6000, Math.max(500, Number(q.get('radius')) || 2500));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw httpErr(400, 'lat and lon are needed');
    return send(res, 200, await airportAeroways(db, { lat, lon, elevation: 0 }, radius, Number(q.get('runway')) || 0, PLACES_DIR));
  }
  if (req.method === 'POST' && p === '/api/batch-build') {
    const body = await readBody<{
      mode?: 'outdated' | 'all' | 'slugs';
      slugs?: string[];
      world?: boolean;
      features?: boolean;
      noCache?: boolean;
      clean?: boolean;
      autoSync?: boolean;
    }>(req);
    return send(res, 200, await startBatchBuild(body));
  }
  if (req.method === 'GET' && p === '/api/batch-build') {
    return send(res, 200, ACTIVE_BATCH);
  }
  if (req.method === 'POST' && p === '/api/batch-build/cancel') {
    return send(res, 200, cancelBatchBuild());
  }
  if (req.method === 'POST' && p === '/api/sync-all') {
    const body = await readBody<{ onlyNeeded?: boolean }>(req);
    return send(res, 200, await syncAllPlaces(body.onlyNeeded !== false));
  }
  if (req.method === 'POST' && p === '/api/sync-place') {
    const body = await readBody<{ slug: string }>(req);
    return send(res, 200, await syncPlaceToWeb(body.slug));
  }

  if (req.method === 'POST' && (m = /^\/api\/jobs\/([^/]+)\/(cancel|resume)$/.exec(p))) {
    const job = JOBS.get(m[1]);
    if (!job) throw httpErr(404, 'no such job');
    if (m[2] === 'cancel') {
      job.cancel = true;
    } else if (!job.running) {
      const body = await readBody<{ override?: boolean }>(req);
      job.manifest.request.override = job.manifest.request.override || !!body.override;
      runJob(job, db).catch((e) => console.error(e));
    }
    return send(res, 200, jobSummary(job));
  }

  if (req.method === 'GET' && (m = /^\/api\/tile\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(p))) {
    const s = SOURCES.find((x) => x.id === m![1]);
    if (!s) return send(res, 404, { error: 'unknown source' });
    const [z, x, y] = [+m[2], +m[3], +m[4]];
    if (!boxesIntersect(s.bboxes, tileWgsBBox(z, x, y))) return send(res, 404, { error: 'outside source region' });
    const r = await getTile(s, z, x, y, 1);
    if (r.status !== 'ok') {
      return send(res, r.status === 'missing' ? 404 : 502, {
        error: r.status === 'failed' ? r.error : 'missing',
      });
    }
    res.writeHead(200, { 'Content-Type': r.ct, 'Cache-Control': 'max-age=3600' });
    res.end(r.buf);
    return;
  }

  if (req.method === 'GET' && p.startsWith('/dl/')) {
    const f = path.resolve(TILES_DIR, decodeURIComponent(p.slice(4)));
    if (!f.startsWith(TILES_DIR + path.sep)) return send(res, 403, { error: 'forbidden' });
    try {
      const buf = await fsp.readFile(f);
      return send(res, 200, buf, MIME[path.extname(f)] || 'application/octet-stream');
    } catch {
      return send(res, 404, { error: 'not found' });
    }
  }

  if (req.method === 'GET' && p === '/places/airports') {
    const query = (q.get('q') || '').trim();
    if (query.length < 2) return send(res, 200, []);
    const hits = (await searchAirports(query, db)).slice(0, 15);
    const out = await Promise.all(
      hits.map(async (a) => {
        const rawRunways = a.faa?.runways?.length
          ? a.faa.runways
          : await getOurAirportRunways(a.ident, { lat: a.lat, lon: a.lon, elevation_ft: a.elevation_ft });
        const [frequencies, navaids] = await Promise.all([
          getOurAirportFrequencies(a.ident),
          getNearbyNavaids(a.lat, a.lon, 55, 10),
        ]);
        const code = (a.code || a.ident).toUpperCase();
        return {
          code,
          slug: code.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          name: a.name,
          city: a.city || a.faa?.city || undefined,
          country: a.country || undefined,
          lat: a.lat,
          lon: a.lon,
          elevation_m: ftToM(a.faa?.elevation_ft ?? a.elevation_ft) ?? 0,
          ...(a.faa?.mag_var != null ? { magVar_deg: a.faa.mag_var } : {}),
          ...(a.faa?.tower_type ? { towerType: a.faa.tower_type } : {}),
          ...(a.faa?.ctaf ? { ctaf: a.faa.ctaf } : {}),
          ...(a.faa?.windsock != null ? { windsock: a.faa.windsock === 1 } : {}),
          ...(a.faa?.segmented_circle != null ? { segmentedCircle: a.faa.segmented_circle === 1 } : {}),
          ...(a.faa?.beacon ? { beacon: a.faa.beacon } : {}),
          ...(frequencies.length ? { frequencies } : {}),
          ...(navaids.length ? { navaids } : {}),
          runways: rawRunways.map((r) => ({
            id: r.id,
            length_m: ftToM(r.length_ft),
            width_m: ftToM(r.width_ft),
            surface: r.surface,
            ...(r.edge_lights ? { edgeLights: r.edge_lights } : {}),
            ends: r.ends.map((e) => ({
              id: e.id,
              lat: e.lat,
              lon: e.lon,
              displacedThreshold_m: ftToM(e.displaced_threshold_ft),
              ...('marking' in e && e.marking ? { marking: e.marking } : {}),
              ...('vgsi' in e && e.vgsi ? { vgsi: e.vgsi } : {}),
              ...('glide_angle' in e && e.glide_angle != null ? { glideAngle_deg: e.glide_angle } : {}),
              ...('approach_lights' in e && e.approach_lights ? { approachLights: e.approach_lights } : {}),
              ...('reil' in e && e.reil === 1 ? { reil: true } : {}),
              ...('ils_type' in e && e.ils_type ? { ils: e.ils_type } : {}),
              ...(e.right_traffic === 1 ? { rightTraffic: true } : {}),
            })),
          })),
        };
      }),
    );
    return send(res, 200, out);
  }

  if (req.method === 'GET' && (m = /^\/places\/tiles\/(terrain|imagery|trees|buildings|aeroways)\/(\d+)\/(\d+)\/(\d+)\.(bin|jpg)$/.exec(p))) {
    const kind = m[1] as DynamicTileKind;
    const z = +m[2], x = +m[3], y = +m[4], ext = m[5];
    const expectedExt = kind === 'imagery' ? 'jpg' : 'bin';
    if (ext !== expectedExt) return send(res, 404, { error: 'not found' });
    const f = path.resolve(PLACES_DIR, 'tiles', kind, String(z), String(x), `${y}.${ext}`);
    if (!f.startsWith(PLACES_DIR + path.sep)) return send(res, 403, { error: 'forbidden' });
    const mime = MIME[`.${ext}`] || 'application/octet-stream';
    try {
      const buf = await fsp.readFile(f);
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' });
      res.end(buf);
      return;
    } catch {
      if (process.env.GEODATA_ON_DEMAND_TILES === '0') return send(res, 404, { error: 'not found' });
      const baked = await getOrBakeWorldTile(db, kind, { z, x, y }, PLACES_DIR);
      if (!baked) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' });
      res.end(baked);
      return;
    }
  }

  if (req.method === 'GET' && p.startsWith('/places/')) {
    const f = path.resolve(PLACES_DIR, decodeURIComponent(p.slice(8)));
    if (!f.startsWith(PLACES_DIR + path.sep)) return send(res, 403, { error: 'forbidden' });
    try {
      const buf = await fsp.readFile(f);
      return send(res, 200, buf, MIME[path.extname(f)] || 'application/octet-stream');
    } catch {
      return send(res, 404, { error: 'not found' });
    }
  }

  if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
    return send(res, 200, await fsp.readFile(path.join(PUBLIC_DIR, 'index.html')), MIME['.html']);
  }

  if (req.method === 'GET' && p === '/mapLayers.js') {
    return send(res, 200, await fsp.readFile(path.join(PUBLIC_DIR, 'mapLayers.js')), MIME['.js']);
  }

  return send(res, 404, { error: 'not found' });
}

function listen(server: http.Server, startPort: number, host: string, maxTries = 20): Promise<number> {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const onErr = (err: NodeJS.ErrnoException) => {
      if (err.code !== 'EADDRINUSE' || tries > maxTries) {
        server.off('listening', onOk);
        return reject(err);
      }
      tries++;
      const next = tries <= maxTries && startPort + tries <= 65535 ? startPort + tries : 0;
      server.listen(next, host);
    };
    const onOk = () => {
      server.off('error', onErr);
      resolve((server.address() as AddressInfo).port);
    };
    server.on('error', onErr);
    server.once('listening', onOk);
    server.listen(startPort, host);
  });
}

function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

async function shouldOpenBrowser(): Promise<boolean> {
  if (!process.argv.includes('--open')) return false;
  await fsp.mkdir(CACHE, { recursive: true });
  const f = path.join(CACHE, '.opened');
  const tag = String(process.ppid);
  const prev = await fsp.readFile(f, 'utf8').catch(() => '');
  if (prev === tag) return false;
  await fsp.writeFile(f, tag).catch(() => {});
  return true;
}

async function main(): Promise<void> {
  db = openIndex();
  ensureSourcesSeeded(db, DEFAULT_SOURCES);
  reloadSourcesFromDb();
  await fsp.mkdir(TILES_DIR, { recursive: true });
  await writeConsumerDoc();
  await loadJobs(SOURCES, db);
  await rebuildIndex();

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      const code = e instanceof HttpError || e instanceof SyncError ? e.code : 500;
      const msg = e instanceof Error ? e.message : String(e);
      send(res, code, { error: msg });
    });
  });

  const shutdown = () => {
    for (const r of LIVE) {
      try {
        r.end();
      } catch {
        /* ignore */
      }
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 300).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  const port = await listen(server, PORT, HOST);
  watchFiles();
  const url = `http://${HOST}:${port}`;
  console.log(
    `f-light geodata UI: ${url}${port !== PORT ? ` (port ${PORT} was in use)` : ''}\n` +
      `Sources: ${SOURCES.length} tile-capable (${INDEX_DB})\n` +
      `Tiles: ${TILES_DIR}`,
  );
  if (await shouldOpenBrowser()) openBrowser(url);
}

main();
