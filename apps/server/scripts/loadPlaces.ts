// pnpm places:load: the world's airports, from Geodata on this computer into the two files the API searches
// (src/stores/places.ts), when they are not those it has.
//   pnpm places load                    this copy's local bucket; pnpm dev does it too, before it starts the API
//   pnpm places load --folder DIR       a folder
//   pnpm places load --env staging      a deployed bucket (needs `wrangler login`); or production
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AirportList } from '@f-light/core/placeSearch';
import { CURRENT, FILES_FORMAT, placeFileNames, placeFiles, type CurrentPlaces } from '../src/stores/places.ts';
import { help } from '../../../scripts/help.ts';

help(import.meta.url);

const [option, value, ...more] = process.argv.slice(2);
if (more.length || (option && !(option === '--folder' && value) && !(option === '--env' && ['staging', 'production'].includes(value)))) {
  console.error('Usage: pnpm places load [--folder DIR | --env staging|production]');
  process.exit(1);
}
const folder = option === '--folder' ? resolve(process.env.INIT_CWD ?? '.', value) : undefined; // where pnpm was called
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const from = `http://127.0.0.1:${process.env.GEODATA_PORT ?? 8790}`;

/** Where the files go: get and remove of one that is not there is no error. */
interface Target { get(name: string): string | undefined; put(name: string, text: string): void; remove(name: string): void }

const folderTarget = (dir: string): Target => ({
  get: (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : undefined),
  put(name, text) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${name}.new`), text);
    renameSync(join(dir, `${name}.new`), join(dir, name)); // never read half written
  },
  remove: (name) => rmSync(join(dir, name), { force: true }),
});

function bucketTarget(env?: string): Target {
  const bucket = env ? `f-light-places-${env}` : 'f-light-places';
  /** wrangler's own entry with this Node: no shell, so arguments are passed as they are. */
  const object = (what: string, name: string, ...rest: string[]) => spawnSync(process.execPath,
    ['node_modules/wrangler/bin/wrangler.js', 'r2', 'object', what, `${bucket}/${name}`, env ? '--remote' : '--local', ...rest], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return {
    get(name) {
      const { status, stdout } = object('get', name, '--pipe');
      return status === 0 ? stdout : undefined;
    },
    put(name, text) {
      const dir = mkdtempSync(join(tmpdir(), 'f-light-places-')), file = join(dir, 'file');
      writeFileSync(file, text);
      const { status, stdout, stderr } = object('put', name, '--file', file);
      rmSync(dir, { recursive: true });
      if (status !== 0) throw new Error(`${name} was not put in ${bucket}:\n${stdout}\n${stderr}`);
    },
    remove: (name) => { object('delete', name); },
  };
}

async function ask<T>(path: string): Promise<T> {
  const res = await fetch(from + path, { signal: AbortSignal.timeout(5 * 60_000) }); // it may have to make the list first
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/** The files' version: the list's and their own. */
const filesOf = (list: { version: string }) => `${list.version}-${FILES_FORMAT}`;

let version: string;
try {
  version = filesOf(await ask<{ version: string }>('/airport-list/version'));
} catch (err) {
  console.error(`Places to search: Geodata on ${from} does not answer (${(err as Error).message}). Start it, then pnpm places load.`);
  process.exit(1);
}
const target = folder ? folderTarget(folder) : bucketTarget(option && value), text = target.get(CURRENT);
let current: CurrentPlaces | undefined;
try { current = text ? JSON.parse(text) as CurrentPlaces : undefined; } catch { /* not ours: written anew */ }
if (current?.version === version) {
  console.log('Places to search: up to date.');
  process.exit(0);
}
const list = await ask<AirportList>('/airport-list'), files = placeFiles(list), names = placeFileNames(filesOf(list));
target.put(names.index, files.index);
target.put(names.details, files.details);
target.put(CURRENT, JSON.stringify({ version: filesOf(list), before: current?.version } satisfies CurrentPlaces)); // last: until then the old ones count
if (current?.before && current.before !== filesOf(list)) Object.values(placeFileNames(current.before)).forEach(target.remove);
console.log(`Places to search: ${list.airports.length} loaded.`);
