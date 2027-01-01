// The builds that bench.ts and starts.ts measure: of this copy, of another one's folder or of a commit; and whether
// this computer's places server has a map's scenery.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSelfContained } from '@f-light/core/maps';
import { devFeaturesOf } from '../devFeatures.ts';
import { perf } from './game.ts';
import { removeOldBuilds } from './perfStore.ts';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
/** pnpm and npx are scripts on Windows: they need a shell, so nothing here comes from outside but the ref, checked first. */
const run = (cwd: string, command: string, env: Record<string, string> = {}) => execFileSync(command, { cwd, shell: true, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } });

/** Environment of a build to be played: every developer feature, the scenery, the API through the page's own server. */
export const PLAYED = { VITE_API_URL: '/api', VITE_PLACES_BASE_URL: 'places-dev', F_LIGHT_DEV_FEATURES: devFeaturesOf(['--dev']).join() };

export const builds = join(perf, 'builds');
/** Other commits' files while they are built, of every copy of the repo on this computer. */
const checkouts = join(tmpdir(), 'f-light-bench');
/** What was built, for its maker to delete. */
export const made: string[] = [];
export interface BuildOptions { env?: Record<string, string>; minify?: boolean }

export function build(web: string, name: string, { env, minify = true }: BuildOptions = {}) {
  // Its process in the name: other runs here leave it alone, and the next one after it deletes it.
  const outDir = join(builds, `${name}-${process.pid}`);
  console.log(`Building ${name}…`);
  run(web, `pnpm exec vite build --mode bench --logLevel error ${minify ? '' : '--minify false '}--emptyOutDir --outDir "${outDir}"`, env);
  made.push(outDir);
  return outDir;
}

/** Builds another commit, in a worktree of its own that is removed after. */
export function buildRef(ref: string, options: BuildOptions = {}) {
  const sha = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { cwd: repo, encoding: 'utf8' }).trim();
  removeOldBuilds(checkouts); // left by a run that was stopped
  const tree = join(checkouts, `${sha.slice(0, 7)}-${process.pid}`); // its process in the name, as build's: another copy may build the same commit now
  execFileSync('git', ['worktree', 'add', '--detach', tree, sha], { cwd: repo, stdio: 'ignore' });
  try {
    if (!existsSync(join(tree, 'apps/web/src/dev/bench.ts'))) throw new Error(`${ref} is from before the benchmark: it can't be compared.`);
    run(tree, 'pnpm install --prefer-offline --frozen-lockfile');
    // Not in git: a phone or headset draws them, so both builds have this copy's.
    const tiles = 'apps/web/public/tiles';
    if (existsSync(join(repo, tiles))) cpSync(join(repo, tiles), join(tree, tiles), { recursive: true });
    return build(join(tree, 'apps/web'), sha.slice(0, 7), options);
  } finally {
    // Not git worktree remove: on Windows it leaves the packages' links behind, and the next run stops at them.
    rmSync(tree, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // links are removed, not followed
    execFileSync('git', ['worktree', 'prune'], { cwd: repo });
  }
}

/** Why this computer's places server can't give a map's scenery; undefined when it can. */
export async function noScenery(map: string) {
  if (isSelfContained(map)) return undefined;
  const lists = await Promise.all(['index', 'drafts'].map(async (list) => {
    const res = await fetch(`http://127.0.0.1:${process.env.GEODATA_PORT ?? 8790}/places/${list}.json`, { signal: AbortSignal.timeout(20_000) });
    return ((await res.json()) as { places: { slug: string }[] }).places;
  })).catch(() => undefined);
  if (!lists) return 'The scenery\'s server does not answer: pnpm --filter geodata dev';
  const slugs = lists.flat().map(({ slug }) => slug);
  return slugs.includes(map) ? undefined : `The places server has no map ${map}; it has ${slugs.join(', ')}`;
}
