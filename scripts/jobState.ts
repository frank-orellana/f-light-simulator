// What `pnpm job` keeps of a job, and how it says it.
import { cut, linesWritten, verdict } from './jobVerdict.ts';

export interface Job {
  name: string; pid: number; copy: string; heavy: boolean; steps: string[];
  /** Light, but so long that it keeps the computer warm. */
  long?: boolean;
  /** A long one's: when it started although a heavy one still waited, as it had waited long enough. */
  wentAhead?: number;
  /** From 1. */
  step: number;
  phase: 'waiting' | 'running' | 'done' | 'failed';
  waitingFor: string;
  /** The wait on now, not yet in `waited`. */
  on?: { reason: string; since: number };
  /** ms by reason. */
  waited: Record<string, number>;
  started: number; ended?: number; code?: number;
  /** Where the step's output starts in the log. */
  stepAt: number;
  verdict: string[];
}

const GB = 2 ** 30, FREE_GB = 6;

/** Why a heavy step may not start now, if it may not. */
export function roomFor(heat: { processor: number; card: number; hot: boolean; why: string; resumeAt: number } | undefined, free: number): { reason: 'cooling' | 'memory'; why: string } | undefined {
  if (heat?.hot) {
    const degrees = [heat.processor && `processor ${heat.processor} °C`, heat.card && `graphics card ${heat.card} °C`].filter(Boolean).join(', ');
    return { reason: 'cooling', why: `cooling: ${degrees} (${heat.why}; waits for ${heat.resumeAt})` };
  }
  if (free < FREE_GB * GB) return { reason: 'memory', why: `memory: ${(free / GB).toFixed(1)} GB free, waits for ${FREE_GB}` };
  return undefined;
}

/** The words after -- as one line for the shell; a single word is a line already. */
export const quoted = (words: string[]) => (words.length === 1 ? words[0] : words.map((w) => (/^[\w@%+=:,./\\-]+$/.test(w) ? w : `"${w.replaceAll('"', '\\"')}"`)).join(' '));

export const time = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min`;
};

const lost = (job: Job, alive: boolean) => !job.ended && !alive;
export const exitCodeOf = (job: Job, alive: boolean) => (job.ended ? (job.code ? 1 : 0) : alive ? 3 : 1);

const state = (job: Job, alive: boolean) => (job.phase === 'done' ? 'done' : job.phase === 'failed' ? `FAILED (exit ${job.code})`
  : lost(job, alive) ? 'LOST (its runner is gone: stopped or crashed)' : job.phase === 'waiting' ? 'still waiting to start' : 'still running');

/** What it has waited by reason, with the wait on now. */
function waits(job: Job, now: number): Record<string, number> {
  const { on } = job;
  return on && !job.ended ? { ...job.waited, [on.reason]: (job.waited[on.reason] ?? 0) + now - on.since } : job.waited;
}

function waited(job: Job, now: number) {
  const parts = Object.entries(waits(job, now)).filter(([, ms]) => ms >= 1000);
  return parts.length ? `waited ${time(parts.reduce((sum, [, ms]) => sum + ms, 0))} (${parts.map(([why, ms]) => `${why} ${time(ms)}`).join(', ')})` : 'no waiting';
}
const ran = (job: Job, now: number) => (job.ended ?? now) - job.started - Object.values(waits(job, now)).reduce((sum, ms) => sum + ms, 0);

/** At most six lines: state and times, the step, the lines that matter, the log. `tail`: the step's output so far. */
export function jobSummary(job: Job, { alive, now, log, tail = '' }: { alive: boolean; now: number; log: string; tail?: string }): string[] {
  const first = `${job.name}: ${state(job, alive)} · ran ${time(ran(job, now))} · ${waited(job, now)}${job.ended ? ` · ended ${time(now - job.ended)} ago` : ''}`;
  const command = job.steps[job.step - 1] ?? '';
  const step = job.steps.length > 1 || !job.ended ? [cut(`step ${job.step} of ${job.steps.length}: ${command}`)] : [];
  let matter = job.verdict;
  if (!job.ended) {
    if (job.phase === 'waiting' && alive) matter = [job.waitingFor];
    else if (lost(job, alive)) matter = verdict(command, 1, tail);
    else matter = linesWritten(tail).slice(-1).map((line) => cut(`last: ${line.trim()}`));
  }
  return [first, ...step, ...matter.slice(0, 3), `log: ${log.replaceAll('\\', '/')}`];
}

export const describeJob = (job: Job, alive: boolean, now: number) =>
  `${job.name.padEnd(20)} ${state(job, alive).padEnd(22)} step ${job.step}/${job.steps.length}  ran ${time(ran(job, now)).padEnd(12)} ${job.copy}  started ${time(now - job.started)} ago`;
