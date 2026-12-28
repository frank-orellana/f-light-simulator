import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { folderFiles } from '../node/folderFiles.ts';
import { perMinute } from '../node/limiter.ts';
import { migrate } from '../node/sqliteD1.ts';
import { authConfigFrom } from '../src/authConfig.ts';
import { sqliteD1 } from './sqliteD1.ts';

const folder = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'f-light-test-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

test('a database gets each migration once, and a broken one leaves nothing behind', () => {
  const dir = folder({ '1.sql': 'CREATE TABLE a (x);' }), db = new DatabaseSync(':memory:');
  assert.deepEqual(migrate(db, dir), ['1.sql']);
  assert.deepEqual(migrate(db, dir), []);
  writeFileSync(join(dir, '2.sql'), 'CREATE TABLE b (x); CREATE TABLE a (x);');
  assert.throws(() => migrate(db, dir));
  writeFileSync(join(dir, '2.sql'), 'CREATE TABLE b (x);');
  assert.deepEqual(migrate(db, dir), ['2.sql']);
  rmSync(dir, { recursive: true });
});

test('batches asked for at the same time do not mix, and one that fails changes nothing', async () => {
  const db = sqliteD1();
  db.raw.exec('CREATE TABLE t (x INTEGER PRIMARY KEY)');
  const add = (x: number) => db.prepare('INSERT INTO t VALUES (?)').bind(x);
  const done = await Promise.allSettled([db.batch([add(1), add(2)]), db.batch([add(3), add(1)]), db.batch([add(4)])]);
  assert.deepEqual(done.map((d) => d.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.deepEqual(db.raw.prepare('SELECT x FROM t').all().map((r) => r.x), [1, 2, 4]);
});

test('files in a folder are read by bytes, and one that is not there is none', async () => {
  const dir = folder({ a: 'Zürich, Bern' }), files = folderFiles(dir);
  assert.deepEqual([await files.text('a'), await files.range('a', 9, 4), await files.text('b'), await files.range('b', 0, 1)], ['Zürich, Bern', 'Bern', undefined, undefined]);
  rmSync(dir, { recursive: true });
});

test('each IP has so many requests a minute', async () => {
  let now = 0;
  const allow = perMinute(2, () => now), from = (ip: string) => allow(new Request('http://x/', { headers: { 'cf-connecting-ip': ip } }));
  assert.deepEqual([await from('a'), await from('a'), await from('a'), await from('b')], [true, true, false, true]);
  now = 60_000;
  assert.equal(await from('a'), true);
});

test('sign-in settings: none without a secret, and Google only with both of its values', () => {
  assert.equal(authConfigFrom({ AUTH_BASE_URL: 'https://api.example' }, false), undefined);
  const config = authConfigFrom({ AUTH_SECRET: 's'.repeat(32), AUTH_BASE_URL: 'https://api.example', GOOGLE_CLIENT_ID: 'id' }, false);
  assert.deepEqual([config?.baseURL, config?.google, config?.sendEmail], ['https://api.example', undefined, undefined]);
});
