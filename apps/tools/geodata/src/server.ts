// f-light geodata local web server & tile fetcher UI.
// Reads sources directly from data/index.sqlite, probes coverage, estimates tile sizes,
// downloads z/x/y tiles to disk, and keeps `assets` in data/index.sqlite in sync.
import { readSource, setTargets } from '../../delivery.ts';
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
import { CACHE, DATA, INDEX_DB, PLACES_DIR, ROOT, TILES_DIR, UA } from './paths.ts';
import {
  buildArgs, deleteUnusedCache, ensureSettings, contentRows, isListed, listPlaceRows, openFolder, placeDetail, serverUp, settingsOf, storageReport,
} from './placesApi.ts';
import { deleteSettings, readSettings, saveSettings, slugFor, type PlaceSettings, type SettingsPatch } from './place/settings.ts';
import { airportAeroways } from './place/airportAeroways.ts';
import { editPlace } from './place/edits.ts';
import { saveFlyingArea } from './place/flyingArea.ts';
import { BUILDER_VERSION, ftToM, type BuildTarget } from './place/manifest.ts';
import { writePlacesIndex } from './place/placesIndex.ts';
import { playerState, releaseToPlayers, undoRelease, withdraw } from './place/playerRelease.ts';
import { cacheControlOf } from './place/releaseStore.ts';
import { R2_FILE } from './place/r2Store.ts';
import { addressOf, isStoreId, STORES } from './place/stores.ts';
import { getOrBakeWorldTile, keptWorldTile, type DynamicTileKind } from './place/onDemandTiles.ts';
import { SyncError, syncPlaceToWeb, unbundlePlace } from './place/sync.ts';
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
import { allowDevice } from 'web-dev-dashboard/guard';

