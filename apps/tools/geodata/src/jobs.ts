// Resumable tile download job manager: writes manifest.json, tiles/{z}/{x}/{y}.{ext},
// tiles.jsonl, missing.jsonl, ATTRIBUTION.txt, global index.json, and syncs job state into
// the SQLite `assets` table in data/index.sqlite.
import { promises as fsp } from 'node:fs';
import { join, relative } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { upsertAsset } from './db.ts';
import type { AssetRecord } from './db.ts';
import { DATA, TILES_DIR } from './paths.ts';
import { boxesIntersect, isRecommended, policyFor, regionBBoxes } from './sources.ts';
import type { BBox, TileSource } from './sources.ts';
import {
  countLevels,
  extFor,
  getTile,
  httpErr,
  isBlankTile,
  levelRange,
  levelTiles,
  selBBox,
  sleep,
  tileWgsBBox,
  validateSel,
} from './tiles.ts';
import type { TileSelection } from './tiles.ts';

export interface JobStats {
  total: number;
  ok: number;
  skipped: number;
  missing: number;
  failed: number;
  bytes: number;
  tiny: number;
}

export interface JobManifest {
  schema_version: number;
  job_id: string;
  label: string;
  created_at: string;
  started_at?: string;
  finished_at?: string;
  status: string;
  abort_reason?: string;
  airport: { code: string; name: string | null } | null;
  center: { lat: number; lon: number } | null;
  bbox_wgs84: BBox;
  request: { source_id: string; sel: TileSelection; zmin: number; zmax: number; override: boolean };
  tile_scheme: { type: 'xyz'; origin: 'top-left'; crs: 'EPSG:3857'; tile_size: 256; path_template: string };
  source: {
    id: string;
    name: string;
    provider: string;
    kind: 'xyz' | 'wms' | 'terrarium';
    type: 'wms' | 'xyz';
    layers: string | null;
    url_template: string;
    licence: string;
    commercial_redistribution: string;
    attribution_required: string;
    attribution_text: string;
    automated_download: string;
    terms_url: string;
    native_max_zoom: number;
    region?: string;
  };
  levels: Record<number, number>;
  stats: JobStats;
  formats: Record<string, number>;
  failed_sample: { z: number; x: number; y: number; error: string }[];
  files: { manifest: string; tiles_index: string; missing_index: string; attribution: string };
}

export interface Job {
  id: string;
  dir: string;
  folder: string;
  manifest: JobManifest;
  source: TileSource;
  running: boolean;
  cancel: boolean;
}

export interface CreateJobInput {
  sourceId: string;
  sel: TileSelection;
  zmin: number;
  zmax: number;
  label?: string;
  icao?: string | null;
  airportName?: string | null;
  lat?: number | null;
  lon?: number | null;
  override?: boolean;
}

export const JOBS = new Map<string, Job>();

const slug = (t: string | null | undefined): string =>
  String(t || 'area')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'area';

const stamp = (): string => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');

async function writeJsonAtomic(file: string, obj: unknown): Promise<void> {
  await fsp.writeFile(file + '.tmp', JSON.stringify(obj, null, 2));
  await fsp.rename(file + '.tmp', file);
}

const saveManifest = (job: Job): Promise<void> => writeJsonAtomic(join(job.dir, 'manifest.json'), job.manifest);

function mapAssetStatus(jobStatus: string): AssetRecord['status'] {
  if (jobStatus === 'completed') return 'done';
  if (jobStatus === 'running' || jobStatus === 'queued') return 'fetching';
  if (jobStatus === 'aborted' || jobStatus === 'completed_with_errors') return 'failed';
  return 'planned';
}

