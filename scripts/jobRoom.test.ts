// When jobs start (jobRoom.ts), by a made-up clock and a made-up computer that warms with what runs and cools without.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COOLS_IN_MS, LETS_FIRST_MS, roomToStart } from './jobRoom.ts';
import type { Job } from './jobState.ts';

const MINUTE = 60_000, GB = 2 ** 30;

/** A day on a computer: jobs that come at a minute of it and run for some; by its clock, 20 s at a time. */
async function day(jobs: { name: string; at: number; runs: number; kind: 'heavy' | 'long' | 'light' }[], { steps = 1, warm = { heavy: 45, long: 12, light: 12 }, base = 64 } = {}) {
  let now = 0, processor = 70, hot = false, turn: string | undefined;
  const sleeping = new Set<{ until: number; wake: () => void }>();
  const wait = (ms: number) => new Promise<void>((wake) => { sleeping.add({ until: now + ms, wake }); });
  const all: Job[] = [], log: string[] = [], started: Record<string, number> = {}, waited: Record<string, Record<string, number>> = {};
  const computer = {
    now: () => now, wait, free: () => 9 * GB,
    heat: () => ({ processor: Math.round(processor), card: 30, hot, why: 'hot', resumeAt: 75, watched: true }),
    others: (name: string) => all.filter((job) => job.name !== name && !job.ended),
    turn: async (name: string, say: (other: string) => void) => {
      if (turn) say(turn);
      while (turn) await wait(2000);
      turn = name;
      return () => { turn = undefined; };
    },
  };
  let left = jobs.length;
  for (const { name, at, runs, kind } of jobs) void (async () => {
    await wait(at * MINUTE);
    const job: Job = { name, pid: 1, copy: 'copy-0', heavy: kind === 'heavy', ...(kind === 'long' && { long: true }), steps: Array<string>(steps).fill('x'), step: 0, phase: 'waiting', waitingFor: '', waited: {}, started: now, stepAt: 0, verdict: [] };
    all.push(job);
    for (job.step = 1; job.step <= steps; job.step++) {
      const over = await roomToStart(job, computer, { note: (line) => log.push(`${Math.round(now / MINUTE)} ${name} ${line}`), save: () => {} });
      if (!over) {
        log.push(`${Math.round(now / MINUTE)} ${name} gave up: ${job.waitingFor}`);
        break;
      }
      started[job.step === 1 ? name : `${name}.${job.step}`] = Math.round(now / MINUTE);
      job.phase = 'running';
      await wait(runs * MINUTE);
      over();
    }
    job.ended = now;
    waited[name] = job.waited;
    left--;
  })();
  while (left) {
    await new Promise((done) => { setImmediate(done); });
    assert.ok(now < 48 * 60 * MINUTE, `never started: ${jobs.filter(({ name }) => started[name] === undefined).map(({ name }) => name).join()}`);
    now += 20_000;
    // Towards what the work on now would bring it to, half of the way in 4 minutes.
    const to = base + all.filter((job) => job.phase === 'running' && !job.ended).reduce((sum, job) => sum + warm[job.heavy ? 'heavy' : job.long ? 'long' : 'light'], 0);
    processor += (to - processor) * (1 - 0.5 ** (1 / 12));
    hot = processor >= 92 || (hot && processor > 75);
    for (const one of sleeping) if (one.until <= now) { sleeping.delete(one); one.wake(); }
  }
  return { started, waited, log };
}

