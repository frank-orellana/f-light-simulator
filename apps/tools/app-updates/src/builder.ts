// Builds the newest main in a checkout of its own (.cache/android/main), so what an agent is editing in a copy of the
// repo is neither built nor disturbed. One at a time; which of the four apps is all a caller can choose.
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { GAME_SHORT } from '@f-light/core/gameName';
import { findJdk, newestPlaces, type App } from './kept.ts';

const repo = resolve(import.meta.dirname, '../../../..');
const source = join(repo, '.cache/android/main');
const exec = promisify(execFile);
const git = async (args: string[], cwd = repo) => (await exec('git', args, { cwd })).stdout.trim();

export interface Building extends App { since: number }
let building: Building | undefined, failed: App | undefined;
export const state = () => ({ building, failed });

let main: { at: number; build: Promise<number | undefined> } | undefined;
/** The build number of main as pushed, asked at most once a minute; undefined: it cannot be asked. */
export function newestMain(): Promise<number | undefined> {
  if (!main || Date.now() - main.at > 60_000) {
    main = {
      at: Date.now(),
      build: git(['fetch', '--quiet', 'origin', 'main'])
        .then(() => git(['rev-list', '--count', 'origin/main'])).then(Number)
        .catch((err: unknown) => { console.error('main could not be asked:', err); return undefined; }),
    };
  }
  return main.build;
}

function run(command: string, env: NodeJS.ProcessEnv = process.env) {
  return new Promise<void>((done, stop) => {
    console.log(`> ${command}`);
    const child = spawn(command, { cwd: source, env, shell: true, stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('error', stop);
    child.on('close', (code) => (code === 0 ? done() : stop(new Error(`${command}: code ${code}`))));
  });
}

async function build({ system, channel }: App) {
  await git(['fetch', '--quiet', 'origin', 'main']);
  if (!existsSync(join(source, '.git'))) {
    await git(['worktree', 'prune']); // of one deleted by hand
    await git(['worktree', 'add', '--detach', source, 'origin/main']);
  }
  await git(['reset', '--hard', '--quiet', 'origin/main'], source); // nobody works in it
  const ground = 'apps/web/public/tiles'; // round the maps, for flights with no connection: not in git
  if (existsSync(join(repo, ground))) cpSync(join(repo, ground), join(source, ground), { recursive: true });
  await run('pnpm install --frozen-lockfile');
  // The scenery the test app packs, in a folder of its own: copied from the copy of the repo with the newest Boston, which stays as it is.
  const newest = newestPlaces(repo, 'kbos');
  if (channel === 'test') console.log(`Boston from ${newest ?? 'no copy of the repo: all of it is built now'}`);
  // Its smoke test would open the game on this computer's screen; GitHub's check flies it.
  await run(system === 'windows' ? `node apps/desktop/build.ts --${channel} --no-smoke` : `node scripts/android.ts --${channel}`, {
    F_LIGHT_DATA: join(repo, 'apps/tools/geodata/data'),
    F_LIGHT_PLACES: join(repo, '.cache/android/places'), F_LIGHT_APP_TILES: newest && join(newest, 'tiles'),
    ...process.env,
    JAVA_HOME: process.env.JAVA_HOME || findJdk(repo),
  });
}

/** False: one is being built already. */
export function startBuild(app: App): boolean {
  if (building) return false;
  building = { ...app, since: Date.now() };
  failed = undefined;
  build(app).catch((err: unknown) => { failed = app; console.error(`${GAME_SHORT} ${app.channel} for ${app.system} was not built:`, err); })
    .finally(() => { building = undefined; });
  return true;
}
