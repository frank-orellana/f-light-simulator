// A trial of maps (place/trial.ts): what it changes goes live and comes back, and nobody else's change is lost.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { dropTrial, placesOf, startTrial, summed, swapTrial, trialChanges, undoSwap } from '../src/place/trial.ts';

async function withTrial(work: (at: { live: string; trial: string; backup: string; put: (folder: string, file: string, text: string) => void; get: (folder: string, file: string) => string }) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'trial-')), live = join(dir, 'live'), trial = join(dir, 'trials/yards');
  const put = (folder: string, file: string, text: string) => { mkdirSync(dirname(join(folder, file)), { recursive: true }); writeFileSync(join(folder, file), text); };
  const place = (slug: string) => JSON.stringify({ id: slug, slug, name: slug, kind: 'airport', version: 1, origin: { lat: 0, lon: 0 }, files: [], release: { shippable: true }, bundleIn: [] });
  for (const slug of ['kbos', 'kowd']) { put(live, `${slug}/place.json`, place(slug)); put(live, `${slug}/terrain.bin`, `${slug} ground`); }
  put(live, 'tiles/city/14/1/2.bin', 'city');
  try {
    await startTrial(trial, live);
    await work({ live, trial, backup: join(dir, 'backup'), put, get: (folder, file) => readFileSync(join(folder, file), 'utf8') });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('only what the trial changed goes live, the old is kept, and undo brings it back', () => withTrial(async ({ live, trial, backup, put, get }) => {
  const places = placesOf(trial);
  put(places, 'kbos/terrain.bin', 'better ground');
  put(places, 'kowd/terrain.bin', 'kowd ground'); // written again, the same bytes
  put(places, 'tiles/city/14/1/3.bin', 'new tile');
  assert.deepEqual(await trialChanges(trial), { changed: ['kbos/terrain.bin'], added: ['tiles/city/14/1/3.bin'], gone: [] });
  await swapTrial(trial, backup);
  assert.deepEqual([get(live, 'kbos/terrain.bin'), get(live, 'tiles/city/14/1/3.bin'), get(backup, 'kbos/terrain.bin')], ['better ground', 'new tile', 'kbos ground']);
  assert.equal(existsSync(join(backup, 'kowd/terrain.bin')), false);
  assert.match(get(live, 'index.json'), /"kbos"[^]*"kowd"/);
  await assert.rejects(swapTrial(trial, `${backup}2`), /Swapped already/);
  await undoSwap(trial);
  assert.deepEqual([get(live, 'kbos/terrain.bin'), existsSync(join(live, 'tiles/city/14/1/3.bin'))], ['kbos ground', false]);
}));

test('a live file that another changed meanwhile is not written over', () => withTrial(async ({ live, trial, backup, put, get }) => {
  put(placesOf(trial), 'kbos/terrain.bin', 'better ground');
  put(live, 'kbos/terrain.bin', "another's ground");
  await assert.rejects(swapTrial(trial, backup), /Live was changed.*kbos\/terrain\.bin/);
  assert.deepEqual([get(live, 'kbos/terrain.bin'), existsSync(backup)], ["another's ground", false]);
}));

test('a tile that the live server made anew itself, the same as the trial\'s, stops no swap', () => withTrial(async ({ live, trial, backup, put, get }) => {
  for (const places of [placesOf(trial), live]) { put(places, 'tiles/city/14/1/2.bin', 'newer city'); put(places, 'tiles/city/14/1/3.bin', 'new tile'); }
  put(placesOf(trial), 'kbos/terrain.bin', 'better ground');
  await swapTrial(trial, backup);
  assert.deepEqual([get(live, 'kbos/terrain.bin'), get(live, 'tiles/city/14/1/2.bin')], ['better ground', 'newer city']);
}));

test('a trial that lacks files is not swapped, and one with changes is not dropped unasked', () => withTrial(async ({ trial, backup, put }) => {
  put(placesOf(trial), 'kowd/terrain.bin', 'other ground');
  await assert.rejects(dropTrial(trial, false), /1 changed files/);
  rmSync(join(placesOf(trial), 'tiles/city/14/1/2.bin'));
  await assert.rejects(swapTrial(trial, backup), /lacks 1 files/);
  await dropTrial(trial, true);
  assert.equal(existsSync(trial), false);
}));

test('the changes by map and by kind of tile', () => {
  assert.deepEqual(summed(['kbos/terrain.bin', 'kbos/place.json', 'tiles/city/14/1/2.bin', 'tiles/city/14/1/3.bin']), { maps: ['kbos'], tiles: { city: 2 } });
});
