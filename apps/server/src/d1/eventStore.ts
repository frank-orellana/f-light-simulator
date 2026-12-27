import type { TelemetryBatch, TelemetryEvent } from '@f-light/core/telemetry';
import { joinSeen, MAX_SEEN, MAX_SKIPPED_TYPES, type EventStore, type SavedSetup, type SkippedType } from '../stores/events.ts';
import type { D1Like } from './types.ts';
import { PERFORMANCE_WINDOW } from '../stores/events.ts';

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

// An install's events and error reports since a time.
const COUNT_SINCE = `(SELECT COUNT(*) FROM events WHERE install_id = ?1 AND received_at >= ?2)
  + (SELECT COUNT(*) FROM errors WHERE install_id = ?1 AND received_at >= ?2)`;
// The last statement of a capped batch: over the cap, it fails (json() of text that is not JSON),
// and D1 rolls the whole batch back, so the count and the inserts are one step.
const OVER_CAP = 'over the cap';
const CAP_GUARD = `SELECT CASE WHEN ${COUNT_SINCE} > ?3 THEN json('${OVER_CAP}') END`;
const overCap = (e: unknown) => /malformed JSON/i.test(String((e as Error)?.message ?? e));

/** A JSON list the database grouped, without its empty ones. */
const texts = (json: unknown) => (JSON.parse(String(json)) as (string | null)[]).filter((x): x is string => !!x);

export function d1EventStore(db: D1Like): EventStore {
  return {
    async insert(batch: TelemetryBatch, receivedAt: number, cap) {
      // One statement per event in a single batch (D1 caps bound parameters per query).
      // Error reports go to their own table.
      // The build that sent it goes in each row's payload, so no column (and no migration).
      const payload = (e: TelemetryEvent) => JSON.stringify(batch.runtime ? { ...e, runtime: batch.runtime } : e);
      const inserts = batch.events.map((e) => (e.type === 'error'
        ? db.prepare(INSERT_ERROR).bind(
          receivedAt, batch.installId, batch.appVersion, e.level, e.code, e.message, payload(e),
        )
        : db.prepare(INSERT).bind(
          receivedAt, batch.installId, batch.appVersion, e.type,
          'key' in e ? e.key : null, payload(e),
        )));
      if (!cap) {
        await db.batch(inserts);
        return true;
      }
      try {
        await db.batch([...inserts, db.prepare(CAP_GUARD).bind(batch.installId, cap.since, cap.events)]);
        return true;
      } catch (e) {
        if (overCap(e)) return false;
        throw e;
      }
    },
    async countSince(installId, since) {
      // Errors count too, so a crash loop cannot flood the database.
      const row = await db.prepare(`SELECT ${COUNT_SINCE} AS n`).bind(installId, since).first<{ n: number }>();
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
    async recentPerformance() {
      const { results } = await db.prepare(`SELECT app_version AS version, payload FROM events
        WHERE type = 'performance' ORDER BY id DESC LIMIT ?`).bind(PERFORMANCE_WINDOW)
        .all<{ version: string; payload: string }>();
      return results.map(({ version, payload }) => ({ version, event: JSON.parse(payload) }));
    },
    async flightCounts() {
      const { results } = await db.prepare(`SELECT json_extract(payload, '$.aircraft') AS aircraft,
        json_extract(payload, '$.assist') AS assist, COUNT(*) AS total
        FROM events WHERE type = 'session_start' GROUP BY aircraft, assist
        ORDER BY total DESC, aircraft, assist LIMIT 200`)
        .all<{ aircraft: string; assist: string | null; total: number }>();
      return results;
    },
    async errorCounts() {
      const { results } = await db.prepare(`SELECT code, app_version AS version, COUNT(*) AS total
        FROM errors GROUP BY code, app_version ORDER BY total DESC, code, version LIMIT 200`)
        .all<{ code: string; version: string; total: number }>();
      return results;
    },
    async controllers() {
      const seen = await db.prepare(`SELECT controller_key AS key, COUNT(DISTINCT install_id) AS installs,
          MAX(received_at) AS lastAt, json_group_array(DISTINCT json_extract(payload, '$.id')) AS ids,
          MAX(json_extract(payload, '$.detectedType')) AS detectedType
        FROM events WHERE type = 'controller_seen' GROUP BY controller_key
        ORDER BY installs DESC LIMIT ${MAX_SEEN.keys}`).all<{ key: string; installs: number; lastAt: number; ids: string; detectedType: string | null }>();
      const saved = await db.prepare(`SELECT controller_key AS key, json_extract(payload, '$.id') AS id,
          json_extract(payload, '$.browser') AS browser, json_extract(payload, '$.standard') AS standard,
          json_extract(payload, '$.axes') AS axes, json_extract(payload, '$.buttons') AS buttons,
          json_extract(payload, '$.controllerType') AS controllerType, json_extract(payload, '$.layout') AS layout,
          COUNT(DISTINCT install_id) AS installs, MAX(received_at) AS lastAt,
          json_group_array(DISTINCT json_extract(payload, '$.name')) AS names
        FROM events WHERE type = 'controller_saved'
        GROUP BY 1, 2, 3, 4, 5, 6, 7, 8 ORDER BY installs DESC LIMIT ${MAX_SEEN.keys * MAX_SEEN.setups}`)
        .all<Record<string, string | number | null>>();
      return joinSeen(
        seen.results.map((r) => ({ ...r, ids: texts(r.ids) })),
        saved.results.map((r) => {
          const out: Record<string, unknown> = { key: r.key, controllerType: r.controllerType, installs: r.installs, lastAt: r.lastAt, names: texts(r.names) };
          for (const k of ['id', 'browser', 'axes', 'buttons'] as const) if (r[k] !== null) out[k] = r[k];
          if (r.standard !== null) out.standard = r.standard === 1;
          if (r.layout !== null) out.layout = JSON.parse(String(r.layout));
          return out as unknown as SavedSetup & { key: string };
        }),
      );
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
