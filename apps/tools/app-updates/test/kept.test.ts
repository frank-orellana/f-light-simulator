import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileOf, keepApp, keptApp } from '../src/kept.ts';

test('the newest build is kept, alone, and not one a phone would refuse or nobody can make again', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'apps-')), apk = join(folder, 'built');
  t.after(() => rmSync(folder, { recursive: true }));
  const keep = (text: string, version: string) => { writeFileSync(apk, text); return keepApp('dev', apk, version, folder); };
  const now = () => { const app = keptApp('dev', folder); return app && readFileSync(fileOf(app, folder), 'utf8'); };
  assert.equal(now(), undefined);
  assert.equal(keep('a', '0.2.0+2100.abcdef12.dirty.a1b2c3'), false);
  assert.equal(keep('b', '0.2.0+abcdef12'), false);
  assert.equal(keep('c', '0.2.0+2100.abcdef12'), true);
  assert.equal(keep('older', '0.2.0+2099.abcdef12'), false);
  assert.equal(now(), 'c');
  assert.equal(keep('again', '0.2.0+2100.abcdef12'), true);
  assert.equal(keep('d', '0.2.0+2101.abcdef12'), true);
  assert.equal(now(), 'd');
  assert.equal(readdirSync(folder).filter((name) => name.endsWith('.apk')).length, 1);
  assert.equal(keptApp('test', folder), undefined);
});
