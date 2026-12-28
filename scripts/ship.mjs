// Pushes what is committed, as AGENTS.md's Git workflow asks: takes in the others' work, checks
// the two together, then pushes. Stops, changing nothing more, at the first thing that is wrong.
//   pnpm ship          pnpm ship --full (pnpm check --full)
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { help } from './help.ts';

help(import.meta.url);

const cwd = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const stop = (why) => { console.error(why); process.exit(1); };
const pnpm = (command) => spawnSync(`pnpm ${command}`, { cwd, shell: true, stdio: 'inherit' }).status === 0;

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
    process.exit();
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
    const drawn = /(^|\n)(apps\/web\/(src\/render|public)\/|pnpm-lock)/;
    if (drawn.test(files)) {
      console.log('\nIt changes what is drawn: was pnpm bench run? (docs/TOOLS.md)');
    }
    process.exit();
  } catch (err) {
    if (!/rejected|fetch first/.test(err.stderr)) stop(err.stderr || err.message);
    console.log('Someone pushed meanwhile: again.');
  }
}
stop('Others keep pushing first: try again.');
