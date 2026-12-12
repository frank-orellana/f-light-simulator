import type { TelemetryBatch } from '@f-light/core/telemetry';
import { MAX_SKIPPED_TYPES, type EventStore, type SkippedType } from '../stores/events.ts';
import type { D1Like } from './types.ts';

const INSERT = `INSERT INTO events (received_at, install_id, app_version, type, controller_key, payload)
  VALUES (?, ?, ?, ?, ?, ?)`;
const INSERT_ERROR = `INSERT INTO errors (received_at, install_id, app_version, level, code, message, payload)
  VALUES (?, ?, ?, ?, ?, ?, ?)`;

// A type already counted adds to its row; a new one gets a row while there are fewer than the cap.
const COUNT_SKIPPED = `INSERT INTO skipped_events (type, count, first_at, last_at, app_version)
  SELECT ?1, ?2, ?3, ?3, ?4
  WHERE EXISTS (SELECT 1 FROM skipped_events WHERE type = ?1)
    OR (SELECT COUNT(*) FROM skipped_events) < ${MAX_SKIPPED_TYPES}
  ON CONFLICT (type) DO UPDATE SET
    count = count + excluded.count, last_at = excluded.last_at, app_version = excluded.app_version`;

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
    async countSkipped(counts, appVersion, receivedAt) {
      const entries = Object.entries(counts);
      if (entries.length) {
        await db.batch(entries.map(([type, n]) => db.prepare(COUNT_SKIPPED).bind(type, n, receivedAt, appVersion)));
      }
    },
    async skipped() {
      const { results } = await db.prepare(`SELECT type, count, first_at AS firstAt, last_at AS lastAt,
        app_version AS appVersion FROM skipped_events ORDER BY count DESC`).all<SkippedType>();
      return results;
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
