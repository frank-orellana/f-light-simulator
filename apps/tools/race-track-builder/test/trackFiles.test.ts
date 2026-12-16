import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseTrack } from '@f-light/core/race/track';
import { addTrackToRegistry, listTracks, saveTrack, TRACK_ID, trackVar } from '../trackFiles.ts';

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

test('trackVar: camel case, a leading digit made safe', () => {
  assert.equal(trackVar('town-strip-loop'), 'townStripLoop');
  assert.equal(trackVar('loop'), 'loop');
  assert.equal(trackVar('9-gates'), '_9Gates');
  assert.equal(trackVar('pond-2-fast'), 'pond2Fast');
});

test('addTrackToRegistry: an import after the last track import, and an entry at the end of TRACKS', () => {
  const once = addTrackToRegistry(REGISTRY, 'harbour-run');
  assert.match(once, /import townStripLoop from '\.\.\/data\/tracks\/town-strip-loop\.json' with \{ type: 'json' \};\nimport harbourRun from '\.\.\/data\/tracks\/harbour-run\.json' with \{ type: 'json' \};\nimport \{ fitsTrack/);
  assert.match(once, /export const TRACKS: readonly RaceTrack\[\] = \[parseTrack\(townStripLoop\), parseTrack\(harbourRun\)\];/);
  const twice = addTrackToRegistry(once, '9-gates');
  assert.match(twice, /harbour-run\.json' with \{ type: 'json' \};\nimport _9Gates from '\.\.\/data\/tracks\/9-gates\.json'/);
  assert.match(twice, /\[parseTrack\(townStripLoop\), parseTrack\(harbourRun\), parseTrack\(_9Gates\)\]/);
  // Already listed: unchanged.
  assert.equal(addTrackToRegistry(twice, 'harbour-run'), twice);
  assert.equal(addTrackToRegistry(REGISTRY, 'town-strip-loop'), REGISTRY);
  assert.throws(() => addTrackToRegistry('export const TRACKS = [];', 'new'), /no track imports/);
});

test('addTrackToRegistry: the game\'s own tracks.ts takes a new track', () => {
  const source = readFileSync(join(core, 'race/tracks.ts'), 'utf8');
  const out = addTrackToRegistry(source, 'zz-test-track');
  assert.ok(out.includes("import zzTestTrack from '../data/tracks/zz-test-track.json' with { type: 'json' };"));
  assert.ok(out.includes('parseTrack(zzTestTrack)];'));
});

test('saveTrack and listTracks: write, list in the game, read back (temporary folder)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'track-builder-'));
  const tracks = join(dir, 'tracks');
  mkdirSync(tracks);
  const registry = join(dir, 'tracks.ts');
  writeFileSync(registry, REGISTRY);
  writeFileSync(join(tracks, 'town-strip-loop.json'), '{"id":"town-strip-loop"}\n');

  assert.deepEqual(saveTrack(tracks, registry, 'harbour-run', '{"id":"harbour-run","laps":2}'), { saved: 'harbour-run', new: true });
  assert.equal(readFileSync(join(tracks, 'harbour-run.json'), 'utf8'), '{"id":"harbour-run","laps":2}\n');
  assert.match(readFileSync(registry, 'utf8'), /parseTrack\(harbourRun\)\];/);
  // Saving it again: not new, listed once.
  assert.deepEqual(saveTrack(tracks, registry, 'harbour-run', '{"id":"harbour-run","laps":3}\n'), { saved: 'harbour-run', new: false });
  assert.equal(readFileSync(registry, 'utf8').match(/harbourRun\)/g)!.length, 1);
  assert.deepEqual(listTracks(tracks), [{ id: 'harbour-run', laps: 3 }, { id: 'town-strip-loop' }]);
  // A body for another id, or not JSON: nothing written.
  assert.throws(() => saveTrack(tracks, registry, 'other', '{"id":"harbour-run"}'), { message: 'id' });
  assert.throws(() => saveTrack(tracks, registry, 'broken', '{nope'), SyntaxError);
  assert.equal(listTracks(tracks).length, 2);
});

test('the shipped track files read back as valid tracks', () => {
  const files = listTracks(join(core, 'data/tracks'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const track = parseTrack(file);
    assert.ok(TRACK_ID.test(track.id), track.id);
  }
});
