// What the telemetry says, in one page: frame rates and aircraft loading by device, downloads, errors, controllers, use.
//   pnpm stats             this computer's dev database, live
//   pnpm stats --remote    production (runs pnpm db:pull first: needs `wrangler login`)
//   --days 7               how far back (30)
// For anything else, query the same file (README, "Query with DBeaver").
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { TelemetryEvent } from '@f-light/core/telemetry';
import { help } from '../../../scripts/help.ts';
import { flightRows, kindRows, loadRows, type Sent } from './downloadStats.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { remote: { type: 'boolean' }, days: { type: 'string', default: '30' } },
});
const server = fileURLToPath(new URL('..', import.meta.url));

function file() {
  if (args.remote) {
    const pulled = spawnSync(process.execPath, [join(server, 'scripts', 'dbPull.ts')], { stdio: 'inherit' });
    if (pulled.status !== 0) process.exit(pulled.status ?? 1);
    return join(server, 'data', 'f-light.sqlite');
  }
  const folder = join(server, '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
  const name = existsSync(folder) && readdirSync(folder).find((n) => n.endsWith('.sqlite') && n !== 'metadata.sqlite');
  if (name) return join(folder, name);
  console.error('No local database: run pnpm dev and open the game, or use --remote.');
  process.exit(1);
}

const db = new DatabaseSync(file(), { readOnly: true });
const since = Date.now() - Number(args.days) * 24 * 60 * 60 * 1000;
const all = <T>(sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params) as T[];

type Row = Record<string, string | number | null | undefined>;
function table(title: string, rows: Row[], most = 20) {
  console.log(`\n## ${title}`);
  if (!rows.length) return console.log('  none');
  const keys = Object.keys(rows[0]), text = (v: Row[string]) => String(v ?? '-').slice(0, 60);
  const widths = keys.map((k) => Math.max(k.length, ...rows.slice(0, most).map((r) => text(r[k]).length)));
  const print = (cells: string[]) => console.log(`  ${cells.map((c, i) => c.padEnd(widths[i])).join('  ')}`);
  print(keys);
  for (const row of rows.slice(0, most)) print(keys.map((k) => text(row[k])));
  if (rows.length > most) console.log(`  … ${rows.length - most} more`);
}

console.log(`Last ${args.days} days, ${args.remote ? 'production' : 'this computer\'s dev server'}. Installs: browsers, not rows.`);
table('Use', all<Row>(`SELECT type AS event, COUNT(*) AS events, COUNT(DISTINCT install_id) AS installs, MAX(date(received_at / 1000, 'unixepoch')) AS latest
  FROM events WHERE received_at > ? GROUP BY type ORDER BY events DESC`, since));
table('Builds', all<Row>(`SELECT COALESCE(json_extract(payload, '$.runtime'), '(not sent)') AS build,
  COUNT(DISTINCT install_id) AS installs, COUNT(*) AS events FROM events WHERE received_at > ? GROUP BY build ORDER BY installs DESC`, since));

const gpuName = (gpu?: string) => gpu?.replace(/^ANGLE \([^,]*, (.*?)( \(0x.*)?(,.*)?\)$/, '$1') ?? '?';

// Frame rates: per device and preset, each report weighted by how long it flew.
type Performance = Extract<TelemetryEvent, { type: 'performance' }>;
const devices = new Map<string, { installs: Set<string>; seconds: number; frames: number; slow: number; min: number; version: string; battery?: number; near?: number; views: Map<string, { seconds: number; cpu: number; gpu: number; timed: number }> }>();
for (const { install_id, app_version, payload } of all<{ install_id: string; app_version: string; payload: string }>(
  `SELECT install_id, app_version, payload FROM events WHERE type = 'performance' AND received_at > ? ORDER BY received_at`, since)) {
  const p = JSON.parse(payload) as Performance;
  const key = [gpuName(p.gpu), p.browser ?? '?', p.xr ? `${p.preset} VR` : p.preset].join('|');
  let d = devices.get(key);
  if (!d) devices.set(key, d = { installs: new Set(), seconds: 0, frames: 0, slow: 0, min: Infinity, version: '', views: new Map() });
  d.installs.add(install_id);
  d.seconds += p.seconds;
  d.frames += p.fps.avg * p.seconds;
  d.slow += p.slow * p.fps.avg * p.seconds;
  d.min = Math.min(d.min, p.fps.min);
  d.version = app_version;
  if (p.heat?.battery !== undefined) d.battery = Math.max(d.battery ?? -Infinity, p.heat.battery);
  if (p.heat?.near !== undefined) d.near = Math.max(d.near ?? -Infinity, p.heat.near);
  for (const [view, c] of Object.entries(p.views ?? {})) {
    const v = d.views.get(view) ?? { seconds: 0, cpu: 0, gpu: 0, timed: 0 };
    v.seconds += c.seconds;
    v.cpu += c.cpu * c.seconds;
    if (c.gpu !== undefined) { v.gpu += c.gpu * c.seconds; v.timed += c.seconds; }
    d.views.set(view, v);
  }
}
table('Frame rate by device and preset, slowest first', [...devices].map(([key, d]) => {
  const [gpu, browser, preset] = key.split('|');
  return {
    gpu, browser, preset, fps: Math.round(d.frames / d.seconds), 'worst s': Math.round(d.min), 'frames > 50 ms': `${(d.slow / d.frames * 100).toFixed(1)}%`,
    // The Android app's: the battery at its hottest, and how near it came to slowing down for heat (100%: it did).
    hottest: [d.battery !== undefined && `${d.battery.toFixed(0)} °C`, d.near !== undefined && `${(d.near * 100).toFixed(0)}%`].filter(Boolean).join(' ') || '-',
    minutes: Math.round(d.seconds / 60), installs: d.installs.size,
    'cpu/gpu ms by view': [...d.views].filter(([, v]) => v.seconds).map(([view, v]) => `${view} ${(v.cpu / v.seconds).toFixed(0)}/${v.timed ? (v.gpu / v.timed).toFixed(0) : '-'}`).join(' '),
    latest: d.version,
  };
}).sort((a, b) => a.fps - b.fps));

// How long the aircraft's models take to show, in the start menu and in flight, and where it goes.
type ModelLoad = Extract<TelemetryEvent, { type: 'model_load' }>;
const loads = new Map<string, { installs: Set<string>; loads: ModelLoad[] }>();
for (const { install_id, payload } of all<{ install_id: string; payload: string }>(
  `SELECT install_id, payload FROM events WHERE type = 'model_load' AND received_at > ?`, since)) {
  const p = JSON.parse(payload) as ModelLoad;
  const key = [gpuName(p.gpu), p.browser ?? '?', p.where, p.first ? 'first' : 'again'].join('|');
  const l = loads.get(key) ?? { installs: new Set(), loads: [] };
  loads.set(key, l);
  l.installs.add(install_id);
  l.loads.push(p);
}
table('Aircraft models by device, slowest first: median s', [...loads].map(([key, { installs, loads: of }]) => {
  const [gpu, browser, where, time] = key.split('|');
  const part = (k: 'total' | 'download' | 'parse' | 'compile') => (of.map((p) => p[k]).sort((a, b) => a - b)[of.length >> 1] / 1000).toFixed(1);
  return {
    gpu, browser, where, time, total: part('total'), worst: (Math.max(...of.map((p) => p.total)) / 1000).toFixed(1),
    download: part('download'), parse: part('parse'), compile: part('compile'), loads: of.length, installs: installs.size,
  };
}).sort((a, b) => Number(b.total) - Number(a.total)));

// What is downloaded, and how long the player waits for it: "median / slowest tenth".
const sent = <T extends TelemetryEvent['type']>(type: T) => all<{ version: string; payload: string }>(
  'SELECT app_version AS version, payload FROM events WHERE type = ? AND received_at > ?', type, since).map(({ version, payload }) => {
  const event = JSON.parse(payload) as Extract<TelemetryEvent, { type: T }> & { runtime?: string };
  return { build: event.runtime ?? '?', version, event } satisfies Sent<unknown>;
});
const downloaded = sent('download'), flown = sent('performance');
table('Until the menu can be used: median / slowest tenth', loadRows(downloaded, 'menu'));
table('Until a map can be flown: median / slowest tenth', loadRows(downloaded, 'map'), 40);
table('What streams in during flights', flightRows(flown));
table('Which files the MB are, for one of each', kindRows(downloaded, flown), 80);

table('Errors', all<Row>(`SELECT level, code, COUNT(DISTINCT install_id) AS installs, COUNT(*) AS reports, MAX(app_version) AS version,
  MAX(date(received_at / 1000, 'unixepoch')) AS latest, replace(message, char(10), ' ') AS message
  FROM errors WHERE received_at > ? GROUP BY level, code, substr(message, 1, 60) ORDER BY installs DESC, reports DESC`, since));
table('Controllers connected', all<Row>(`SELECT controller_key AS controller, COUNT(DISTINCT install_id) AS installs
  FROM events WHERE type = 'controller_seen' AND received_at > ? GROUP BY controller_key ORDER BY installs DESC`, since));
table('Event types the server does not know (it needs updating)', all<Row>('SELECT type, count, app_version FROM skipped_events ORDER BY count DESC'));
db.close();
