import { cloudProfile, migrateProfile, type CloudProfile } from '@f-light/core/profile';
import { MAX_USER_INSTALLS, type LinkedInstall, type ProfileRecord, type ProfileStore } from '../stores/profiles.ts';
import type { D1Like } from './types.ts';

interface ProfileRow {
  version: number;
  updated_at: number;
  body: string;
}

const toRecord = (row: ProfileRow): ProfileRecord => ({
  version: row.version,
  updatedAt: row.updated_at,
  profile: cloudProfile(migrateProfile(JSON.parse(row.body))),
});

export function d1ProfileStore(db: D1Like): ProfileStore {
  async function get(userId: string): Promise<ProfileRecord | null> {
    const row = await db
      .prepare('SELECT version, updated_at, body FROM user_profiles WHERE user_id = ?')
      .bind(userId)
      .first<ProfileRow>();
    return row ? toRecord(row) : null;
  }

  return {
    get,
    async save(userId: string, profile: CloudProfile, expectedUpdatedAt?: number) {
      const body = JSON.stringify(profile);
      const record: ProfileRecord = { version: profile.version, updatedAt: profile.updatedAt, profile };

      if (expectedUpdatedAt === undefined) {
        await db.prepare(`INSERT INTO user_profiles (user_id, version, updated_at, body)
          VALUES (?, ?, ?, ?)
          ON CONFLICT (user_id) DO UPDATE SET
            version = excluded.version, updated_at = excluded.updated_at, body = excluded.body`,
        ).bind(userId, profile.version, profile.updatedAt, body).run();
        return { saved: true, record };
      }

      if (expectedUpdatedAt === 0) {
        const res = await db.prepare(`INSERT INTO user_profiles (user_id, version, updated_at, body)
          VALUES (?, ?, ?, ?)
          ON CONFLICT (user_id) DO NOTHING`,
        ).bind(userId, profile.version, profile.updatedAt, body).run();
        if (res.meta.changes > 0) return { saved: true, record };
        const current = await get(userId);
        if (current) return { saved: false, current };
        throw new Error(`Failed to save profile for user ${userId}`);
      }

      const res = await db.prepare(`UPDATE user_profiles
        SET version = ?, updated_at = ?, body = ?
        WHERE user_id = ? AND updated_at = ?`,
      ).bind(profile.version, profile.updatedAt, body, userId, expectedUpdatedAt).run();
      if (res.meta.changes > 0) return { saved: true, record };

      const current = await get(userId);
      if (current) return { saved: false, current };

      // Row did not exist yet (e.g. cleared externally): insert atomically if still absent.
      const ins = await db.prepare(`INSERT INTO user_profiles (user_id, version, updated_at, body)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id) DO NOTHING`,
      ).bind(userId, profile.version, profile.updatedAt, body).run();
      if (ins.meta.changes > 0) return { saved: true, record };
      const after = await get(userId);
      if (after) return { saved: false, current: after };
      throw new Error(`Failed to save profile for user ${userId}`);
    },

    async linkInstall(userId: string, installId: string, linkedAt: number) {
      await db.batch([
        db.prepare(`INSERT INTO user_installs (user_id, install_id, linked_at)
          VALUES (?, ?, ?)
          ON CONFLICT (user_id, install_id) DO NOTHING`,
        ).bind(userId, installId, linkedAt),
        db.prepare(`DELETE FROM user_installs
          WHERE user_id = ? AND install_id NOT IN (
            SELECT install_id FROM user_installs
            WHERE user_id = ?
            ORDER BY linked_at DESC, install_id DESC
            LIMIT ?
          )`,
        ).bind(userId, userId, MAX_USER_INSTALLS),
      ]);
    },

    async listInstalls(userId: string): Promise<LinkedInstall[]> {
      const { results } = await db.prepare(`SELECT install_id AS installId, linked_at AS linkedAt
        FROM user_installs WHERE user_id = ? ORDER BY linked_at ASC`,
      ).bind(userId).all<LinkedInstall>();
      return results;
    },

    async deleteForUser(userId: string) {
      await db.batch([
        db.prepare('DELETE FROM user_profiles WHERE user_id = ?').bind(userId),
        db.prepare('DELETE FROM user_installs WHERE user_id = ?').bind(userId),
      ]);
    },
  };
}
