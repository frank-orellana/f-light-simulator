import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, kindOf, measure, rates, stepsOf, timeOf, type Report } from './cost.ts';

const bash = (command: string, background = false) => ({ name: 'Bash', input: { command, ...(background ? { run_in_background: true } : {}) } });
const line = (id: string, minute: number, usage: object, ...content: object[]) => JSON.stringify({
  type: 'assistant', timestamp: new Date(Date.UTC(2027, 0, 1, 10, minute)).toISOString(), message: { id, model: 'claude-x', usage, content: content.map((c) => ({ type: 'tool_use', ...c })) },
});
const FROM = Date.UTC(2027, 0, 1, 10), TO = Date.UTC(2027, 0, 1, 14);

test('kinds of work: the new commands stand for themselves, and only as commands', () => {
  assert.equal(kindOf([bash('sleep 200; tail x.log')]), 'waiting/reading logs');
  assert.equal(kindOf([bash('pnpm job run checks -- pnpm check', true)]), 'job runner');
  assert.equal(kindOf([bash('cat ~/.f-light/jobs/checks.log')]), 'job runner');
  assert.equal(kindOf([bash('pnpm devices starts s21 --count 3')]), 'device starts');
  assert.equal(kindOf([bash('adb devices')]), 'devices (adb, tabs, locks)');
  assert.equal(kindOf([{ name: 'Edit', input: { file_path: 'docs/TOOLS.md', new_string: 'pnpm job wait' } }]), 'editing');
  assert.equal(kindOf([bash('git diff docs/orchestrator.md')]), 'reading diffs');
  assert.equal(kindOf([]), 'text only (replies, reports)');
});

test('an answer counts once, with its last usage; one copied into another log not again', () => {
  const seen = new Set<string>(), lines = [line('a', 0, { output_tokens: 1 }), line('a', 0, { output_tokens: 9 }, bash('ls'))];
  const [step, ...rest] = stepsOf(lines, 'worker', 'one', seen);
  assert.deepEqual([rest.length, step.usage.output_tokens, step.tools.length], [0, 9, 1]);
  assert.deepEqual(stepsOf(lines, 'worker', 'two', seen), []);
});

const small = { cache_read_input_tokens: 100_000 }, anew = { cache_creation_input_tokens: 100_000 };
const worker = (looks: number) => stepsOf([
  line('s', 0, small, bash('pnpm check', true)),
  ...Array.from({ length: looks }, (_, i) => line(`w${i}`, 1 + i, small, bash('sleep 60'))),
  line('late', 20, anew, bash('pnpm devices lock X')),
], 'worker', 'w');

test('expired caches, jobs and looks; figures that do not grow with the amount of work', () => {
  const report = measure(worker(2), FROM, TO, 4);
  assert.equal(report.expired.worker.steps, 1);
  assert.equal(report.expired.worker.tokens, 200_000);
  assert.deepEqual([report.jobs, report.looks], [1, 2]);
  assert.equal(report.workerHours.toFixed(2), '0.33');
  const figure = (r: Report, label: string) => rates(r).find((f) => f.label.trim().startsWith(label))!.value;
  assert.equal(figure(report, 'waiting'), 100 * 20_000 / 230_000);
  assert.equal(figure(report, 'looks per job'), 2);
  assert.equal(figure(report, 'weighted tokens per merged commit'), 0.0575);
  assert.equal(figure(measure([], FROM, TO, 0), 'weighted tokens per merged commit'), null);
  // The same work twice over: the shares stay, only the totals double.
  const twice = measure([...worker(2), ...worker(2)], FROM, TO, 8);
  assert.deepEqual(rates(twice).map((f) => f.value), rates(report).map((f) => f.value));
  const text = compare(report, measure(worker(1), FROM, TO, 4), 'before');
  assert.match(text, /waiting, share of all tokens +8\.7 % +4\.5 % {2}-4\.2 points/);
  assert.match(text, /looks per job +2\.00 +1\.00 {2}-50 %/);
  assert.ok(text.indexOf('Totals') > text.indexOf('looks per job'));
});

test('times: UTC with Z, else this computer\'s', () => {
  assert.equal(timeOf('2027-01-01T10:00:00Z'), FROM);
  assert.equal(timeOf('2027-01-01 05:00'), new Date(2027, 0, 1, 5).getTime());
  assert.equal(timeOf('2027-01-01'), new Date(2027, 0, 1).getTime());
  assert.equal(timeOf('5:30', new Date(2027, 0, 1, 12)), new Date(2027, 0, 1, 5, 30).getTime());
  assert.throws(() => timeOf('yesterday'), /is no time/);
});
