import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseTrack } from '@f-light/core/race/track';
import { addTrackToRegistry, listTracks, changeTrack, library, TRACK_ID } from '../trackFiles.ts';

const core = join(import.meta.dirname, '../../../../packages/core/src');
const REGISTRY = `import { AIRCRAFT } from '../aircraft.ts';
import townStripLoop from '../data/tracks/town-strip-loop.json' with { type: 'json' };
import { fitsTrack, parseTrack, type RaceTrack } from './track.ts';

export const TRACKS: readonly RaceTrack[] = [parseTrack(townStripLoop)];
`;

test('TRACK_ID: file-safe ids only', () => {
  for (const ok of ['town-strip-loop', 'a', '9-gates', 'x'.repeat(63)]) assert.ok(TRACK_ID.test(ok), ok);
  for (const bad of ['', '-lead', 'Upper', 'has space', '../escape', 'a/b', 'x'.repeat(64), 'dot.json']) assert.ok(!TRACK_ID.test(bad), bad);
});


test('addTrackToRegistry: an import after the last track import, and an entry at the end of TRACKS', () => {
  const once = addTrackToRegistry(REGISTRY, 'harbour-run');
  assert.match(once, /import townStripLoop from '\.\.\/data\/tracks\/town-strip-loop\.json' with \{ type: 'json' \};\nimport course_harbour_run from '\.\.\/data\/tracks\/harbour-run\.json' with \{ type: 'json' \};\nimport \{ fitsTrack/);
  assert.match(once, /export const TRACKS: readonly RaceTrack\[\] = \[parseTrack\(townStripLoop\), parseTrack\(course_harbour_run\)\];/);
  const twice = addTrackToRegistry(once, '9-gates');
  assert.match(twice, /harbour-run\.json' with \{ type: 'json' \};\nimport course_9_gates from '\.\.\/data\/tracks\/9-gates\.json'/);
  assert.match(twice, /\[parseTrack\(townStripLoop\), parseTrack\(course_harbour_run\), parseTrack\(course_9_gates\)\]/);
  // Already listed: unchanged.
  assert.equal(addTrackToRegistry(twice, 'harbour-run'), twice);
  assert.equal(addTrackToRegistry(REGISTRY, 'town-strip-loop'), REGISTRY);
  assert.throws(() => addTrackToRegistry('export const TRACKS = [];', 'new'), /no track imports/);
});

test('addTrackToRegistry: the game\'s own tracks.ts takes a new track', () => {
  const source = readFileSync(join(core, 'race/tracks.ts'), 'utf8');
  const out = addTrackToRegistry(source, 'zz-test-track');
  assert.ok(out.includes("import course_zz_test_track from '../data/tracks/zz-test-track.json' with { type: 'json' };"));
  assert.ok(out.includes('parseTrack(course_zz_test_track)];'));
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'track-builder-'));
  const store = { released: join(dir, 'tracks'), drafts: join(dir, 'drafts'), registry: join(dir, 'tracks.ts') };
  mkdirSync(store.released);
  writeFileSync(store.registry, REGISTRY);
  const body = readFileSync(join(core, 'data/tracks/town-strip-loop.json'), 'utf8');
  writeFileSync(join(store.released, 'town-strip-loop.json'), body);
  return { store, track: parseTrack(JSON.parse(body)) };
}

test('incomplete drafts reopen but cannot enter the game, even through the API', () => {
  const { store, track } = setup();
  const id = 'new-course';
  const incomplete = JSON.stringify({ ...track, id, gates: [], slots: [], sequence: [] });
  const draft = changeTrack(store, id, 'new', incomplete);
  assert.deepEqual(library(store)[1].track.gates, []);
  assert.throws(() => changeTrack(store, id, draft.token, null));
  assert.throws(() => changeTrack(store, id, 'new', incomplete), /conflict/);
  assert.throws(() => changeTrack(store, '../bad', 'new', incomplete), /id/);
  assert.throws(() => changeTrack(store, 'other', 'new', incomplete), /id/);
  assert.equal(listTracks(store.released).length, 1);
  assert.equal(readFileSync(store.registry, 'utf8'), REGISTRY);
  const ready = changeTrack(store, id, draft.token, JSON.stringify({ ...track, id }));
  assert.throws(() => changeTrack(store, id, draft.token, null), /conflict/);
  changeTrack(store, id, ready.token, null);
  assert.equal(listTracks(store.released).length, 2);
  assert.ok(library(store).every(row => !row.draft && row.released && !row.live));
  assert.match(readFileSync(store.registry, 'utf8'), /parseTrack\(course_new_course\)/);
});

test('editing a release leaves it playable and a changed base blocks promotion even after reload', () => {
  const { store, track } = setup();
  const path = join(store.released, track.id + '.json');
  const old = readFileSync(path, 'utf8');
  changeTrack(store, track.id, library(store)[0].token, JSON.stringify({ ...track, laps: 8 }));
  assert.equal(readFileSync(path, 'utf8'), old);
  writeFileSync(path, JSON.stringify({ ...track, laps: 7 }));
  const [entry] = library(store);
  assert.ok(entry.stale);
  assert.throws(() => changeTrack(store, track.id, entry.token, null), /conflict/);
  assert.equal(entry.track.laps, 8);
  assert.equal(entry.live?.laps, 7, 'the released course, to compare');
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).laps, 7);
});

test('the shipped track files read back as valid tracks', () => {
  const files = listTracks(join(core, 'data/tracks'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const track = parseTrack(file);
    assert.ok(TRACK_ID.test(track.id), track.id);
  }
});
