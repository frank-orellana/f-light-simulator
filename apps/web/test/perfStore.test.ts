import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { captures, describeVersion, KEEP, KEEP_PROFILES, newCapture, readResults, removeOldBuilds, saveResult, servers, deviceFrom, deviceName, rememberDevice } from '../e2e/perfStore.ts';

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

test('the newest captures of the profiler are kept, with what they are of', () => {
  for (let i = 0; i < KEEP_PROFILES + 2; i++) mkdirSync(join(dir, 'profiles', `${1_797_000_000_000 + i}-desktop`), { recursive: true });
  process.env.FLIGHT_PERF_NOTE = 'no shadows';
  const folder = newCapture('android', '0.2.0+0000000', 'woods, high');
  delete process.env.FLIGHT_PERF_NOTE;
  const all = captures(), last = all.at(-1)!;
  assert.equal(all.length, KEEP_PROFILES);
  assert.deepEqual([last.folder, last.what, last.from?.note], [folder, 'woods, high', 'no shadows']);
});

test('a version says its commit, and whether there were changes', () => {
  assert.equal(describeVersion('0.2.0').sha, '?');
  const { sha, dirty } = describeVersion('0.2.0+2036.0000000.dirty.a1b2c3');
  assert.deepEqual([sha, dirty], ['0000000', true]);
});

test('a device keeps one name in every browser, whatever they say of its chip and its pixels', () => {
  const edge = { userAgent: 'Mozilla/5.0 (Linux; Android 10; K)', cores: 8, screen: [384, 832] as [number, number], pixelRatio: 2.8125 };
  const firefox = { ...edge, userAgent: 'Mozilla/5.0 (Android 16; Mobile)', screen: [1014, 468] as [number, number], pixelRatio: 2.3076923 };
  const is = deviceFrom(edge, 'ANGLE (Qualcomm, Adreno (TM) 830, OpenGL ES 3.2)');
  assert.equal(deviceName(is), 'Android Adreno 2340x1080');
  rememberDevice('My phone', is);
  rememberDevice('Another try', is);
  assert.equal(deviceName(deviceFrom(firefox, 'Adreno (TM) 650, or similar')), 'My phone');
  assert.equal(deviceName(deviceFrom({ ...edge, pixelRatio: 3.75 }, 'Adreno (TM) 660')), 'Android Adreno 3120x1440');
});
