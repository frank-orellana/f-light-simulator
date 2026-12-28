import { bugOf, LIST_MOST, type BugRow, type BugStore } from '../stores/bugs.ts';
import type { D1Like } from './types.ts';

/** With the address the account has now, where the player may be written to. */
const COLUMNS = 'id, received_at, status, note, report, files, (SELECT email FROM "user" WHERE "user".id = bug_reports.user_id) AS email';

export function d1BugStore(db: D1Like): BugStore {
  const rows = async (sql: string, ...values: unknown[]) =>
    (await db.prepare(`SELECT ${COLUMNS} FROM bug_reports ${sql}`).bind(...values).all<BugRow>()).results.map(bugOf);
  return {
    async insert({ report, receivedAt, files, userId }) {
      // The account by a look at it: one deleted a moment ago must not cost the report.
      const { meta } = await db.prepare(`INSERT OR IGNORE INTO bug_reports (id, received_at, status, install_id, report, files, user_id)
        VALUES (?, ?, 'open', ?, ?, ?, (SELECT id FROM "user" WHERE id = ?))`)
        .bind(report.id, receivedAt, report.installId ?? null, JSON.stringify(report), JSON.stringify(files), userId ?? null).run();
      return meta.changes > 0;
    },
    async get(id) { return (await rows('WHERE id = ?', id))[0]; },
    list: (status, most = LIST_MOST) => (status
      ? rows('WHERE status = ? ORDER BY received_at DESC LIMIT ?', status, most)
      : rows('ORDER BY received_at DESC LIMIT ?', most)),
    async countSince(time) {
      return (await db.prepare('SELECT COUNT(*) AS n FROM bug_reports WHERE received_at >= ?').bind(time).first<{ n: number }>())?.n ?? 0;
    },
    async change(id, { status, note }) {
      const { meta } = await db.prepare('UPDATE bug_reports SET status = ?, note = COALESCE(?, note) WHERE id = ?').bind(status, note ?? null, id).run();
      return meta.changes > 0;
    },
    async remove(ids) {
      if (ids.length) await db.batch(ids.map((id) => db.prepare('DELETE FROM bug_reports WHERE id = ?').bind(id)));
    },
    olderThan: (time, most) => rows('WHERE received_at < ? ORDER BY received_at LIMIT ?', time, most),
  };
}
