import type { TelemetryBatch } from '@f-light/core/telemetry';
import type { EventStore } from '../stores/events.ts';
import type { D1Like } from './types.ts';

const INSERT = `INSERT INTO events (received_at, install_id, app_version, type, controller_key, payload)
  VALUES (?, ?, ?, ?, ?, ?)`;
const INSERT_ERROR = `INSERT INTO errors (received_at, install_id, app_version, level, code, message, payload)
  VALUES (?, ?, ?, ?, ?, ?, ?)`;

export function d1EventStore(db: D1Like): EventStore {
  return {
    async insert(batch: TelemetryBatch, receivedAt: number) {
      // One statement per event in a single batch (D1 caps bound parameters per query).
      // Error reports go to their own table.
      await db.batch(batch.events.map((e) => (e.type === 'error'
        ? db.prepare(INSERT_ERROR).bind(
          receivedAt, batch.installId, batch.appVersion, e.level, e.code, e.message, JSON.stringify(e),
        )
        : db.prepare(INSERT).bind(
          receivedAt, batch.installId, batch.appVersion, e.type,
          'key' in e ? e.key : null, JSON.stringify(e),
        ))));
    },
    async countSince(installId, since) {
      // Errors count too, so a crash loop cannot flood the database.
      const row = await db.prepare(`SELECT
        (SELECT COUNT(*) FROM events WHERE install_id = ?1 AND received_at >= ?2)
        + (SELECT COUNT(*) FROM errors WHERE install_id = ?1 AND received_at >= ?2) AS n`,
      ).bind(installId, since).first<{ n: number }>();
      return row?.n ?? 0;
    },
    async deleteOlderThan(before) {
      const [events, errors] = await db.batch([
        db.prepare('DELETE FROM events WHERE received_at < ?').bind(before),
        db.prepare('DELETE FROM errors WHERE received_at < ?').bind(before),
      ]) as { meta: { changes: number } }[];
      return events.meta.changes + errors.meta.changes;
    },
  };
}
