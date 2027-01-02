import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileOf, keepApp, keepWindows, keptApp, keptWindows, newestPlaces } from '../src/kept.ts';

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

test('for Windows the installer and the portable exe are kept together, beside Android\'s', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'apps-')), [apk, setup, portable] = ['a.apk', 's.exe', 'p.exe'].map((name) => join(folder, 'built-' + name));
  t.after(() => rmSync(folder, { recursive: true }));
  const keep = (text: string, version: string) => { writeFileSync(setup, `setup ${text}`); writeFileSync(portable, `portable ${text}`); return keepWindows('dev', setup, portable, version, folder); };
  const now = () => { const app = keptWindows('dev', folder); return app && [app.setup, app.portable].map((file) => readFileSync(fileOf(file, folder), 'utf8')); };
  writeFileSync(apk, 'android');
  assert.equal(keepApp('dev', apk, '0.2.0+2100.abcdef12', folder), true);
  assert.equal(now(), undefined);
  assert.equal(keep('a', '0.2.0+2100.abcdef12.dirty.a1b2c3'), false);
  assert.equal(keep('b', '0.2.0+2100.abcdef12'), true);
  assert.equal(keep('older', '0.2.0+2099.abcdef12'), false);
  assert.equal(keep('c', '0.2.0+2101.abcdef12'), true);
  assert.deepEqual(now(), ['setup c', 'portable c']);
  assert.equal(keptWindows('test', folder), undefined);
  assert.equal(readFileSync(fileOf(keptApp('dev', folder)!, folder), 'utf8'), 'android');
  assert.equal(readdirSync(folder).filter((name) => name.startsWith('cadet-flight-')).length, 3);
  rmSync(fileOf(keptWindows('dev', folder)!.portable, folder));
  assert.equal(keptWindows('dev', folder), undefined, 'one of the two is gone: neither is offered');
});

test('a map comes from the copy of the repo with its newest build', (t) => {
  const beside = mkdtempSync(join(tmpdir(), 'copies-'));
  t.after(() => rmSync(beside, { recursive: true }));
  const copy = (name: string, version?: number) => {
    const places = join(beside, name, 'apps/tools/geodata/data/places');
    mkdirSync(join(places, 'kbos'), { recursive: true });
    if (version) writeFileSync(join(places, 'kbos/place.json'), '{}');
    writeFileSync(join(places, 'index.json'), JSON.stringify({ places: version ? [{ slug: 'kbos', version }] : [] }));
    return places;
  };
  mkdirSync(join(beside, 'something-else'));
  copy('a');
  assert.equal(newestPlaces(join(beside, 'a'), 'kbos'), undefined);
  copy('b', 22);
  const newest = copy('c', 24);
  copy('d', 9);
  assert.equal(newestPlaces(join(beside, 'a'), 'kbos'), newest);
});