export function syncJobToDb(db: DatabaseSync | null, job: Job): void {
  if (!db) return;
  const m = job.manifest;
  const place = m.airport?.code ? `airport:${m.airport.code.toUpperCase()}` : `area:${slug(m.label)}`;
  const relPath = relative(DATA, job.dir).replace(/\\/g, '/');
  upsertAsset(db, {
    place,
    source: m.source.id,
    what: `tiles z${m.request.zmin}-z${m.request.zmax} (${m.job_id})`,
    path: relPath,
    bytes: m.stats.bytes,
    status: mapAssetStatus(m.status),
    updated: m.finished_at ?? m.started_at ?? m.created_at,
  });
}

export async function rebuildIndex(): Promise<void> {
  await fsp.mkdir(TILES_DIR, { recursive: true });
  const jobs: Record<string, unknown>[] = [];
  for (const d of await fsp.readdir(TILES_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    try {
      const m = JSON.parse(await fsp.readFile(join(TILES_DIR, d.name, 'manifest.json'), 'utf8')) as JobManifest;
      jobs.push({
        folder: d.name,
        job_id: m.job_id,
        label: m.label,
        airport: m.airport,
        source_id: m.source.id,
        licence: m.source.licence,
        commercial_redistribution: m.source.commercial_redistribution,
        attribution_text: m.source.attribution_text,
        zmin: m.request.zmin,
        zmax: m.request.zmax,
        bbox_wgs84: m.bbox_wgs84,
        status: m.status,
        tiles_ok: m.stats.ok,
        bytes: m.stats.bytes,
        created_at: m.created_at,
        finished_at: m.finished_at || null,
        manifest: d.name + '/manifest.json',
      });
    } catch {
      /* not a job folder */
    }
  }
  jobs.sort((a, b) => (String(a.created_at) < String(b.created_at) ? 1 : -1));

  const indexPath = join(TILES_DIR, 'index.json');
  const nextJobsJson = JSON.stringify(jobs);
  try {
    const prev = JSON.parse(await fsp.readFile(indexPath, 'utf8')) as {
      downloads_dir?: string;
      jobs?: unknown[];
    };
    if (prev.downloads_dir === TILES_DIR && JSON.stringify(prev.jobs ?? []) === nextJobsJson) {
      return; // unchanged: avoid bumping generated_at unnecessarily
    }
  } catch {
    /* file does not exist or invalid */
  }
  await writeJsonAtomic(indexPath, {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    downloads_dir: TILES_DIR,
    jobs,
  });
}

export function jobSummary(job: Job) {
  const m = job.manifest;
  const ext = Object.entries(m.formats || {}).sort((a, b) => b[1] - a[1])[0];
  return {
    id: job.id,
    folder: job.folder,
    dir: job.dir,
    label: m.label,
    source_id: m.source.id,
    source_name: m.source.name,
    status: m.status,
    stats: m.stats,
    zmin: m.request.zmin,
    zmax: m.request.zmax,
    bbox_wgs84: m.bbox_wgs84,
    created_at: m.created_at,
    abort_reason: m.abort_reason || null,
    running: job.running,
    ext: ext ? ext[0] : 'jpg',
  };
}

export function listJobSummaries() {
  return [...JOBS.values()]
    .map(jobSummary)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

async function findExisting(dir: string, z: number, x: number, y: number): Promise<{ size: number } | null> {
  for (const ext of ['jpg', 'png', 'webp', 'tif', 'bin']) {
    try {
      const st = await fsp.stat(join(dir, 'tiles', String(z), String(x), `${y}.${ext}`));
      return { size: st.size };
    } catch {
      /* next */
    }
  }
  return null;
}

async function readMissing(dir: string): Promise<Set<string>> {
  const set = new Set<string>();
  try {
    for (const line of (await fsp.readFile(join(dir, 'missing.jsonl'), 'utf8')).split('\n')) {
      if (line) {
        const o = JSON.parse(line) as { z: number; x: number; y: number };
        set.add(`${o.z}/${o.x}/${o.y}`);
      }
    }
  } catch {
    /* none */
  }
  return set;
}

async function writeTilesIndex(dir: string): Promise<void> {
  const lines: string[] = [];
  const root = join(dir, 'tiles');
  for (const zd of await fsp.readdir(root).catch(() => [] as string[])) {
    for (const xd of await fsp.readdir(join(root, zd)).catch(() => [] as string[])) {
      for (const f of await fsp.readdir(join(root, zd, xd)).catch(() => [] as string[])) {
        if (f.endsWith('.part')) continue;
        const m = /^(\d+)\.(\w+)$/.exec(f);
        if (!m) continue;
        const st = await fsp.stat(join(root, zd, xd, f));
        lines.push(JSON.stringify({ z: +zd, x: +xd, y: +m[1], file: `tiles/${zd}/${xd}/${f}`, bytes: st.size }));
      }
    }
  }
  await fsp.writeFile(join(dir, 'tiles.jsonl'), lines.join('\n') + (lines.length ? '\n' : ''));
}

export async function runJob(job: Job, db: DatabaseSync | null): Promise<void> {
  if (job.running) return;
  job.running = true;
  job.cancel = false;
  const m = job.manifest;
  const s = job.source;
  const pol = s.policy;
  const st = m.stats;
  Object.assign(st, { ok: 0, skipped: 0, missing: 0, failed: 0, bytes: 0, tiny: 0 });
  m.failed_sample = [];
  m.formats = {};
  delete m.abort_reason;
  m.status = 'running';
  m.started_at = m.started_at || new Date().toISOString();
  delete m.finished_at;
  syncJobToDb(db, job);

  const override = m.request.override;
  const conc = override ? Math.min(pol.conc, 2) : pol.conc;
  const delay = Math.max(pol.delay, override && pol.level === 'blocked' ? 1000 : 0);
  const missing = await readMissing(job.dir);
  const list: [number, number, number][] = [];
  for (let z = m.request.zmin; z <= m.request.zmax; z++) {
    for (const t of levelTiles(m.request.sel, z)) list.push(t);
  }
  st.total = list.length;
  let i = 0;
  let lastSave = 0;

  const worker = async () => {
    while (!job.cancel) {
      const k = i++;
      if (k >= list.length) return;
      const [z, x, y] = list[k];
      const ex = await findExisting(job.dir, z, x, y);
      if (ex) {
        st.ok++;
        st.skipped++;
        st.bytes += ex.size;
        continue;
      }
      if (missing.has(`${z}/${x}/${y}`)) {
        st.missing++;
        continue;
      }
      if (!boxesIntersect(s.bboxes, tileWgsBBox(z, x, y))) {
        st.missing++;
        continue;
      }
      const r = await getTile(s, z, x, y);
      if (r.status === 'ok') {
        const ext = extFor(r.ct);
        const d = join(job.dir, 'tiles', String(z), String(x));
        const f = join(d, `${y}.${ext}`);
        await fsp.mkdir(d, { recursive: true });
        await fsp.writeFile(f + '.part', r.buf);
        await fsp.rename(f + '.part', f);
        st.ok++;
        st.bytes += r.buf.length;
        if (isBlankTile(r.buf, r.ct)) st.tiny++;
        m.formats[ext] = (m.formats[ext] || 0) + 1;
      } else if (r.status === 'missing') {
        st.missing++;
        await fsp.appendFile(join(job.dir, 'missing.jsonl'), JSON.stringify({ z, x, y, code: r.code }) + '\n');
      } else {
        st.failed++;
        if (m.failed_sample.length < 100) m.failed_sample.push({ z, x, y, error: r.error });
        if (st.failed >= 30 && st.failed > st.ok) {
          job.cancel = true;
          m.abort_reason = 'Too many errors; stopped to avoid hammering the server.';
        }
      }
      if (Date.now() - lastSave > 2000) {
        lastSave = Date.now();
        await saveManifest(job);
      }
      if (delay) await sleep(delay);
    }
  };

  try {
    await Promise.all(Array.from({ length: conc }, worker));
  } catch (e) {
    m.abort_reason = String((e instanceof Error ? e.message : e) || 'job error');
    job.cancel = true;
  }

  m.status = job.cancel
    ? m.abort_reason
      ? 'aborted'
      : 'cancelled'
    : st.failed
      ? 'completed_with_errors'
      : 'completed';
  m.finished_at = new Date().toISOString();
  await writeTilesIndex(job.dir);
  await saveManifest(job);
  await rebuildIndex();
  syncJobToDb(db, job);
  job.running = false;
}

export async function createJob(sources: TileSource[], db: DatabaseSync | null, b: CreateJobInput) {
  const s = sources.find((x) => x.id === b.sourceId);
  if (!s) throw httpErr(400, 'unknown source');
  const sel = validateSel(b.sel);
  const [zmin, zmax] = levelRange(sel, b.zmin, b.zmax, s);
  const levels = countLevels(sel, zmin, zmax);
  const total = Object.values(levels).reduce((a, c) => a + c, 0);
  if (s.policy.level === 'blocked' && !b.override) {
    throw httpErr(403, 'Blocked by automation policy: ' + s.policy.msg);
  }
  if (total > s.policy.cap && !b.override) {
    throw httpErr(
      403,
      `${total} tiles is over the ${s.policy.cap}-tile cap for this source. Reduce the area/levels (or override if you have permission).`,
    );
  }
  if (total > 2_000_000) throw httpErr(400, 'More than 2,000,000 tiles. Split into smaller jobs.');

  const id = stamp() + '-' + Math.random().toString(36).slice(2, 6);
  const labelSlug = slug(b.label || b.icao);
  const folder = `${stamp()}_${labelSlug}_${s.id}`;
  const dir = join(TILES_DIR, folder);
  await fsp.mkdir(join(dir, 'tiles'), { recursive: true });

  const manifest: JobManifest = {
    schema_version: 1,
    job_id: id,
    label: b.label || labelSlug,
    created_at: new Date().toISOString(),
    status: 'queued',
    airport: b.icao ? { code: b.icao, name: b.airportName || null } : null,
    center: b.lat != null && b.lon != null ? { lat: +b.lat, lon: +b.lon } : null,
    bbox_wgs84: selBBox(sel),
    request: { source_id: s.id, sel, zmin, zmax, override: !!b.override },
    tile_scheme: { type: 'xyz', origin: 'top-left', crs: 'EPSG:3857', tile_size: 256, path_template: 'tiles/{z}/{x}/{y}.{ext}' },
    source: {
      id: s.id,
      name: s.name,
      provider: s.provider,
      kind: s.kind,
      type: s.type,
      layers: s.layers || null,
      url_template: s.url,
      licence: s.licence,
      commercial_redistribution: s.commercial_redistribution,
      attribution_required: s.attribution_required,
      attribution_text: s.attribution_text,
      automated_download: s.automated_download,
      terms_url: s.terms_url,
      native_max_zoom: s.maxZoom,
      region: s.region,
    },
    levels,
    stats: { total, ok: 0, skipped: 0, missing: 0, failed: 0, bytes: 0, tiny: 0 },
    formats: {},
    failed_sample: [],
    files: { manifest: 'manifest.json', tiles_index: 'tiles.jsonl', missing_index: 'missing.jsonl', attribution: 'ATTRIBUTION.txt' },
  };
  const job: Job = { id, dir, folder, manifest, source: s, running: false, cancel: false };
  JOBS.set(id, job);
  await fsp.writeFile(
    join(dir, 'ATTRIBUTION.txt'),
    `${s.attribution_text || s.provider}\nSource: ${s.name} (${s.provider})\nLicence: ${s.licence}\nCommercial redistribution: ${s.commercial_redistribution}\nTerms: ${s.terms_url}\n`,
  );
  await saveManifest(job);
  await rebuildIndex();
  syncJobToDb(db, job);
  runJob(job, db).catch((e: unknown) => console.error('job error', e));
  return jobSummary(job);
}

export async function loadJobs(sources: TileSource[], db: DatabaseSync | null): Promise<void> {
  await fsp.mkdir(TILES_DIR, { recursive: true });
  JOBS.clear();
  for (const d of await fsp.readdir(TILES_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    try {
      const m = JSON.parse(await fsp.readFile(join(TILES_DIR, d.name, 'manifest.json'), 'utf8')) as JobManifest;
      const s: TileSource = sources.find((x) => x.id === m.source.id) ?? {
        id: m.source.id,
        name: m.source.name,
        provider: m.source.provider,
        region: m.source.region || '',
        coverage: '',
        resolution_m: '',
        licence: m.source.licence,
        commercial_redistribution: m.source.commercial_redistribution,
        attribution_required: m.source.attribution_required,
        attribution_text: m.source.attribution_text,
        automated_download: m.source.automated_download,
        automation_notes: '',
        pipeline_role: '',
        project_impact: '',
        recommended: isRecommended(m.source),
        terms_url: m.source.terms_url,
        type: m.source.type,
        kind: m.source.kind,
        sourceKind: m.source.kind === 'terrarium' ? 'dem' : 'imagery',
        url: m.source.url_template,
        layers: m.source.layers || '',
        format: '',
        maxZoom: m.source.native_max_zoom,
        bboxes: regionBBoxes(m.source.region),
        policy: policyFor(m.source.automated_download),
      };
      if (m.status === 'running' || m.status === 'queued') m.status = 'interrupted';
      const job: Job = { id: m.job_id, dir: join(TILES_DIR, d.name), folder: d.name, manifest: m, source: s, running: false, cancel: false };
      JOBS.set(m.job_id, job);
      syncJobToDb(db, job);
    } catch {
      /* skip non-job folder */
    }
  }
}

const CONSUMER_DOC = `# Downloaded aerial tiles: how to consume them

Layout: each folder here is one download job (an area from one source). \`index.json\` lists all jobs; every job folder has:

- \`manifest.json\`: source, licence, attribution, bbox, zoom range, stats, tile scheme.
- \`tiles/{z}/{x}/{y}.{jpg|png|webp}\`: slippy-map tiles, EPSG:3857, 256 px, origin top-left (y grows southward). Same scheme as OSM.
- \`tiles.jsonl\`: one JSON line per tile on disk ({z,x,y,file,bytes}). Use this to reindex.
- \`missing.jsonl\`: tiles the server reported as 404/204 (no imagery). Not an error.
- \`ATTRIBUTION.txt\`: text that must ship with the imagery.

Jobs are also recorded in \`data/index.sqlite\` (table \`assets\`).

Rules when reindexing for the app:
1. Read \`index.json\`, then each job's \`manifest.json\`. Only use jobs with status \`completed\` or \`completed_with_errors\`.
2. Respect \`source.licence\`, \`commercial_redistribution\` and \`attribution_text\`. If commercial_redistribution is not "yes", flag it and do not bundle it in a shipped build without asking.
3. Several jobs may overlap an airport. Prefer the highest zoom and the newest imagery. Tiles under ~1.2 KB are probably blank (stats.tiny).
4. Tile to lon/lat: lon = x/2^z*360-180; lat = atan(sinh(pi*(1-2*y/2^z))) in degrees.
5. Do not re-download. If more detail is needed, ask the user to run a new job in the Cadet Flight geodata UI.
6. Google Maps/Bing imagery is not a source here and must not be scraped.
`;

export async function writeConsumerDoc(): Promise<void> {
  await fsp.mkdir(TILES_DIR, { recursive: true });
  const target = join(TILES_DIR, 'README.md');
  const prev = await fsp.readFile(target, 'utf8').catch(() => '');
  if (prev !== CONSUMER_DOC) await fsp.writeFile(target, CONSUMER_DOC);
  await fsp.rm(join(TILES_DIR, 'README_FOR_CLAUDE_CODE.md'), { force: true });
}
