import { defaultProfile, migrateProfile, type ProfileStore } from '@f-light/core/profile';
import { describeError } from './errors';
import { reportError } from './telemetry';

const KEY = 'f-light.profile';

export const localProfileStore: ProfileStore = {
  async load() {
    try {
      return migrateProfile(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    } catch (err) {
      // A corrupt profile is replaced by defaults: calibrations and settings are lost.
      reportError({ level: 'error', code: 'profile_load', message: describeError(err) });
      return defaultProfile();
    }
  },
  async save(profile) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...profile, updatedAt: Date.now() }));
    } catch (err) {
      // Storage blocked or full: settings last for this visit only.
      reportError({ level: 'warning', code: 'profile_save', message: describeError(err) });
    }
  },
};
