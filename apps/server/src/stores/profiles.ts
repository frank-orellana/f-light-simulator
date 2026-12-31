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
