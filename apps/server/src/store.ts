import type { TelemetryBatch } from '@f-light/core/telemetry';

/**
 * Everything the routes need from storage. The D1 implementation is the only code that
 * knows about Cloudflare; a Postgres or SQLite one can replace it when moving to Node.
 */
export interface EventStore {
  insert(batch: TelemetryBatch, receivedAt: number): Promise<void>;
  /** Events stored for this install since the given time (ms), for rate limiting. */
  countSince(installId: string, since: number): Promise<number>;
  deleteOlderThan(before: number): Promise<number>;
}

/** In-memory store for tests and quick experiments. */
export function memoryStore() {
  const rows: { receivedAt: number; installId: string; batch: TelemetryBatch }[] = [];
  const store: EventStore & { rows: typeof rows } = {
    rows,
    async insert(batch, receivedAt) { rows.push({ receivedAt, installId: batch.installId, batch }); },
    async countSince(installId, since) {
      return rows.filter((r) => r.installId === installId && r.receivedAt >= since)
        .reduce((n, r) => n + r.batch.events.length, 0);
    },
    async deleteOlderThan(before) {
      const keep = rows.filter((r) => r.receivedAt >= before);
      const removed = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return removed;
    },
  };
  return store;
}
