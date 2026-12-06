import type { TelemetryBatch } from '@f-light/core/telemetry';
import type { EventStore } from './store.ts';

// The subset of Cloudflare's D1 API used here, so this file needs no Workers types and
// tests can supply a SQLite stand-in. This is the only file that talks to D1.
export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  run(): Promise<{ meta: { changes: number } }>;
  first<T>(): Promise<T | null>;
}
export interface D1Like {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<unknown[]>;
}

const INSERT = `INSERT INTO events (received_at, install_id, app_version, type, controller_key, payload)
  VALUES (?, ?, ?, ?, ?, ?)`;

export function d1EventStore(db: D1Like): EventStore {
  return {
    async insert(batch: TelemetryBatch, receivedAt: number) {
      // One statement per event in a single batch (D1 caps bound parameters per query).
      await db.batch(batch.events.map((e) => db.prepare(INSERT).bind(
        receivedAt, batch.installId, batch.appVersion, e.type,
        'key' in e ? e.key : null, JSON.stringify(e),
      )));
    },
    async countSince(installId, since) {
      const row = await db.prepare(
        'SELECT COUNT(*) AS n FROM events WHERE install_id = ? AND received_at >= ?',
      ).bind(installId, since).first<{ n: number }>();
      return row?.n ?? 0;
    },
    async deleteOlderThan(before) {
      const r = await db.prepare('DELETE FROM events WHERE received_at < ?').bind(before).run();
      return r.meta.changes;
    },
  };
}
