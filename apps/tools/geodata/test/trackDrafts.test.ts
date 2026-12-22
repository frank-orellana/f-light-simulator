import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseTrack } from '../../../../packages/core/src/race/track.ts';
import { trackStore } from '../../trackLibrary.ts';
import { tracksFor } from '../src/placesApi.ts';

test('Geodata shows the working copy once and follows step order', async () => {
  const store = trackStore(mkdtempSync(join(tmpdir(), 'place-tracks-')));
  const track = parseTrack(JSON.parse(readFileSync(join(import.meta.dirname, '../../../../packages/core/src/data/tracks/town-strip-loop.json'), 'utf8')));
  mkdirSync(store.released, { recursive: true });
  mkdirSync(store.drafts, { recursive: true });
  writeFileSync(join(store.released, track.id + '.json'), JSON.stringify(track));
  const reversed = { ...track, sequence: [...track.sequence].reverse() };
  writeFileSync(join(store.drafts, track.id + '.json'), JSON.stringify({ base: null, track: reversed }));
  const rows = await tracksFor(track.map, store);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].draft, rows[0].released, rows[0].stale, rows[0].objects], [true, true, true, 0]);
  const [x, , z] = track.gates.find(g => g.id === reversed.sequence[0].gate)!.position;
  assert.deepEqual(rows[0].path[0], [Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
  assert.deepEqual(await tracksFor('unrelated', store), []);
});
