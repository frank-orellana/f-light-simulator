import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { heat, stillHot } from './heat.ts';
import { exitCodeOf, jobSummary, quoted, roomFor, type Job } from './jobState.ts';
import { verdict } from './jobVerdict.ts';

const GB = 2 ** 30;

test('hot at 80, and until it is back at 60', () => {
  assert.equal(stillHot([79, 30], false), false);
  assert.equal(stillHot([80, 30], false), true);
  assert.equal(stillHot([61, 30], true), true);
  assert.equal(stillHot([60, 30], true), false);
  assert.equal(stillHot([NaN, 81], false), true);
  assert.equal(stillHot([NaN, NaN], true), false);
  const folder = mkdtempSync(join(tmpdir(), 'f-light-heat-')), file = join(folder, 'hot');
  try {
    const at = (processor: number) => heat(file, () => ({ processor, card: NaN })).hot;
    assert.deepEqual([at(70), at(85), at(70), at(59), at(70)], [false, true, true, false, false]);
    assert.equal(existsSync(file), false);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('a heavy step needs a cool computer and 6 GB', () => {
  const cool = { processor: 55, card: 40, hot: false };
  assert.equal(roomFor(cool, 7 * GB), undefined);
  assert.equal(roomFor(cool, 5 * GB)?.reason, 'memory');
  assert.match(roomFor({ ...cool, processor: 84, hot: true }, 7 * GB)!.why, /^cooling: processor 84 °C/);
});

test('words after -- stay words for the shell', () => {
  assert.equal(quoted(['pnpm check && echo']), 'pnpm check && echo');
  assert.equal(quoted(['node', '-e', 'a("b c")']), 'node -e "a(\\"b c\\")"');
});

const CHECK = `ok   lint: web             40 s
FAIL types: web            12 s
ok   tests: core           30 s  900 pass, 0 fail

== types: web: pnpm --filter @f-light/web exec vue-tsc --noEmit
src/a.ts(3,5): error TS2322: Type 'string' is not assignable.`;

test('verdicts of our commands; else the last lines', () => {
  assert.deepEqual(verdict('pnpm check', 1, CHECK), ['failed: types: web', "src/a.ts(3,5): error TS2322: Type 'string' is not assignable."]);
  assert.deepEqual(verdict('pnpm check', 0, 'ok   docs   1 s\nok   tests: core   30 s  900 pass, 0 fail'), ['all 2 steps passed, 900 tests']);
  assert.deepEqual(verdict('pnpm check --full', 1, `FAIL tests: core 3 s  1 pass, 1 fail\n✖ failing tests:\n✖ adds two (1ms)\n✖ adds two (1ms)`), ['failed: tests: core', '✖ adds two (1ms)']);
  const github = 'https://github.com/x/y/actions/runs/1\nok   code\nFAIL tests   gh run view --job 7 --log-failed\nNot all passed: abc12345';
  assert.deepEqual(verdict('pnpm check --github --no-renders', 1, github), ['Not all passed: abc12345', 'FAIL tests   gh run view --job 7 --log-failed', 'https://github.com/x/y/actions/runs/1']);
  const bench = ['table', ...[1, 2, 3, 4].map((n) => `WORSE low scene${n}: draws 1 → 2`), '\nMeant to cost more? pnpm bench --save, and say why in the commit.'].join('\n');
  assert.deepEqual(verdict('pnpm bench', 1, bench), ['WORSE low scene1: draws 1 → 2', 'and 3 more WORSE', 'Meant to cost more? pnpm bench --save, and say why in the commit.']);
  assert.deepEqual(verdict('pnpm places build kbos', 0, '[step 9/9] Manifest\nplace.json: version 4, 10 files, shippable\nindex.json: 5 places'), ['place.json: version 4, 10 files, shippable']);
  assert.deepEqual(verdict('pnpm places build kbos', 1, '[step 2/9] Ground\nError: no tiles\n    at x'), ['[step 2/9] Ground', 'Error: no tiles']);
  assert.deepEqual(verdict('node x.js', 1, '\u001b[31ma\u001b[0m\nb\n\nc\nd\n'), ['b', 'c', 'd']);
});

const job = (more: Partial<Job>): Job => ({ name: 'j', pid: 1, copy: 'cadet-env-1', heavy: true, steps: ['pnpm check'], step: 1, phase: 'done', waitingFor: '', waited: {}, started: 0, stepAt: 0, verdict: [], ...more });

test('a job in at most six lines; done, failed and running by the exit code', () => {
  const failed = job({ phase: 'failed', code: 1, ended: 400_000, waited: { cooling: 120_000 }, verdict: ['a', 'b', 'c'] });
  const lines = jobSummary(failed, { alive: false, now: 405_000, log: 'C:\\x\\j.log' });
  assert.deepEqual(lines, ['j: FAILED (exit 1) · ran 4 min 40 s · waited 2 min 0 s (cooling 2 min 0 s) · ended 5 s ago', 'a', 'b', 'c', 'log: C:/x/j.log']);
  const waiting = job({ phase: 'waiting', waitingFor: 'cooling: processor 84 °C', on: { reason: 'cooling', since: 10_000 } });
  assert.deepEqual(jobSummary(waiting, { alive: true, now: 70_000, log: 'l' }).slice(0, 3), ['j: still waiting to start · ran 10 s · waited 1 min 0 s (cooling 1 min 0 s)', 'step 1 of 1: pnpm check', 'cooling: processor 84 °C']);
  const running = job({ phase: 'running' });
  assert.equal(jobSummary(running, { alive: true, now: 1000, log: 'l', tail: 'ok   docs  1 s\n' })[2], 'last: ok   docs  1 s');
  assert.match(jobSummary(running, { alive: false, now: 1000, log: 'l' })[0], /LOST/);
  assert.deepEqual([exitCodeOf(failed, false), exitCodeOf(job({ ended: 1, code: 0 }), false), exitCodeOf(running, true), exitCodeOf(running, false)], [1, 0, 3, 1]);
});
