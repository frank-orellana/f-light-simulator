// Pushes what is committed, as AGENTS.md's Git workflow asks: takes in the others' work, checks
// the two together, then pushes. Stops, changing nothing more, at the first thing that is wrong.
//   pnpm ship          pnpm ship --full (pnpm check --full)
//   pnpm ship BRANCH   a reviewed branch on GitHub (or a commit), checked where it was made, becomes main as it is; then it is
//                      deleted there, and taken in here. If main has moved since, its commits are put on top of main and checked
//                      (--full: everything) in a folder of their own first. Conflicts or a failed check: nothing is pushed or changed.
//   --watch            with either, or after a push: waits for main's full check on GitHub and says how it ended (some 7 minutes,
//                      exit code 1 if it failed). Run it in the background and nobody has to look.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { followRun } from './githubRun.ts';
import { help } from './help.ts';

help(import.meta.url);

const cwd = fileURLToPath(new URL('..', import.meta.url));
const gitIn = (folder, ...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (...args) => gitIn(cwd, ...args);
const stop = (why) => { console.error(why); process.exit(1); };
const pnpm = (command, folder = cwd) => spawnSync(`pnpm ${command}`, { cwd: folder, shell: true, stdio: 'inherit' }).status === 0;
const checked = (folder, full) => pnpm(`check${full ? ' --full' : ''}`, folder);
/** What git says when someone else pushed first. */
const beaten = (err) => /rejected|fetch first/.test(err.stderr);
/** What is on GitHub now; again where another git at work in this copy held a branch of its at that moment. */
async function fetch(...more) {
  for (let tries = 1; ; tries++) try {
    return git('fetch', '-q', ...more, 'origin');
  } catch (err) {
    if (tries === 10 || !/cannot lock ref|unable to create .*\.lock/i.test(err.stderr)) stop(err.stderr || err.message);
    await wait(300);
  }
}
const TRIES = 3, BEATEN = 'Someone pushed meanwhile: again.', GIVEN_UP = 'Others keep pushing first: try again.';

const BENCH = /(^|\n)(apps\/web\/(src\/render|public)\/|pnpm-lock)/;
const hint = (files) => { if (BENCH.test(files)) console.log('\nIt changes what is drawn: was pnpm bench run? (docs/TOOLS.md)'); };
/** The end: main's check on GitHub too, where asked for. */
async function done() {
  if (!process.argv.includes('--watch')) process.exit();
  await fetch();
  const commit = git('rev-parse', 'origin/main'), passed = await followRun('--event', 'push', '--commit', commit);
  console.log(passed ? `main is green: ${commit.slice(0, 8)}` : `main is RED: ${commit.slice(0, 8)}. Fix or revert it before anything else.`);
  process.exit(passed ? 0 : 1);
}

/** Where branches are put on top of main: a worktree for each ship under way, by its process number. Outside the copies, so that `pnpm copies` does not take one for a copy. */
const SHIPS = join(homedir(), '.f-light', 'ship');
/** Takes a worktree away whole: node_modules first, which git may follow out of it on Windows. */
function takeAway(folder) {
  try { rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); } catch (err) { console.error(`Left behind: ${folder} (${err.message})`); }
  git('worktree', 'prune');
}
const runs = (pid) => { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } };

/** Puts commits on top of main and checks them there, in a worktree of its own: this copy and the branch stay as they are, and what is wrong ends the program with nothing pushed. */
function createRebase(name) {
  const folder = join(SHIPS, `${process.pid}`);
  let lockfile;
  return {
    /** The newest of them on top of main, checked; main itself when it has them all already. */
    onto(main, tip) {
      if (lockfile === undefined) {
        // Those of ships that were killed.
        let others = [];
        try { others = readdirSync(SHIPS).filter((one) => /^\d+$/.test(one) && (one === `${process.pid}` || !runs(Number(one)))); } catch { /* the first here */ }
        for (const one of others) takeAway(join(SHIPS, one));
        process.on('exit', () => takeAway(folder));
        for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1));
        git('worktree', 'add', '--quiet', '--detach', folder, tip);
      }
      try {
        gitIn(folder, 'rebase', '--quiet', '--no-update-refs', main);
      } catch (err) {
        const files = gitIn(folder, 'diff', '--name-only', '--diff-filter=U');
        stop(`main has moved since ${name} began, and the two conflict${files ? ` in:\n${files}` : `: ${err.stderr || err.message}`}\nNothing was pushed or changed. In its copy: git fetch, git rebase origin/main, pnpm check; push it, then pnpm ship ${name} again.`);
      }
      const now = gitIn(folder, 'rev-parse', 'HEAD');
      if (now === main) return now;
      console.log(`main has moved since ${name} began: its commits are on top of it now, and are checked there.`);
      const packages = gitIn(folder, 'rev-parse', 'HEAD:pnpm-lock.yaml');
      if (packages !== lockfile && !pnpm('install --frozen-lockfile --prefer-offline --reporter=append-only --loglevel=warn', folder)) stop('pnpm install failed. Nothing was pushed or changed.');
      lockfile = packages;
      if (!checked(folder, process.argv.includes('--full'))) stop(`\nNot pushed: the checks of ${name} on top of main fail. Nothing was changed.`);
      return now;
    },
  };
}

const given = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (given) {
  await fetch('--prune');
  const has = (ref) => { try { return git('rev-parse', '--verify', '-q', `${ref}^{commit}`); } catch { return undefined; } };
  const onGitHub = has(`refs/remotes/origin/${given}`), tip = onGitHub ?? has(given);
  if (!tip || given === 'main') stop(`${given}: no such branch on GitHub, and no commit here.`);
  const within = (older, newer) => { try { git('merge-base', '--is-ancestor', older, newer); return true; } catch { return false; } };
  const rebase = createRebase(given);
  for (let tries = 0, newest = tip; ;) {
    const main = git('rev-parse', 'origin/main');
    if (!within(newest, main) && !within(main, newest)) newest = rebase.onto(main, tip);
    if (within(newest, main)) {
      console.log(`${given} is in main already.`);
      break;
    }
    try {
      git('push', 'origin', `${newest}:refs/heads/main`);
      console.log(`Pushed to main:\n${git('log', '--oneline', `${main}..${newest}`)}`);
      hint(git('diff', '--name-only', main, newest));
      break;
    } catch (err) {
      if (!beaten(err)) stop(err.stderr || err.message);
      if (++tries === TRIES) stop(GIVEN_UP);
      console.log(BEATEN);
      await fetch();
    }
  }
  // Only what was shipped: one that got more commits during the check stays.
  if (onGitHub) try { git('push', `--force-with-lease=refs/heads/${given}:${tip}`, 'origin', `:refs/heads/${given}`); } catch (err) { console.log(`${given} was not deleted on GitHub: ${err.stderr || err.message}`); }
  if (git('branch', '--show-current') === 'main') {
    try { git('pull', '--ff-only'); } catch (err) { console.log(`Not taken in here: ${err.stderr || err.message}`); }
  }
  await done();
}

const changes = git('status', '--porcelain');
if (changes) stop(`Commit or put away these first:\n${changes}`);
const branch = git('branch', '--show-current');
if (!branch) stop('Not on a branch.');

for (let tries = 0; tries < TRIES; tries++) {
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
  if (!checked(cwd, full)) stop('\nNot pushed: the checks fail.');
  try {
    git('push');
    console.log(`\nPushed to ${branch}:\n${ours}`);
    hint(files);
  } catch (err) {
    if (!beaten(err)) stop(err.stderr || err.message);
    console.log(BEATEN);
    continue;
  }
  await done();
}
stop(GIVEN_UP);
