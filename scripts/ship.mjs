// Pushes what is committed, as AGENTS.md's Git workflow asks: takes in the others' work, checks
// the two together, then pushes. Stops, changing nothing more, at the first thing that is wrong.
//   pnpm ship          pnpm ship --full (pnpm check --full)
//   pnpm ship BRANCH   a reviewed branch on GitHub (or a commit), checked where it was made, becomes main as it is; then it is
//                      deleted there. Only when main has not moved since: else rebase and check it first. Takes it in here too.
//   --watch            with either, or after a push: waits for main's full check on GitHub and says how it ended (some 7 minutes,
//                      exit code 1 if it failed). Run it in the background and nobody has to look.
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { followRun } from './githubRun.ts';
import { help } from './help.ts';

help(import.meta.url);

const cwd = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const stop = (why) => { console.error(why); process.exit(1); };
const pnpm = (command) => spawnSync(`pnpm ${command}`, { cwd, shell: true, stdio: 'inherit' }).status === 0;

const BENCH = /(^|\n)(apps\/web\/(src\/render|public)\/|pnpm-lock)/;
const hint = (files) => { if (BENCH.test(files)) console.log('\nIt changes what is drawn: was pnpm bench run? (docs/TOOLS.md)'); };
/** The end: main's check on GitHub too, where asked for. */
async function done() {
  if (!process.argv.includes('--watch')) process.exit();
  git('fetch', '-q', 'origin', 'main');
  const commit = git('rev-parse', 'origin/main'), passed = await followRun('--event', 'push', '--commit', commit);
  console.log(passed ? `main is green: ${commit.slice(0, 8)}` : `main is RED: ${commit.slice(0, 8)}. Fix or revert it before anything else.`);
  process.exit(passed ? 0 : 1);
}

const given = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (given) {
  git('fetch', '-q', '--prune', 'origin');
  const has = (ref) => { try { return git('rev-parse', '--verify', '-q', `${ref}^{commit}`); } catch { return undefined; } };
  const onGitHub = has(`refs/remotes/origin/${given}`), tip = onGitHub ?? has(given);
  if (!tip || given === 'main') stop(`${given}: no such branch on GitHub, and no commit here.`);
  const main = git('rev-parse', 'origin/main');
  const within = (older, newer) => { try { git('merge-base', '--is-ancestor', older, newer); return true; } catch { return false; } };
  const inMain = within(tip, main);
  if (!inMain && !within(main, tip)) stop(`main has moved since ${given} began. In its copy: git fetch, git rebase origin/main, pnpm check, git push --force-with-lease; then again.`);
  const ours = git('log', '--oneline', `${main}..${tip}`);
  if (inMain) console.log(`${given} is in main already.`);
  else {
    git('push', 'origin', `${tip}:refs/heads/main`);
    console.log(`Pushed to main:\n${ours}`);
    hint(git('diff', '--name-only', main, tip));
  }
  if (onGitHub) git('push', `--force-with-lease=refs/heads/${given}:${tip}`, 'origin', `:refs/heads/${given}`);
  if (git('branch', '--show-current') === 'main') {
    try { git('pull', '--ff-only'); } catch (err) { console.log(`Not taken in here: ${err.stderr || err.message}`); }
  }
  await done();
}

const changes = git('status', '--porcelain');
if (changes) stop(`Commit or put away these first:\n${changes}`);
const branch = git('branch', '--show-current');
if (!branch) stop('Not on a branch.');

for (let tries = 0; tries < 3; tries++) {
  const before = git('rev-parse', 'HEAD');
  try {
    git('pull', '--rebase');
  } catch (err) {
    stop(`${err.stderr || err.message}\nThe pull did not go through. If files conflict: git status, fix them, git add, git rebase --continue; then pnpm ship again.`);
  }
  const ours = git('log', '--oneline', '@{upstream}..HEAD');
  if (!ours) {
    console.log('Nothing to push; level with the others.');
    await done();
  }
  const files = git('diff', '--name-only', '@{upstream}...HEAD');
  const changed = git('diff', '--name-only', before, 'HEAD');
  if (changed) console.log(`Taken in: ${changed.split('\n').length} files of the others'.`);
  if (/(^|\n)pnpm-lock\.yaml/.test(changed) && !pnpm('install --frozen-lockfile')) stop('pnpm install failed.');
  // Everything once; what the others pushed during that long check, by what it reaches (GitHub checks the rest).
  const full = tries === 0 && process.argv.includes('--full');
  if (!pnpm(`check${full ? ' --full' : ''}`)) stop('\nNot pushed: the checks fail.');
  try {
    git('push');
    console.log(`\nPushed to ${branch}:\n${ours}`);
    hint(files);
  } catch (err) {
    if (!/rejected|fetch first/.test(err.stderr)) stop(err.stderr || err.message);
    console.log('Someone pushed meanwhile: again.');
    continue;
  }
  await done();
}
stop('Others keep pushing first: try again.');
