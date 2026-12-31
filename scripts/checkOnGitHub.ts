// The full check of the commit you are on, on GitHub's machines (.github/workflows/check.yml: all of pnpm check --full, and
// more), with the one part they have no graphics card for here at the same time (pnpm renders). Some 6 minutes, 1 of them on
// this computer. For a branch, before it goes to main; the commit becomes public with it.
//
//   pnpm check:github              wait for the result
//   pnpm check:github --no-renders nothing on this computer, for a change that draws nothing
//
// It goes up as a branch of its own, check/COMMIT, which is taken away again at the end. The exit code is 0 only if all passed.
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { help } from './help.ts';

help(import.meta.url);

const run = (file: string, ...args: string[]) => execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
if (run('git', 'status', '--porcelain')) {
  console.error('Commit first: GitHub checks a commit, not what lies in this copy.');
  process.exit(1);
}
const commit = run('git', 'rev-parse', 'HEAD'), branch = `check/${commit.slice(0, 8)}`;
run('git', 'fetch', '-q', 'origin', 'main');
if (run('git', 'merge-base', 'HEAD', 'origin/main') !== run('git', 'rev-parse', 'origin/main')) console.log('Note: main has newer commits. This checks yours without them.');

/** The program's exit code; what it prints is shown where asked for, else only when it fails. */
const ended = (command: string) => new Promise<number>((resolve) => {
  const child = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data: Buffer) => { text += data.toString(); });
  child.on('close', (code) => { if (code) console.log(text); resolve(code ?? 1); });
});
const renders = process.argv.includes('--no-renders') ? undefined : ended('node apps/web/e2e/renders.ts');

interface Run { databaseId: number; status: string; conclusion: string; url: string }
interface Job { name: string; status: string; conclusion: string; databaseId: number }
let failed = false;
run('git', 'push', '-q', 'origin', `${commit}:refs/heads/${branch}`);
try {
  run('gh', 'workflow', 'run', 'check.yml', '--ref', branch);
  let found: Run | undefined;
  for (let i = 0; i < 20 && !found; i++) {
    await wait(3000);
    [found] = JSON.parse(run('gh', 'run', 'list', '--branch', branch, '--event', 'workflow_dispatch', '--limit', '1', '--json', 'databaseId,status,conclusion,url')) as Run[];
  }
  if (!found) throw new Error('GitHub did not start the check.');
  console.log(found.url);
  const told = new Set<string>();
  for (let done = false; !done;) {
    await wait(15_000);
    let state: { status: string; conclusion: string; jobs: Job[] };
    // A minute without the network is no failed check.
    try { state = JSON.parse(run('gh', 'run', 'view', `${found.databaseId}`, '--json', 'status,conclusion,jobs')) as typeof state; } catch { continue; }
    for (const job of state.jobs) {
      if (job.status !== 'completed' || told.has(job.name)) continue;
      told.add(job.name);
      const ok = job.conclusion === 'success';
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${job.name}${ok ? '' : `   gh run view --job ${job.databaseId} --log-failed`}`);
    }
    done = state.status === 'completed';
    if (done) failed = state.conclusion !== 'success';
  }
} finally {
  run('git', 'push', '-q', 'origin', '--delete', branch);
}
if (renders) {
  const code = await renders;
  console.log(`${code ? 'FAIL' : 'ok  '} web: renders, on this computer`);
  failed ||= !!code;
}
console.log(failed ? `Not all passed: ${commit.slice(0, 8)}` : `All passed: ${commit.slice(0, 8)}`);
process.exit(failed ? 1 : 0);
