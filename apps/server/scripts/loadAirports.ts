// pnpm airports:load: the world's airports, from Geodata on this computer into the database the API
// searches (src/d1/airportStore.ts), when they are not those it has.
//   pnpm airports:load                    this copy's local one; pnpm dev does it too, before it starts the API
//   pnpm airports:load --env staging      a deployed one (needs `wrangler login`); or production
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AirportList } from '@f-light/core/airportSearch';
import { airportListSql } from '../src/d1/airportStore.ts';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2), env = args[args.indexOf('--env') + 1];
if (args.length && !(args.length === 2 && args[0] === '--env' && ['staging', 'production'].includes(env))) {
  console.error('Usage: pnpm airports:load [--env staging|production]');
  process.exit(1);
}
const target = args.length ? ['--env', env, '--remote'] : ['--local'];
const from = `http://127.0.0.1:${process.env.GEODATA_PORT ?? 8790}`;

/** wrangler's own entry with this Node: no shell, so arguments are passed as they are. */
const execute = (...what: string[]) => spawnSync(process.execPath,
  ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'AIRPORTS', ...target, '-y', ...what], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });

async function ask<T>(path: string): Promise<T> {
  const res = await fetch(from + path, { signal: AbortSignal.timeout(5 * 60_000) }); // it may have to make the list first
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

let version: string;
try {
  ({ version } = await ask<{ version: string }>('/airport-list/version'));
} catch (err) {
  console.error(`Airports to search: Geodata on ${from} does not answer (${(err as Error).message}). Start it, then pnpm airports:load.`);
  process.exit(1);
}
const has = execute('--json', '--command', 'SELECT version FROM airport_list');
if (has.status === 0 && has.stdout.includes(`"${version}"`)) {
  console.log('Airports to search: up to date.');
  process.exit(0);
}
const list = await ask<AirportList>('/airport-list');
const file = 'data/airports.sql';
mkdirSync('data', { recursive: true });
writeFileSync(file, [...airportListSql(list)].join('\n'));
console.log(`Airports to search: loading ${list.airports.length}...`);
const loaded = execute('--file', file); // it says something for every statement
rmSync(file, { force: true });
if (loaded.status !== 0) console.error(`${loaded.stdout.slice(-2000)}\n${loaded.stderr}`);
else console.log('Airports to search: loaded.');
process.exit(loaded.status ?? 1);