test('a heavy job that waits for the computer to cool starts before the long light ones that come after it; short ones start at once', async () => {
  // A bake makes it hot; the next heavy job waits. Light work at 76 degrees keeps it from cooling.
  const came = [{ name: 'bake', at: 0, runs: 30, kind: 'heavy' }, { name: 'check', at: 32, runs: 10, kind: 'heavy' }] as const;
  const then = (kind: 'long' | 'light') => [33, 50, 70, 90].map((at, i) => ({ name: `pictures${i}`, at, runs: 30, kind }));
  const before = await day([...came, ...then('light')]), after = await day([...came, ...then('long'), { name: 'docs', at: 34, runs: 1, kind: 'light' }]);
  assert.ok(before.started.check > 120, `as it was: the heavy job waited until all light work was over (${before.started.check})`);
  assert.ok(after.started.check < 50, `${after.started.check}`);
  assert.equal(after.started.docs, 34);
  assert.ok(after.started.pictures0 >= after.started.check && after.started.pictures0 <= after.started.check + 1, 'and the long one right after it');
  assert.deepEqual(Object.keys(after.waited.pictures0), ['heavy jobs first']);
  assert.ok(after.log.some((line) => /pictures0 waiting: heavy jobs first: check waits for the computer to cool \(this one starts after 2 h 0 min at most\)/.test(line)));
});

test('a long job starts at once when no heavy one waits for the computer to cool, hot or not', async () => {
  const { started } = await day([{ name: 'bake', at: 0, runs: 60, kind: 'heavy' }, { name: 'next', at: 20, runs: 5, kind: 'heavy' }, { name: 'a', at: 1, runs: 20, kind: 'long' }]);
  assert.equal(started.a, 1);
});

test('what runs goes on, its next steps too, whoever waits', async () => {
  const { started } = await day([{ name: 'bake', at: 0, runs: 20, kind: 'heavy' }, { name: 'pictures', at: 10, runs: 15, kind: 'long' }, { name: 'check', at: 50, runs: 5, kind: 'heavy' }], { steps: 3 });
  assert.deepEqual([started['bake.2'], started['bake.3'], started['pictures.2'], started['pictures.3']], [20, 40, 25, 40]);
});

test('no job waits for ever: a computer that never cools, and heavy and long jobs that keep coming', async () => {
  const hours = (ms: number) => ms / 3_600_000;
  // So warm a room that it stays above 75 degrees with nothing on.
  const summer = await day([{ name: 'bake', at: 0, runs: 30, kind: 'heavy' }, { name: 'check', at: 31, runs: 5, kind: 'heavy' }, { name: 'pictures', at: 40, runs: 30, kind: 'long' }], { base: 80 });
  assert.equal(summer.started.check, undefined);
  assert.ok(summer.log.some((line) => /^39\d check gave up: not started: the computer did not cool in 6 h 0 min/.test(line)), summer.log.join('\n'));
  assert.equal(summer.started.pictures, 40 + LETS_FIRST_MS / MINUTE);

  // One of each every 20 minutes for 10 hours.
  const jobs = Array.from({ length: 30 }, (_, i) => ([{ name: `heavy${i}`, at: 20 * i, runs: 6, kind: 'heavy' }, { name: `long${i}`, at: 20 * i + 5, runs: 25, kind: 'long' }] as const)).flat();
  const busy = await day(jobs);
  for (const { name, at, kind } of jobs) {
    const most = kind === 'long' ? hours(LETS_FIRST_MS) : hours(COOLS_IN_MS), took = (busy.started[name] - at) / 60;
    assert.ok(took <= most + 0.02, `${name} waited ${took} h`);
  }
  const heavy = jobs.filter((job) => job.kind === 'heavy').map(({ name }) => busy.started[name]);
  assert.deepEqual(heavy, heavy.toSorted((a, b) => a - b), 'the heavy ones in the order they came');

  // Light work of three hours that ran already, and another long job every 10 minutes: those that waited 2 h go together, and then it can cool.
  const { started } = await day([{ name: 'bake', at: 0, runs: 30, kind: 'heavy' }, { name: 'download', at: 1, runs: 180, kind: 'light' }, { name: 'check', at: 31, runs: 5, kind: 'heavy' },
    ...Array.from({ length: 30 }, (_, i) => ({ name: `long${i}`, at: 32 + 10 * i, runs: 25, kind: 'long' as const }))]);
  assert.deepEqual([started.long0, started.long11, started.long0 - 32], [started.long0, started.long0, LETS_FIRST_MS / MINUTE]);
  assert.ok(started.check < 200, `${started.check}`);
});
