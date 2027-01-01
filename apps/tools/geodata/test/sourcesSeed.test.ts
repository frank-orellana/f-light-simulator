import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ensureSourcesSeeded, initIndex, listAllSources } from '../src/db.ts';
import { DEFAULT_SOURCES } from '../src/defaultSources.ts';
import provenance from '../src/provenance.json' with { type: 'json' };

test('a source added to the code reaches an index made before it, and edited rows stay as they are', () => {
  const db = new DatabaseSync(':memory:');
  initIndex(db);
  const [edited, ...rest] = DEFAULT_SOURCES;
  ensureSourcesSeeded(db, [edited, ...rest.slice(1)]);
  db.prepare('UPDATE sources SET licence = ? WHERE id = ?').run('Checked by hand', edited.id);
  assert.equal(ensureSourcesSeeded(db, DEFAULT_SOURCES), DEFAULT_SOURCES.length);
  const rows = listAllSources(db);
  assert.deepEqual(rows.map((r) => r.id).sort(), DEFAULT_SOURCES.map((s) => s.id).sort());
  assert.equal(rows.find((r) => r.id === edited.id)!.licence, 'Checked by hand');
});

test('no credit holds a note to ourselves: players read it on the map', () => {
  assert.deepEqual(DEFAULT_SOURCES.filter((s) => /\b(check|exact wording|see site)\b/i.test(s.credit ?? '')).map((s) => s.id), []);
});

test('the list says of each source how far we are with it, once, and its record exists', () => {
  const records = new Set(JSON.stringify(provenance).match(/"id":"[^"]+"/g));
  assert.equal(new Set(DEFAULT_SOURCES.map((s) => s.id)).size, DEFAULT_SOURCES.length);
  assert.deepEqual(DEFAULT_SOURCES.filter((s) => !s.state).map((s) => s.id), []);
  assert.deepEqual(DEFAULT_SOURCES.filter((s) => s.provenance && !records.has(`"id":"${s.provenance}"`)).map((s) => s.id), []);
});
