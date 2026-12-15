// Test stand-in for Cloudflare D1 on top of node:sqlite (D1 is SQLite), so the real SQL
// and migrations are exercised without the Workers runtime.
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { D1Like, D1Statement } from '../src/d1/types.ts';

export function sqliteD1(): D1Like & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) raw.exec(readFileSync(new URL(f, dir), 'utf8'));

  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v) => statement(sql, v),
    async run() {
      const r = raw.prepare(sql).run(...(values as never[]));
      return { meta: { changes: Number(r.changes) } };
    },
    async all<T>() { return { results: raw.prepare(sql).all(...(values as never[])) as T[] }; },
    async first<T>() { return (raw.prepare(sql).get(...(values as never[])) ?? null) as T | null; },
  });
  return {
    raw,
    prepare: (sql) => statement(sql),
    async batch(statements) {
      raw.exec('BEGIN');
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        raw.exec('COMMIT');
        return out;
      } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
  };
}
