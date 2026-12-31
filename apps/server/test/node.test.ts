import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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

const migrations = join(import.meta.dirname, '../migrations');
/** A database as a program of 0011 left it, with a few rows. */
function at0011(file: string): DatabaseSync {
  const db = new DatabaseSync(file), old = folder({});
  for (const name of readdirSync(migrations).filter((f) => f < '0012')) cpSync(join(migrations, name), join(old, name));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON');
  migrate(db, old);
  rmSync(old, { recursive: true });
  db.exec(`
    INSERT INTO "user" (id, name, email, createdAt, updatedAt) VALUES ('u1', 'Ann', 'ann@example.com', '2026-12-01', '2026-12-01');
    INSERT INTO account (id, accountId, providerId, userId, accessToken, scope, createdAt, updatedAt) VALUES ('a1', 'g1', 'google', 'u1', 'token', 'openid', '2026-12-01', '2026-12-01');
    INSERT INTO user_profiles VALUES ('u1', 3, 1, '{}');
    INSERT INTO user_installs VALUES ('u1', 'i1', 1);
    INSERT INTO events (received_at, install_id, app_version, type, payload) VALUES (1, 'i1', '0.2.0', 'session_start', '{}');
    INSERT INTO bug_reports (id, received_at, status, report, files) VALUES ('1226-K7FQ2', 1, 'open', '{}', '[]');`);
  return db;
}

test('a database of 0011 with rows keeps them through the newer migrations', () => {
  const db = at0011(':memory:');
  assert.equal(migrate(db, migrations)[0], '0012_code_requests.sql');
  const row = (sql: string) => ({ ...db.prepare(sql).get() });
  assert.deepEqual(row('SELECT email FROM "user"'), { email: 'ann@example.com' });
  assert.deepEqual(row('SELECT accountId, scope, accessToken FROM account'), { accountId: 'g1', scope: 'openid', accessToken: null });
  assert.deepEqual(row('SELECT version FROM user_profiles'), { version: 3 });
  assert.deepEqual(row('SELECT id, user_id FROM bug_reports'), { id: '1226-K7FQ2', user_id: null });
  assert.deepEqual(row('SELECT count(*) AS n FROM events'), { n: 1 });
});

test('a copy of a database that is in use is whole, and a damaged one is told', () => {
  const dir = folder({ 'text.sqlite': 'x'.repeat(5000) }), file = join(dir, 'f-light.sqlite'), copy = join(dir, 'copy.sqlite');
  const tool = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, '../node/database.ts'), ...args], { maxBuffer: 2 ** 26 });
  const db = at0011(file); // open, and its rows still in the -wal
  const { status, stdout } = tool('copy', file);
  assert.equal(status, 0);
  writeFileSync(copy, stdout);
  db.exec('DELETE FROM events');
  db.close();
  const { migrations: had, rows } = JSON.parse(tool('look', copy).stdout.toString()) as { migrations: string[]; rows: Record<string, number> };
  assert.equal(had.at(-1), '0011_bug_reports.sql');
  assert.deepEqual([rows.events, rows.user, rows.session], [1, 1, 0]);
  assert.deepEqual(readdirSync(dir).sort(), ['copy.sqlite', 'f-light.sqlite', 'text.sqlite'], 'one file, with nothing beside it');
  assert.match(tool('look', join(dir, 'text.sqlite')).stderr.toString(), /not a database/);
  rmSync(dir, { recursive: true });
});