// On the LAN too; anyone but this PC must be paired with the developer dashboard (allowDevice).
const HOST = '0.0.0.0';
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
  let dbT: ReturnType<typeof setTimeout> | undefined;
  try {
    const dbBase = path.basename(INDEX_DB).toLowerCase();
    fs.watch(DATA, (_, fn) => {
      if (fn && !fn.toLowerCase().startsWith(dbBase)) return;
      clearTimeout(dbT);
      dbT = setTimeout(() => {
        try {
          if (reloadSourcesFromDb()) {
            console.log(`Reloaded ${SOURCES.length} tile sources from SQLite`);
            notifyLive('sources');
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
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

interface BuildPlaceJob {
  id: string;
  slug: string;
  icao: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  stage: string;
  /** The builder's steps as they start: [step n/m] lines. */
  steps: { name: string; at: string }[];
  startedAt: string;
  finishedAt?: string;
  log: string[];
  error?: string;
}
const BUILD_JOBS = new Map<string, BuildPlaceJob>();
const BUILD_PROCS = new Map<string, ChildProcess>();

const anyBuildRunning = () => [...BUILD_JOBS.values()].some((j) => j.status === 'running') || ACTIVE_BATCH?.status === 'running';

/** Runs build-place for a place with the arguments its settings make (placesApi.ts buildArgs). */
function startBuildPlace(slug: string, args: string[]): BuildPlaceJob {
  if (anyBuildRunning()) throw httpErr(409, 'Another build is running. Wait for it, or stop it first.');
  const id = `${Date.now().toString(36)}-${slug}`;
  const argv = [path.join(ROOT, 'src', 'buildPlace.ts'), ...args];
  const job: BuildPlaceJob = {
    id,
    slug,
    icao: args[0],
    status: 'running',
    progress: 3,
    stage: '',
    steps: [],
    startedAt: new Date().toISOString(),
    log: [`$ pnpm build-place ${args.join(' ')}`],
  };
  BUILD_JOBS.set(id, job);
  const child = spawn(process.execPath, argv, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  BUILD_PROCS.set(id, child);
  const push = (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      job.log.push(trimmed);
      if (job.log.length > 400) job.log.shift();
      const stepMatch = /^\[step (\d+)\/(\d+)\]\s*(.+)$/.exec(trimmed);
      if (stepMatch) {
        const cur = Number(stepMatch[1]), tot = Math.max(1, Number(stepMatch[2]));
        job.stage = stepMatch[3];
        job.steps.push({ name: stepMatch[3], at: new Date().toISOString() });
        job.progress = Math.min(95, Math.max(5, Math.round(((cur - 0.5) / tot) * 95)));
      }
    }
  };
  child.stdout.on('data', push);
  child.stderr.on('data', push);
  child.on('error', (err) => {
    BUILD_PROCS.delete(id);
    if (job.status === 'cancelled') return;
    job.status = 'failed';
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
    } else {
      job.status = 'failed';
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
/** How a batch names a place: its airport code, or its slug (a field or a nature place has none). */
const codeOf = (p: { icao: string | null; slug: string }) => p.icao ?? p.slug;
let ACTIVE_BATCH_PROC: ChildProcess | null = null;
let BATCH_CANCEL = false;

async function startBatchBuild(input: {
  mode?: 'outdated' | 'all' | 'slugs';
  slugs?: string[];
  world?: boolean;
  noCache?: boolean;
  clean?: boolean;
  autoSync?: boolean;
}): Promise<BatchBuildJob> {
  if (anyBuildRunning()) {
    throw httpErr(409, 'A build is already running.');
  }
  const mode = input.mode ?? 'outdated';
  const places = await loadBuiltPlaces();
  const slugSet = new Set((input.slugs ?? []).map((s) => s.toLowerCase()));
  const targets = places.filter((p) => {
    if (!settingsOf(p.slug, p)) return false;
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
    results: targets.map((p) => ({ slug: p.slug, icao: codeOf(p), name: p.name, status: 'pending' })),
    log: [`Batch build (${mode}): ${targets.map(codeOf).join(', ')}`],
  };
  ACTIVE_BATCH = batch;
  BATCH_CANCEL = false;

  const pushLog = (line: string) => {
    batch.log.push(line);
    if (batch.log.length > 250) batch.log.shift();
  };

  (async () => {
    let anyFailed = false;
    for (let i = 0; i < targets.length; i++) {
      if (BATCH_CANCEL) {
        batch.results[i].status = 'cancelled';
        continue;
      }
      const p = targets[i];
      const code = codeOf(p);
      const item = batch.results[i];
      item.status = 'running';
      batch.currentIndex = i;
      batch.currentSlug = p.slug;
      batch.currentIcao = code;
      batch.stage = `[${i + 1}/${targets.length}] ${code} — Starting…`;
      batch.progress = Math.max(2, Math.round((i / targets.length) * 100));
      pushLog(`\n=== [${i + 1}/${targets.length}] ${code} (${p.slug}) ===`);

      let args: string[];
      try {
        args = [path.join(ROOT, 'src', 'buildPlace.ts'), ...buildArgs(ensureSettings(p.slug, p)!, { world, noCache: input.noCache, clean: input.clean })];
      } catch (e) {
        // This place only (an airport without its code): the batch goes on.
        item.status = 'failed';
        item.error = e instanceof Error ? e.message : String(e);
        anyFailed = true;
        pushLog(`✗ ${code}: ${item.error}`);
        continue;
      }
      const wasBundled = p.syncState !== 'unshipped';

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
              batch.stage = `[${i + 1}/${targets.length}] ${code} — ${sm[3]}`;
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
        pushLog(`✗ Failed ${code} (exit ${exitCode})`);
        continue;
      }
      item.status = 'done';
      // Released again only where it already was: a draft is never bundled by a batch.
      if (autoSync && wasBundled) {
        try {
          const r = syncPlaceToWeb(p.slug);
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
  })().catch((error) => {
    batch.status = 'failed';
    batch.stage = String(error);
    batch.finishedAt = new Date().toISOString();
    pushLog(String(error));
  });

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
  if (req.method === 'GET' && p === '/api/source-rows') {
    // Every source, with or without tiles (elevation, buildings, land cover), for the Sources page.
    return send(res, 200, db.prepare('SELECT * FROM sources ORDER BY name').all());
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
  if (req.method === 'GET' && p === '/api/game') {
    const [up, builderUp] = await Promise.all([serverUp(5173), serverUp(5180)]);
    return send(res, 200, { up, builderUp });
  }
  if (req.method === 'PUT' && p === '/api/content/targets') {
    const body = await readBody<{ key: string; targets: Parameters<typeof setTargets>[2]; revision: string }>(req);
    try {
      setTargets(path.resolve(ROOT, '../../..'), body.key, body.targets, body.revision);
      return send(res, 200, { ok: true });
    } catch (e) {
      return send(res, e instanceof Error && e.message === 'conflict' ? 409 : 400, { error: String(e) });
    }
  }
  if (req.method === 'GET' && p === '/api/content') {
    return send(res, 200, await contentRows());
  }
  if (req.method === 'GET' && p === '/api/places') {
    return send(res, 200, {
      currentBuilderVersion: BUILDER_VERSION,
      places: await listPlaceRows(),
      batch: ACTIVE_BATCH,
      builds: [...BUILD_JOBS.values()].filter((j) => j.status === 'running'),
    });
  }
  if (req.method === 'POST' && p === '/api/places') {
    // A new place: its settings only, until it is built.
    const body = await readBody<Partial<PlaceSettings>>(req);
    const code = body.code ? String(body.code).trim().toUpperCase() : undefined;
    const name = String(body.name || code || '').trim();
    if (!name) throw httpErr(400, 'A new place needs a name or an airport code.');
    const slug = slugFor(code || name);
    const existing = settingsOf(slug, (await loadBuiltPlaces()).find((b) => b.slug === slug));
    if (existing) return send(res, 200, { slug, existed: true });
    try {
      saveSettings(slug, {}, {
        slug, kind: body.kind ?? (code ? 'airport' : 'field'), name, ...(code ? { code } : {}), lat: Number(body.lat), lon: Number(body.lon),
      });
    } catch (e) {
      throw httpErr(400, e instanceof Error ? e.message : String(e));
    }
    return send(res, 200, { slug, existed: false });
  }
  if ((m = /^\/api\/places\/([a-z0-9-]+)(\/[a-z-]+)?$/.exec(p))) {
    const slug = m[1];
    const action = m[2]?.slice(1) ?? '';
    const builtOf = async () => (await loadBuiltPlaces()).find((b) => b.slug === slug) ?? null;
    if (req.method === 'GET' && !action) {
      const d = await placeDetail(slug, db);
      if (!d) throw httpErr(404, 'no such place');
      return send(res, 200, d);
    }
    if (req.method === 'PATCH' && action === 'settings') {
      const base = settingsOf(slug, await builtOf());
      if (!base) throw httpErr(404, 'no such place');
      try {
        return send(res, 200, saveSettings(slug, await readBody<SettingsPatch>(req), base));
      } catch (e) {
        throw httpErr(400, e instanceof Error ? e.message : String(e));
      }
    }
    if (req.method === 'POST' && action === 'build') {
      const st = ensureSettings(slug, await builtOf());
      if (!st) throw httpErr(404, 'no such place');
      const run = await readBody<{ world?: boolean; noCache?: boolean; clean?: boolean }>(req);
      let args: string[];
      try {
        args = buildArgs(st, run);
      } catch (e) {
        throw httpErr(400, e instanceof Error ? e.message : String(e));
      }
      return send(res, 200, startBuildPlace(slug, args));
    }
    if (req.method === 'POST' && action === 'bundle') {
      // Bundled needs Online, so the same version is everywhere (design/README.md, Published vs bundled).
      const released = syncPlaceToWeb(slug);
      if (ensureSettings(slug, await builtOf())) saveSettings(slug, { online: true });
      return send(res, 200, released);
    }
    if (req.method === 'DELETE' && action === 'bundle') {
      unbundlePlace(slug);
      return send(res, 200, { slug });
    }
    if (req.method === 'GET' && action === 'players') {
      const store = q.get('store');
      if (!isStoreId(store)) throw httpErr(400, 'no such store');
      const address = addressOf(store);
      return send(res, 200, address ? { address, state: await playerState(STORES[store], slug) } : { settings: R2_FILE });
    }
    if (req.method === 'POST' && action === 'players') {
      const { store, change } = await readBody<{ store?: unknown; change?: unknown }>(req);
      if (!isStoreId(store)) throw httpErr(400, 'no such store');
      // The server answers the whole local network.
      if (store !== 'practice' && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
        throw httpErr(403, 'Online stores can be changed only on the computer that runs Geodata.');
      }
      if (change === 'release') {
        if (anyBuildRunning()) throw httpErr(409, 'Wait for the running build to finish.');
        return send(res, 200, await releaseToPlayers(STORES[store], slug, ({ kind, tile }) => getOrBakeWorldTile(db, kind, tile, PLACES_DIR)));
      }
      if (change === 'undo') return send(res, 200, await undoRelease(STORES[store], slug));
      if (change === 'withdraw') return send(res, 200, await withdraw(STORES[store], slug));
      throw httpErr(400, 'no such change');
    }
    if (req.method === 'POST' && action === 'open-folder') {
      const built = await builtOf();
      if (!built) throw httpErr(404, 'not built');
      openFolder(built.dir);
      return send(res, 200, { dir: built.dir });
    }
    if ((req.method === 'POST' && action === 'archive') || (req.method === 'DELETE' && !action)) {
      // "Delete build" moves the build to data/places-archive/ (kept, not deleted); "Delete everything"
      // also forgets the settings, and needs the place out of the app first.
      if (anyBuildRunning()) throw httpErr(409, 'Wait for the running build to finish.');
      const built = await builtOf();
      if (!action && built && built.syncState !== 'unshipped') throw httpErr(409, 'Remove it from the app first (Release step).');
      let archivedTo: string | null = null;
      if (built) {
        const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
        const archive = path.join(DATA, 'places-archive');
        archivedTo = path.join(archive, `${slug}-${stamp}`);
        await fsp.mkdir(archive, { recursive: true });
        try {
          await fsp.rename(built.dir, archivedTo);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
          await fsp.cp(built.dir, archivedTo, { recursive: true });
          await fsp.rm(built.dir, { recursive: true });
        }
        writePlacesIndex(PLACES_DIR);
      }
      if (action === 'archive' && built && !readSettings(slug)) {
        // Keep what the build implied, so the place stays in the list and can be built again.
        const st = settingsOf(slug, built)!;
        saveSettings(slug, {}, st);
      }
      if (!action) deleteSettings(slug);
      if (!built && action === 'archive') throw httpErr(404, 'not built');
      return send(res, 200, { slug, archivedTo });
    }
    if (req.method === 'PUT' && (action === 'name' || action === 'bundle-in')) {
      // Into the built place.json too, without a rebuild (place/edits.ts).
      if (anyBuildRunning()) throw httpErr(409, 'Wait for the running build to finish.');
      const base = settingsOf(slug, await builtOf());
      if (!base) throw httpErr(404, 'no such place');
      const body = await readBody<{ name?: unknown; bundleIn?: unknown }>(req);
      try {
        const { settings, manifest } = editPlace(PLACES_DIR, slug, base, action === 'name'
          ? { name: String(body.name ?? '') }
          : { bundleIn: (body.bundleIn ?? []) as BuildTarget[] });
        return send(res, 200, { settings, version: manifest?.version ?? null });
      } catch (e) {
        throw httpErr(400, e instanceof Error ? e.message : String(e));
      }
    }
    if (req.method === 'PUT' && action === 'flying-area') {
      if (anyBuildRunning()) throw httpErr(409, 'Wait for the running build to finish.');
      const body = await readBody<{ area: { x?: unknown; z?: unknown; half_m?: unknown } | null }>(req);
      try {
        const saved = saveFlyingArea(PLACES_DIR, slug, body.area ?? null);
        // Kept in the settings too, so the next build has it.
        if (ensureSettings(slug, await builtOf())) saveSettings(slug, { flyingArea: saved.flyingArea ?? null });
        return send(res, 200, { slug: saved.slug, version: saved.version, flyingArea: saved.flyingArea ?? null });
      } catch (e) {
        throw httpErr(400, e instanceof Error ? e.message : String(e));
      }
    }
  }
  if (req.method === 'GET' && p === '/api/aeroways') {
    const lat = Number(q.get('lat') ?? NaN), lon = Number(q.get('lon') ?? NaN);
    const radius = Math.min(6000, Math.max(500, Number(q.get('radius')) || 2500));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw httpErr(400, 'lat and lon are needed');
    return send(res, 200, await airportAeroways(db, { lat, lon, elevation: 0 }, radius, Number(q.get('runway')) || 0, PLACES_DIR));
  }
  if (req.method === 'POST' && p === '/api/batch-build') {
    const body = await readBody<{ mode?: 'outdated' | 'all' | 'slugs'; slugs?: string[]; world?: boolean; autoSync?: boolean }>(req);
    return send(res, 200, await startBatchBuild(body));
  }
  if (req.method === 'GET' && p === '/api/batch-build') {
    return send(res, 200, ACTIVE_BATCH);
  }
  if (req.method === 'POST' && p === '/api/batch-build/cancel') {
    return send(res, 200, cancelBatchBuild());
  }
  if (req.method === 'GET' && p === '/api/storage') {
    return send(res, 200, await storageReport(q.get('refresh') === '1'));
  }
  if (req.method === 'DELETE' && (m = /^\/api\/storage\/cache\/([\w.-]+)$/.exec(p))) {
    try {
      await deleteUnusedCache(m[1]);
    } catch (e) {
      throw httpErr(409, e instanceof Error ? e.message : String(e));
    }
    return send(res, 200, { deleted: m[1] });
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

  if (req.method === 'GET' && (m = /^\/places\/tiles\/(terrain|imagery|trees|buildings|aeroways|streets|water|piers|city)\/(\d+)\/(\d+)\/(\d+)\.(bin|jpg)$/.exec(p))) {
    const kind = m[1] as DynamicTileKind;
    const z = +m[2], x = +m[3], y = +m[4], ext = m[5];
    const expectedExt = kind === 'imagery' ? 'jpg' : 'bin';
    if (ext !== expectedExt) return send(res, 404, { error: 'not found' });
    const f = path.resolve(PLACES_DIR, 'tiles', kind, String(z), String(x), `${y}.${ext}`);
    if (!f.startsWith(PLACES_DIR + path.sep)) return send(res, 403, { error: 'forbidden' });
    const mime = MIME[`.${ext}`] || 'application/octet-stream';
    const tile = keptWorldTile(kind, f)
      ?? (process.env.GEODATA_ON_DEMAND_TILES === '0' ? null : await getOrBakeWorldTile(db, kind, { z, x, y }, PLACES_DIR));
    if (!tile) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' });
    res.end(tile);
    return;
  }

  // The practice store, as players would download from it: VITE_PLACES_BASE_URL=places-dev/practice.
  if (req.method === 'GET' && p.startsWith('/places/practice/')) {
    const key = decodeURIComponent(p.slice('/places/practice/'.length));
    const file = await STORES.practice.get(key).catch(() => undefined);
    if (!file) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(key)] || 'application/octet-stream', 'Cache-Control': cacheControlOf(key) });
    res.end(file.data);
    return;
  }

  // The dev CDN serves only promoted, digest-addressed data, never the draft library.
  if (req.method === 'GET' && /^\/places\/content\/[a-f0-9]{64}\.json$/.test(p)) {
    const { source } = readSource(path.resolve(ROOT, '../../..'));
    const file = source.files.get(p.slice('/places/'.length));
    return file ? send(res, 200, file) : send(res, 404, { error: 'not found' });
  }
  if (req.method === 'GET' && p === '/places/index.json' && !q.has('drafts')) {
    // The dev stand-in for the online index: only published (or bundled) places, so the game downloads
    // them as it will from the CDN. The game's dev server and previews built with drafts ask with ?drafts to see every build.
    const built = await loadBuiltPlaces();
    const index = JSON.parse(await fsp.readFile(path.join(PLACES_DIR, 'index.json'), 'utf8').catch(() => '{"places":[]}')) as { places?: { slug: string }[] };
    index.places = (index.places ?? []).filter((e) => isListed(e.slug, built.find((b) => b.slug === e.slug)));
    return send(res, 200, index);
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

  if (p.startsWith('/api/')) return send(res, 404, { error: 'not found' });
  return serveUi(req, res, p);
}

// ---------- the UI (src/ui, Vue + Vite) ----------
const DIST = path.join(ROOT, 'dist');
type ViteDev = { middlewares: (req: IncomingMessage, res: ServerResponse, next: () => void) => void };
let VITE: ViteDev | null = null;

async function serveUi(req: IncomingMessage, res: ServerResponse, p: string): Promise<void> {
  if (VITE) {
    await new Promise<void>((done) => VITE!.middlewares(req, res, () => {
      send(res, 404, { error: 'not found' });
      done();
    }));
    return;
  }
  if (req.method !== 'GET') return send(res, 404, { error: 'not found' });
  const file = path.resolve(DIST, '.' + decodeURIComponent(p));
  const inDist = file.startsWith(DIST + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();
  const target = inDist ? file : path.join(DIST, 'index.html');
  if (!fs.existsSync(target)) {
    return send(res, 503, 'The UI is not built: run pnpm --filter geodata build:ui, or start it with pnpm dev.', 'text/plain; charset=utf-8');
  }
  return send(res, 200, await fsp.readFile(target), MIME[path.extname(target)] || 'application/octet-stream');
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

/**
 * Every request to the server: through the developer dashboard's guard first (this PC and paired
 * devices only; test/pairedOnly.test.ts), then the API, the places and the UI.
 */
export function onRequest(req: IncomingMessage, res: ServerResponse): void {
  if (!allowDevice(req, res)) return;
  handle(req, res).catch((e: unknown) => {
    const code = e instanceof HttpError || e instanceof SyncError ? e.code : 500;
    const msg = e instanceof Error ? e.message : String(e);
    send(res, code, { error: msg });
  });
}

async function main(): Promise<void> {
  db = openIndex();
  ensureSourcesSeeded(db, DEFAULT_SOURCES);
  reloadSourcesFromDb();
  await fsp.mkdir(TILES_DIR, { recursive: true });
  await writeConsumerDoc();
  await loadJobs(SOURCES, db);
  await rebuildIndex();

  const server = http.createServer(onRequest);

  const shutdown = () => {
    // The builds stop with the server: one left running would write a place nobody watches,
    // beside the next server's.
    BATCH_CANCEL = true;
    for (const proc of [...BUILD_PROCS.values(), ACTIVE_BATCH_PROC]) {
      try {
        proc?.kill();
      } catch {
        /* already gone */
      }
    }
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
  // From pnpm dev (dev.ts): on Windows its kill would end this at once, before the builds stop.
  process.on('message', (m) => { if (m === 'shutdown') shutdown(); });

  if (process.argv.includes('--dev')) {
    // The UI with hot reload, from the same port as the API and the places.
    const { createServer } = await import('vite');
    VITE = await createServer({
      configFile: path.join(ROOT, 'vite.config.ts'),
      server: { middlewareMode: true, hmr: { server } },
      appType: 'spa',
    });
  }
  const port = await listen(server, PORT, HOST);
  watchFiles();
  const url = `http://127.0.0.1:${port}`;
  console.log(
    `f-light geodata UI: ${url}${port !== PORT ? ` (port ${PORT} was in use)` : ''}\n` +
      `Sources: ${SOURCES.length} tile-capable (${INDEX_DB})\n` +
      `Tiles: ${TILES_DIR}`,
  );
  if (await shouldOpenBrowser()) openBrowser(url);
}

// Started as a program (pnpm dev, pnpm serve); a test imports it for onRequest alone.
if ((import.meta as ImportMeta & { main?: boolean }).main) main().catch((error) => { console.error(error); process.exitCode = 1; });
