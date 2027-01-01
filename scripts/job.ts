// A long command, run so that an agent does not sit and watch it: everything goes to a log, and `pnpm job wait` answers
// in a few lines. It runs in the foreground: the agent puts it in the background with its own tool.
//   pnpm job run NAME -- COMMAND ...     one command; more steps: --step "..." --step "..." (they stop at the first failure).
//                                        Steps run in the system's shell (cmd on Windows), in the folder you are in.
//   pnpm job run NAME --heavy -- ...     starts when the computer is cool (`pnpm load --heat` says so), then goes on when it
//                                        is not; each step waits for 6 GB free and for the other heavy jobs and full
//                                        checks, in any copy
//   pnpm job wait NAME [--max SECONDS]   returns when it ends, or after 230 s at most (give the call 240 s). Exit code:
//                                        0 done, 1 failed, 3 still running, 2 no such job
//   pnpm job                             the jobs of all copies; state and logs are in ~/.f-light/jobs/
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { freemem, homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { heat } from './heat.ts';
import { help } from './help.ts';
import { describeJob, exitCodeOf, jobSummary, quoted, roomFor, type Job } from './jobState.ts';
import { verdict } from './jobVerdict.ts';
import { HELD_BY, takeTurn } from './turn.ts';

// Only its own words: a step's command may have a --help of its own.
const cutAt = process.argv.indexOf('--');
if (cutAt < 0 || process.argv.slice(0, cutAt).some((a) => a === '--help' || a === '-h')) help(import.meta.url);

const FOLDER = join(homedir(), '.f-light', 'jobs'), ROOT = resolve(import.meta.dirname, '..');
const LOOK_MS = 20_000, LONGEST_WAIT_S = 230;
const fileOf = (name: string, end: 'json' | 'log') => join(FOLDER, `${name}.${end}`);

const read = (name: string): Job | null => { try { return JSON.parse(readFileSync(fileOf(name, 'json'), 'utf8')) as Job; } catch { return null; } };
const save = (job: Job) => {
  const file = fileOf(job.name, 'json');
  writeFileSync(`${file}.tmp`, `${JSON.stringify(job, null, 2)}\n`);
  // Windows refuses while a reader has it open: the next save writes it.
  try { renameSync(`${file}.tmp`, file); } catch { writeFileSync(file, `${JSON.stringify(job, null, 2)}\n`); }
};
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (err) { return (err as NodeJS.ErrnoException).code === 'EPERM'; } };

/** The end of a file from `from` on, at most the last megabyte. */
function textFrom(file: string, from = 0): string {
  let fd: number;
  try { fd = openSync(file, 'r'); } catch { return ''; }
  try {
    const size = fstatSync(fd).size, start = Math.max(from, size - 1024 * 1024);
    const part = Buffer.alloc(Math.max(0, size - start));
    readSync(fd, part, 0, part.length, start);
    return part.toString('utf8');
  } finally { closeSync(fd); }
}

function nameOf(word: string | undefined): string {
  if (!word || !/^[\w.-]+$/.test(word)) throw new Error('A job needs a name of letters, digits, dots and dashes: pnpm job run NAME -- COMMAND');
  return word;
}

/** The child of the step on now: ended with this program, as it is ours. */
let child: ChildProcess | undefined;
function endChild() {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* over already */ }
  else child.kill();
}

/** Waits for room for a heavy step (a cool computer only for the first: work that runs is not paused), counts what it waits for, and takes the turn. */
async function room(job: Job, note: (line: string) => void): Promise<() => void> {
  /** Closes the wait on now, and opens the next: `why` is what it says meanwhile. */
  const waiting = (next?: { reason: string; why: string }) => {
    const { on } = job;
    if (next && on?.reason === next.reason) {
      job.waitingFor = next.why;
    } else {
      if (on) job.waited[on.reason] = (job.waited[on.reason] ?? 0) + Date.now() - on.since;
      if (next) note(`waiting: ${next.why}`);
      job.on = next && { reason: next.reason, since: Date.now() };
      job.waitingFor = next?.why ?? '';
    }
    if (next) job.phase = 'waiting';
    save(job);
  };
  const full = () => roomFor(job.step === 1 ? heat() : undefined, freemem());
  for (;;) {
    const why = full();
    if (why) {
      waiting(why);
      await wait(LOOK_MS);
      continue;
    }
    const over = await takeTurn(`pnpm job ${job.name} in ${ROOT}`, undefined, 2000, (other) => waiting({ reason: 'another heavy job', why: other }));
    // It may have become hot while the other ran.
    if (!full()) {
      waiting();
      return over;
    }
    over();
  }
}

