// A run of the full check on GitHub (.github/workflows/check.yml), followed to its end: for pnpm check --github and pnpm ship --watch.
import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

interface Run { databaseId: number; url: string }
interface Job { name: string; status: string; conclusion: string; databaseId: number }
/** Looks that fail one after another before it gives up: five minutes without the network. */
const GIVE_UP = 20;

const gh = (...args: string[]) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) as unknown;

/** Waits for the newest run that `filter` finds (gh run list's options), and tells each job as it ends. True when all passed. */
export async function followRun(...filter: string[]): Promise<boolean> {
  let found: Run | undefined;
  for (let i = 0; i < 20 && !found; i++) {
    if (i) await wait(3000);
    [found] = gh('run', 'list', '--workflow', 'check.yml', ...filter, '--limit', '1', '--json', 'databaseId,url') as Run[];
  }
  if (!found) throw new Error('GitHub did not start the check.');
  console.log(found.url);
  const told = new Set<string>();
  for (let failures = 0; ;) {
    let state: { status: string; conclusion: string; jobs: Job[] };
    // A minute without the network is no failed check.
    try {
      state = gh('run', 'view', `${found.databaseId}`, '--json', 'status,conclusion,jobs') as typeof state;
      failures = 0;
    } catch (err) {
      if (++failures >= GIVE_UP) throw err;
      await wait(15_000);
      continue;
    }
    for (const job of state.jobs) {
      if (job.status !== 'completed' || told.has(job.name)) continue;
      told.add(job.name);
      const ok = job.conclusion === 'success';
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${job.name}${ok ? '' : `   gh run view --job ${job.databaseId} --log-failed`}`);
    }
    if (state.status === 'completed') return state.conclusion === 'success';
    await wait(15_000);
  }
}
