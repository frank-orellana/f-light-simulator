import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { describeVersion, KEEP, readResults, removeOldBuilds, saveResult, servers } from '../e2e/perfStore.ts';

const dir = mkdtempSync(join(tmpdir(), 'perf-store-'));
process.env.FLIGHT_PERF_DIR = dir;
beforeEach(() => rmSync(dir, { recursive: true, force: true }));
after(() => rmSync(dir, { recursive: true, force: true }));
/** No process has it: they are multiples of 4 on Windows, and under 2^22 on Linux. */
const ENDED = 99_999_999;

test('the newest results of each device, screen and preset are kept, with the copy that took them', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 10, minute));
  const phone = { name: '3 phone', browser: 'Chrome 158 Android', screen: 'full', preset: 'low' };
  saveResult({ ...phone, name: 'Tablet' }, at(0));
  saveResult({ ...phone, preset: 'high' }, at(0));
  for (let i = 0; i < KEEP + 3; i++) saveResult({ ...phone, browser: `Chrome ${158 + i % 2} Android`, session: String(i) }, at(i + 1));
  const kept = readResults<{ name: string; preset: string; session?: string; from: { copy: string } }>();
  assert.deepEqual(kept.filter((one) => one.session).map((one) => one.session), Array.from({ length: KEEP }, (_, i) => String(i + 3)));
  assert.equal(kept.length, KEEP + 2);
  assert.ok(kept.every((one) => one.from.copy));
});

test('a result being written by another copy is left out', () => {
  saveResult({ name: 'a', screen: 'full', preset: 'low' });
  writeFileSync(join(dir, 'results', '2026-12-23T10-00-00-b.json'), '{"name": "b"');
  assert.equal(readResults().length, 1);
});

test('only servers that still run are listed', () => {
  mkdirSync(join(dir, 'serving'), { recursive: true });
  for (const pid of [process.pid, ENDED]) writeFileSync(join(dir, 'serving', `${pid}.json`), JSON.stringify({ pid }));
  assert.deepEqual(servers().map((one) => one.pid), [process.pid]);
  assert.deepEqual(readdirSync(join(dir, 'serving')), [`${process.pid}.json`]);
});

test('builds are deleted once their process has ended', () => {
  const builds = join(dir, 'builds'), names = [`serve-${process.pid}`, `here-${ENDED}`, 'abc1234', 'here'];
  for (const name of names) mkdirSync(join(builds, name), { recursive: true });
  utimesSync(join(builds, 'here'), 0, 0);
  removeOldBuilds(builds);
  assert.deepEqual(names.filter((name) => existsSync(join(builds, name))), [names[0], 'abc1234']);
});

test('a version says its commit, and whether there were changes', () => {
  assert.equal(describeVersion('0.2.0').sha, '?');
  const { sha, dirty } = describeVersion('0.2.0+0000000.dirty.a1b2c3');
  assert.deepEqual([sha, dirty], ['0000000', true]);
});
