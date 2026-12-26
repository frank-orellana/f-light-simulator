// Node's own SQLite behind the part of D1 the stores use (D1 is SQLite), so the SQL and the migrations are the same.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1Like, D1Statement } from '../src/d1/types.ts';

/** Applies the migrations that this database has not had, each whole or not at all. */
export function migrate(raw: DatabaseSync, folder: string): string[] {
  raw.exec('CREATE TABLE IF NOT EXISTS applied_migrations (name TEXT PRIMARY KEY)');
  const had = new Set(raw.prepare('SELECT name FROM applied_migrations').all().map((r) => r.name));
  const todo = readdirSync(folder).filter((f) => f.endsWith('.sql') && !had.has(f)).sort();
  for (const name of todo) {
    raw.exec('BEGIN');
    try {
      raw.exec(readFileSync(join(folder, name), 'utf8'));
      raw.prepare('INSERT INTO applied_migrations VALUES (?)').run(name);
      raw.exec('COMMIT');
    } catch (e) { raw.exec('ROLLBACK'); throw e; }
  }
  return todo;
}

/** The database in this file, up to date; ':memory:' for tests. */
export function sqliteD1(file: string, migrations: string): D1Like & { raw: DatabaseSync } {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON');
  migrate(raw, migrations);

  /** now: at once, with nothing awaited, so that no other request gets into a batch. */
  const statement = (sql: string, values: unknown[] = []): D1Statement & { now(): { meta: { changes: number } } } => ({
    bind: (...v) => statement(sql, v),
    now: () => ({ meta: { changes: Number(raw.prepare(sql).run(...(values as never[])).changes) } }),
    async run() { return this.now(); },
    async all<T>() { return { results: raw.prepare(sql).all(...(values as never[])) as T[] }; },
    async first<T>() { return (raw.prepare(sql).get(...(values as never[])) ?? null) as T | null; },
  });
  return {
    raw,
    prepare: (sql) => statement(sql),
    async batch(statements) {
      raw.exec('BEGIN');
      try {
        const out = (statements as ReturnType<typeof statement>[]).map((s) => s.now());
        raw.exec('COMMIT');
        return out;
      } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
  };
}
