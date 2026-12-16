import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCsv } from '../src/csv.ts';

test('parseCsv: rows keyed by the header, quoted fields, escaped quotes and embedded newlines', () => {
  const text = 'ident,name,notes\nKBOS,"Logan, Boston","said ""hi""\nthen left"\nKOWD,Norwood,\n';
  assert.deepEqual(parseCsv(text), [
    { ident: 'KBOS', name: 'Logan, Boston', notes: 'said "hi"\nthen left' },
    { ident: 'KOWD', name: 'Norwood', notes: '' },
  ]);
});

test('parseCsv: CRLF line ends, a UTF-8 BOM, no final newline and short rows', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n1,2\r\n3'), [{ a: '1', b: '2' }, { a: '3', b: '' }]);
});

test('parseCsv: blank lines are skipped; no text, no rows', () => {
  assert.deepEqual(parseCsv('a,b\n\n1,2\n\n'), [{ a: '1', b: '2' }]);
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('a,b\n'), []);
});
