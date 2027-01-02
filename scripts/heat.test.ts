import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULTS, heat, heatSettings, readState, watchRunning, writeState } from './heat.ts';
import { Averages } from './heatWatch.ts';

/** Feeds `minutes` of one temperature, a reading every 2 s; the events with the second they came. */
function feed(averages: Averages, from: number, seconds: number, processor: number, card = 40) {
  const events: string[] = [];
  for (let s = from; s < from + seconds; s += 2) {
    const { event } = averages.add(s * 1000, { processor, card }, DEFAULTS);
    if (event) events.push(`${event} ${s - from}`);
  }
  return events;
}

test('each average has its own limit, and it is cool again at 75', () => {
  const quick = new Averages();
  assert.deepEqual(feed(quick, 0, 60, 70), []);
  assert.deepEqual(feed(quick, 60, 90, 99), []);
  assert.equal(feed(quick, 150, 120, 99).length, 1);
  assert.match(quick.why, /^processor: 3 min average 9[5-9].*limit 95$/);
  assert.deepEqual(feed(quick, 270, 120, 80), []);
  assert.deepEqual(feed(quick, 390, 20, 70), ['cool 4']);
  const middle = new Averages();
  assert.deepEqual(feed(middle, 0, 400, 93), []);
  assert.equal(feed(middle, 400, 240, 93).length, 1);
  assert.match(middle.why, /10 min average 93/);
  const long = new Averages();
  assert.deepEqual(feed(long, 0, 800, 86), []);
  assert.equal(feed(long, 800, 440, 86).length, 1);
  assert.match(long.why, /20 min average 86/);
  assert.deepEqual(feed(new Averages(), 0, 2400, 84), []);
  const card = new Averages();
  assert.equal(feed(card, 0, 180, NaN, 96).length, 1);
  assert.match(card.why, /^graphics card/);
});

test('the watch decides while it runs; otherwise one reading, remembered', () => {
  const folder = mkdtempSync(join(tmpdir(), 'f-light-heat-'));
  const at = (processor: number) => heat(folder, () => ({ processor, card: NaN }));
  try {
    assert.deepEqual([80, 86, 80, 74, 80].map((d) => at(d).hot), [false, true, true, false, false]);
    writeState({ at: Date.now(), processor: 90, card: null, hot: false, why: '', watch: process.pid }, folder);
    assert.deepEqual([at(20).processor, at(20).hot, at(20).watched], [90, false, true]);
    writeState({ at: Date.now(), processor: 90, card: null, hot: false, why: '', watch: spawnSync(process.execPath, ['-e', '']).pid }, folder);
    assert.equal(watchRunning(readState(folder)), undefined, 'one stopped a moment ago');
    writeState({ at: Date.now() - 60_000, processor: 90, card: null, hot: true, why: 'x', watch: 1 }, folder);
    assert.deepEqual([at(80).processor, at(80).hot, at(80).why], [80, true, 'x']);
    writeState({ at: Date.now() - 3_600_000, processor: 90, card: null, hot: true, why: 'x', watch: 1 }, folder);
    assert.equal(at(80).hot, false);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('settings: a part of them is enough, a limit under resumeAt is refused', () => {
  const folder = mkdtempSync(join(tmpdir(), 'f-light-heat-')), write = (s: object) => writeFileSync(join(folder, 'settings.json'), JSON.stringify(s));
  try {
    assert.equal(heatSettings(folder), DEFAULTS);
    write({ resumeAt: 60 });
    assert.deepEqual(heatSettings(folder), { ...DEFAULTS, resumeAt: 60 });
    write({ limits: [{ seconds: 10, degrees: 50 }] });
    assert.throws(() => heatSettings(folder), /every limit above resumeAt/);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
