import type { CloudProfile } from '@f-light/core/profile';

export interface ProfileRecord {
  version: number;
  updatedAt: number;
  profile: CloudProfile;
}

export type SaveProfileResult =
  | { saved: true; record: ProfileRecord }
  | { saved: false; current: ProfileRecord };

export interface LinkedInstall {
  installId: string;
  linkedAt: number;
}

export const MAX_USER_INSTALLS = 50;

export interface ProfileStore {
  get(userId: string): Promise<ProfileRecord | null>;
  /**
   * Saves a player's profile. When expectedUpdatedAt is given, the write succeeds only if
   * the stored updatedAt matches (0 means no profile exists yet); otherwise returns
   * `{ saved: false, current }` so the client can merge/resolve conflicts.
   */
  save(userId: string, profile: CloudProfile, expectedUpdatedAt?: number): Promise<SaveProfileResult>;
  linkInstall(userId: string, installId: string, linkedAt: number): Promise<void>;
  listInstalls(userId: string): Promise<LinkedInstall[]>;
  deleteForUser(userId: string): Promise<void>;
}

export function memoryProfileStore(): ProfileStore {
  const profiles = new Map<string, ProfileRecord>();
  const installs = new Map<string, Map<string, number>>();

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
    async linkInstall(userId, installId, linkedAt) {
      let set = installs.get(userId);
      if (!set) { set = new Map(); installs.set(userId, set); }
      if (!set.has(installId)) set.set(installId, linkedAt);
      if (set.size > MAX_USER_INSTALLS) {
        const keep = [...set.entries()]
          .sort((a, b) => (b[1] - a[1]) || (b[0] < a[0] ? -1 : b[0] > a[0] ? 1 : 0))
          .slice(0, MAX_USER_INSTALLS);
        installs.set(userId, new Map(keep));
      }
    },
    async listInstalls(userId) {
      const set = installs.get(userId);
      if (!set) return [];
      return [...set.entries()]
        .map(([installId, linkedAt]) => ({ installId, linkedAt }))
        .sort((a, b) => a.linkedAt - b.linkedAt);
    },
    async deleteForUser(userId) {
      profiles.delete(userId);
      installs.delete(userId);
    },
  };
}
