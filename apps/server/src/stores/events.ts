import type { TelemetryBatch } from '@f-light/core/telemetry';

/** Events of one type the server did not know, counted (skipped_events). */
export interface SkippedType {
  type: string;
  count: number;
  firstAt: number;
  lastAt: number;
  appVersion: string;
}

/** At most this many skipped types are kept, so clients cannot fill the table. */
export const MAX_SKIPPED_TYPES = 100;

/** Telemetry events and error reports. */
export interface EventStore {
  /** Stores a validated batch; error reports and other events may go to separate tables. */
  insert(batch: TelemetryBatch, receivedAt: number): Promise<void>;
  /** Events stored for this install since the given time (ms), for rate limiting. */
  countSince(installId: string, since: number): Promise<number>;
  /** Deletes everything received before the given time (ms); returns how many rows went. */
  deleteOlderThan(before: number): Promise<number>;
  /** Adds to the counts of events skipped as of unknown types (validateBatch's skipped). */
  countSkipped(skipped: Record<string, number>, appVersion: string, receivedAt: number): Promise<void>;
  /** The skipped types, most often first. */
  skipped(): Promise<SkippedType[]>;
}

/** In-memory store for tests and quick experiments. */
export function memoryEventStore() {
  const rows: { receivedAt: number; installId: string; batch: TelemetryBatch }[] = [];
  const skipped = new Map<string, SkippedType>();
  const store: EventStore & { rows: typeof rows } = {
    rows,
    async countSkipped(counts, appVersion, at) {
      for (const [type, n] of Object.entries(counts)) {
        const row = skipped.get(type);
        if (row) Object.assign(row, { count: row.count + n, lastAt: at, appVersion });
        else if (skipped.size < MAX_SKIPPED_TYPES) skipped.set(type, { type, count: n, firstAt: at, lastAt: at, appVersion });
      }
    },
    async skipped() { return [...skipped.values()].sort((a, b) => b.count - a.count); },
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
