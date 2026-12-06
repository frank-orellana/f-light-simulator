import { defaultProfile, migrateProfile, type ProfileStore } from '@f-light/core/profile';

const KEY = 'f-light.profile';

export const localProfileStore: ProfileStore = {
  async load() {
    try {
      return migrateProfile(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    } catch {
      return defaultProfile();
    }
  },
  async save(profile) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...profile, updatedAt: Date.now() }));
    } catch { /* storage blocked: settings last for this visit only */ }
  },
};
