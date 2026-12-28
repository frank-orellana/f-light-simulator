import { CHECK_KINDS } from '@f-light/core/controllers/checks';
import { checksFromRows, dbFromRows, type ControllerImage, type ControllerStore } from '../stores/controllers.ts';
import { moveLayouts } from './moveLayouts.ts';
import type { D1Like } from './types.ts';

const PUT = `INSERT INTO controller_records (kind, id, body, updated_at) VALUES (?, ?, ?, ?)
  ON CONFLICT (kind, id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`;

export function d1ControllerStore(db: D1Like): ControllerStore {
  return {
    async all() {
      const { results } = await db.prepare('SELECT kind, body FROM controller_records').all<{ kind: string; body: string }>();
      return dbFromRows(await moveLayouts(db, results));
    },
    async checks() {
      const { results } = await db.prepare(`SELECT kind, body FROM controller_records WHERE kind IN (${CHECK_KINDS.map(() => '?').join(', ')}) ORDER BY id`)
        .bind(...CHECK_KINDS).all<{ kind: string; body: string }>();
      return checksFromRows(results);
    },
    async put(entries) {
      if (!entries.length) return;
      await db.batch(entries.map((e) => db.prepare(PUT).bind(e.kind, e.value.id, JSON.stringify(e.value), e.value.updatedAt)));
    },
    async remove(entries) {
      if (!entries.length) return;
      await db.batch(entries.map((e) => db.prepare('DELETE FROM controller_records WHERE kind = ? AND id = ?').bind(e.kind, e.id)));
    },
    async apply({ put = [], remove = [], removeImage }) {
      const stmts = [
        ...remove.map((e) => db.prepare('DELETE FROM controller_records WHERE kind = ? AND id = ?').bind(e.kind, e.id)),
        ...put.map((e) => db.prepare(PUT).bind(e.kind, e.value.id, JSON.stringify(e.value), e.value.updatedAt)),
        ...(removeImage !== undefined ? [db.prepare('DELETE FROM controller_images WHERE model_id = ?').bind(removeImage)] : []),
      ];
      if (stmts.length) await db.batch(stmts);
    },
    async image(modelId) {
      return db.prepare('SELECT mime, data, updated_at AS updatedAt FROM controller_images WHERE model_id = ?')
        .bind(modelId).first<ControllerImage>();
    },
    async putImage(modelId, { mime, data, updatedAt }) {
      await db.prepare(`INSERT INTO controller_images (model_id, mime, data, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (model_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`)
        .bind(modelId, mime, data, updatedAt).run();
    },
    async removeImage(modelId) {
      await db.prepare('DELETE FROM controller_images WHERE model_id = ?').bind(modelId).run();
    },
  };
}
