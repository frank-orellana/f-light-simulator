// Every model and dataset taken in from outside has a whole record (docs/SOURCES.md, "Licences and the record").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const FIELDS = ['id', 'url', 'publisher', 'licence', 'attribution', 'coverage', 'acquired', 'transformations'];
const records = JSON.parse(readFileSync(new URL('../src/provenance.json', import.meta.url), 'utf8')) as Record<string, unknown>[];

test('provenance: every record is complete', () => {
  assert.ok(records.length);
  for (const record of records) {
    const name = String(record.id ?? JSON.stringify(record).slice(0, 80));
    assert.deepEqual(Object.keys(record).sort(), [...FIELDS, 'assets'].sort(), name);
    for (const field of FIELDS) {
      const value = record[field];
      assert.ok(typeof value === 'string' && value.trim() && !/\b(todo|tbd|unknown|unclear)\b/i.test(value), `${name}: ${field}`);
    }
    assert.equal(new URL(record.url as string).protocol, 'https:', name);
    const day = record.acquired as string;
    assert.ok(/^\d{4}-\d\d-\d\d$/.test(day) && new Date(day).toISOString().startsWith(day), `${name}: acquired ${day}`);
    const assets = record.assets as unknown[];
    assert.ok(Array.isArray(assets) && assets.length && assets.every((a) => typeof a === 'string' && a.trim()), `${name}: assets`);
  }
});

test('provenance: each id once', () => {
  const ids = records.map((r) => r.id);
  assert.deepEqual(ids, [...new Set(ids)]);
});
