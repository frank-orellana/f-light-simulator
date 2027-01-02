// When a job of `pnpm job` may start: a heavy one once the computer is cool, a long light one once no heavy one waits for that.
// Only the start waits: what runs is never paused, and its next steps don't wait for the temperature either (Frank, 2027-01-01).
import type { heat } from './heat.ts';
import { roomFor, time, type Job } from './jobState.ts';

/** The computer, its clock and the other jobs: the tests have their own. */
export interface Computer {
  now(): number;
  wait(ms: number): Promise<unknown>;
  heat(): ReturnType<typeof heat>;
  /** Bytes of memory. */
  free(): number;
  /** The jobs that wait or run now, without this one. */
  others(name: string): Job[];
  /** Waits for the other heavy runs (takeTurn). */
  turn(name: string, say: (other: string) => void): Promise<() => void>;
}

const LOOK_MS = 20_000, HOUR = 3_600_000;
/**
 * A long light job lets heavy ones start first for this long at most. Then all the long ones that wait go together: one by one,
 * as each had waited long enough, they would keep the computer warm without a break.
 */
export const LETS_FIRST_MS = 2 * HOUR;
/** A heavy job waits for a cool computer this long at most, then fails: nothing of ours keeps it hot for that long, so somebody has to look. */
export const COOLS_IN_MS = 6 * HOUR;

/** Whether a heavy job waits for the computer to cool. */
const isCooling = ({ heavy, phase, on }: Job) => heavy && phase === 'waiting' && on?.reason === 'cooling';

/** Waits until the job's step may start, and counts what it waited for; what it gives is to be called when the step is over. Undefined: it gave up, and job.waitingFor says why. */
export async function roomToStart(job: Job, computer: Computer, { note, save }: { note: (line: string) => void; save: () => void }): Promise<(() => void) | undefined> {
  /** Closes the wait on now, and opens the next: `why` is what it says meanwhile. */
  const waiting = (next?: { reason: string; why: string }) => {
    const { on } = job, now = computer.now();
    if (next && on?.reason === next.reason) {
      job.waitingFor = next.why;
    } else {
      if (on) job.waited[on.reason] = (job.waited[on.reason] ?? 0) + now - on.since;
      if (next) note(`waiting: ${next.why}`);
      job.on = next && { reason: next.reason, since: now };
      job.waitingFor = next?.why ?? '';
    }
    if (next) job.phase = 'waiting';
    save();
  };
  const waitedFor = (reason: string) => (job.waited[reason] ?? 0) + (job.on?.reason === reason ? computer.now() - job.on.since : 0);

  if (!job.heavy) {
    if (!job.long || job.step > 1) return () => {};
    for (;;) {
      const others = computer.others(job.name), { on } = job;
      const first = others.find(isCooling);
      if (!first) break;
      if (waitedFor('heavy jobs first') >= LETS_FIRST_MS || (on && others.some((other) => other.wentAhead !== undefined && other.wentAhead >= on.since))) {
        job.wentAhead = computer.now();
        break;
      }
      waiting({ reason: 'heavy jobs first', why: `heavy jobs first: ${first.name} waits for the computer to cool (this one starts after ${time(LETS_FIRST_MS)} at most)` });
      await computer.wait(LOOK_MS);
    }
    if (job.on) waiting();
    return () => {};
  }

  const full = () => roomFor(job.step === 1 ? computer.heat() : undefined, computer.free());
  for (;;) {
    const why = full();
    if (why) {
      waiting(why);
      if (waitedFor('cooling') >= COOLS_IN_MS) {
        waiting();
        job.waitingFor = `not started: the computer did not cool in ${time(COOLS_IN_MS)} (${why.why})`;
        note(job.waitingFor);
        return undefined;
      }
      await computer.wait(LOOK_MS);
      continue;
    }
    // Of those that waited for it to cool, the one that came first: whichever looked first, one could miss its turn again and again.
    const earlier = job.step === 1 && computer.others(job.name).find((other) => isCooling(other) && other.started < job.started);
    if (earlier) {
      waiting({ reason: 'another heavy job', why: `${earlier.name} came first` });
      await computer.wait(LOOK_MS);
      continue;
    }
    const over = await computer.turn(job.name, (other) => { waiting({ reason: 'another heavy job', why: other }); });
    // It may have become hot while the other ran.
    if (!full()) {
      waiting();
      return over;
    }
    over();
  }
}
