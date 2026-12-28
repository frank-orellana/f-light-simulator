import type { CloudProfile } from '@f-light/core/profile';

export interface ProfileRecord {
  version: number;
  updatedAt: number;
  profile: CloudProfile;
}

export type SaveProfileResult =
  | { saved: true; record: ProfileRecord }
  | { saved: false; current: ProfileRecord };

export interface ProfileStore {
  get(userId: string): Promise<ProfileRecord | null>;
  /**
   * Saves a player's profile. When expectedUpdatedAt is given, the write succeeds only if
   * the stored updatedAt matches (0 means no profile exists yet); otherwise returns
   * `{ saved: false, current }` so the client can merge/resolve conflicts.
   */
  save(userId: string, profile: CloudProfile, expectedUpdatedAt?: number): Promise<SaveProfileResult>;
  deleteForUser(userId: string): Promise<void>;
}

export function memoryProfileStore(): ProfileStore {
  const profiles = new Map<string, ProfileRecord>();

  return {
    async get(userId) {
      const rec = profiles.get(userId);
      return rec ? structuredClone(rec) : null;
    },
    async save(userId, profile, expectedUpdatedAt) {
      const existing = profiles.get(userId);
      if (expectedUpdatedAt !== undefined) {
        const currentAt = existing?.updatedAt ?? 0;
        if (currentAt !== expectedUpdatedAt) {
          if (existing) return { saved: false, current: structuredClone(existing) };
        }
      }
      const record: ProfileRecord = {
        version: profile.version,
        updatedAt: profile.updatedAt,
        profile: structuredClone(profile),
      };
      profiles.set(userId, record);
      return { saved: true, record: structuredClone(record) };
    },
    async deleteForUser(userId) {
      profiles.delete(userId);
    },
  };
}
