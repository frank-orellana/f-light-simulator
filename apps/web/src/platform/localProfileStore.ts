import { defaultProfile, migrateProfile, type Profile, type ProfileStore } from '@f-light/core/profile';
import { mergeForSave } from '@f-light/core/profileMerge';
import { describeError } from './errors';
import { reportError } from './telemetry';

const KEY = 'f-light.profile';

// This tab's own profile as it first loaded it, then as it last saved it. Another tab (or one
// left open on older code) may save in between; save merges what it wrote rather than writing
// over it. Later loads (the account sync reads the stored profile) leave it alone: what the
// game holds in memory is still the profile this tab last saved.
let base: Profile | null = null;

// A plain copy: the profile the game saves is a Vue reactive object, which structuredClone refuses.
const copy = (profile: Profile): Profile => JSON.parse(JSON.stringify(profile)) as Profile;

const stored = (): Profile | null => {
  const text = localStorage.getItem(KEY);
  return text ? migrateProfile(JSON.parse(text)) : null;
};

export interface LocalProfileStore extends ProfileStore {
  save(profile: Profile, mode?: 'merge' | 'replace'): Promise<void>;
}

export const localProfileStore: LocalProfileStore = {
  async load() {
    try {
      const profile = stored() ?? defaultProfile();
      base ??= copy(profile);
      return profile;
    } catch (err) {
      // A corrupt profile is replaced by defaults: calibrations and settings are lost.
      reportError({ level: 'error', code: 'profile_load', message: describeError(err) });
      return defaultProfile();
    }
  },
  async save(profile, mode) {
    try {
      let current: Profile | null = null;
      try { current = stored(); } catch { /* corrupt: written over, as before */ }
      localStorage.setItem(KEY, JSON.stringify(mergeForSave(profile, current, base, mode)));
      base = copy(profile);
    } catch (err) {
      // Storage blocked or full: settings last for this visit only.
      reportError({ level: 'warning', code: 'profile_save', message: describeError(err) });
    }
  },
};