async function run(words: string[]): Promise<number> {
  const name = nameOf(words.shift());
  const steps: string[] = [];
  let heavy = false;
  while (words[0]?.startsWith('--')) {
    const option = words.shift();
    if (option === '--') break;
    if (option === '--heavy') heavy = true;
    else if (option === '--step' && words[0]) steps.push(words.shift()!);
    else throw new Error(`pnpm job run has no option "${option}": --heavy, --step "COMMAND", then -- COMMAND.`);
  }
  if (words.length) steps.push(quoted(words));
  if (!steps.length) throw new Error('Nothing to run: pnpm job run NAME -- COMMAND');
  const before = read(name);
  if (before && !before.ended && alive(before.pid)) {
    console.error(`A job "${name}" is running already (pnpm job wait ${name}): give this one another name.`);
    return 2;
  }
  mkdirSync(FOLDER, { recursive: true });
  const job: Job = { name, pid: process.pid, copy: basename(ROOT), heavy, steps, step: 0, phase: 'waiting', waitingFor: '', waited: {}, started: Date.now(), stepAt: 0, verdict: [] };
  save(job);
  const log = fileOf(name, 'log'), fd = openSync(log, 'w');
  const note = (line: string) => writeSync(fd, `## ${new Date().toLocaleTimeString('sv')} ${line}\n`);
  process.on('exit', endChild);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => process.exit(1));
  let code = 0;
  for (const [i, command] of steps.entries()) {
    job.step = i + 1;
    const over = heavy ? await room(job, note) : () => {};
    note(`step ${i + 1} of ${steps.length}: ${command}`);
    Object.assign(job, { phase: 'running', waitingFor: '', stepAt: fstatSync(fd).size });
    save(job);
    code = await new Promise<number>((done) => {
      child = spawn(command, { shell: true, stdio: ['ignore', fd, fd], env: heavy ? { ...process.env, [HELD_BY]: String(process.pid) } : process.env });
      child.on('error', (err) => { note(err.message); done(1); });
      child.on('close', (status) => done(status ?? 1));
    });
    over();
    job.verdict = verdict(command, code, textFrom(log, job.stepAt));
    if (code) break;
  }
  Object.assign(job, { ended: Date.now(), code, phase: code ? 'failed' : 'done' });
  note(`${job.phase}, exit ${code}`);
  closeSync(fd);
  save(job);
  console.log(jobSummary(job, { alive: true, now: Date.now(), log }).join('\n'));
  return code ? 1 : 0;
}

async function waitFor(words: string[]): Promise<number> {
  const name = nameOf(words[0]);
  const max = words[1] === '--max' ? Number(words[2]) : LONGEST_WAIT_S;
  const until = Date.now() + Math.min(LONGEST_WAIT_S, max > 0 ? max : LONGEST_WAIT_S) * 1000;
  // One just started in the background may not have written yet.
  const appears = Date.now() + 10_000;
  for (;;) {
    const job = read(name);
    if (!job && Date.now() > appears) {
      console.error(`No job "${name}" (pnpm job lists them).`);
      return 2;
    }
    const lives = !!job && alive(job.pid);
    if (job && (job.ended || !lives || Date.now() >= until)) {
      // It may have ended between the reading and the look at its process.
      const last = lives || job.ended ? job : read(name) ?? job;
      const log = fileOf(name, 'log');
      console.log(jobSummary(last, { alive: lives, now: Date.now(), log, tail: textFrom(log, last.stepAt) }).join('\n'));
      return exitCodeOf(last, lives);
    }
    await wait(1000);
  }
}

function list(): number {
  let names: string[] = [];
  try { names = readdirSync(FOLDER).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)); } catch { /* none yet */ }
  const jobs = names.flatMap((n) => read(n) ?? []).sort((a, b) => b.started - a.started).slice(0, 15);
  console.log(jobs.length ? jobs.map((job) => describeJob(job, alive(job.pid), Date.now())).join('\n') : 'No jobs yet.');
  return 0;
}

const [command, ...words] = process.argv.slice(2);
try {
  if (command === 'run') process.exitCode = await run(words);
  else if (command === 'wait') process.exitCode = await waitFor(words);
  else if (!command) process.exitCode = list();
  else throw new Error(`pnpm job has no "${command}": run, wait, or nothing for the list (--help).`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 2;
}
