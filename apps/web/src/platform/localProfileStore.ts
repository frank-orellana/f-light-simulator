import { damagedIn, defaultProfile, isNewer, lostInSaving, migrateProfile, type Profile, type ProfileStore } from '@f-light/core/profile';
import { mergeForSave } from '@f-light/core/profileMerge';
import { tellSavedTrouble } from './savedTrouble';
import { reportError } from './telemetry';

const KEY = 'f-light.profile';
/** The last profile that could not be read whole, or was a newer game's, kept as it was: calibrations in it can still be saved by hand. */
const BROKEN_KEY = 'f-light.profile.broken';

// This tab's own profile as it first loaded it, then as it last saved it. Another tab (or one
// left open on older code) may save in between; save merges what it wrote rather than writing
// over it. Later loads (the account sync reads the stored profile) leave it alone: what the
// game holds in memory is still the profile this tab last saved.
let base: Profile | null = null;

// A plain copy: the profile the game saves is a Vue reactive object, which structuredClone refuses.
const copy = (profile: Profile): Profile => JSON.parse(JSON.stringify(profile)) as Profile;

/** What is stored, and what of it could not be read: all of it ('') when it is no profile. Throws when the browser does not let it be read. */
function stored(): { profile: Profile | null; text: string | null; damaged: string[]; newer?: boolean } {
  const text = localStorage.getItem(KEY);
  if (text === null) return { profile: null, text, damaged: [] };
  let saved: unknown;
  try { saved = JSON.parse(text); } catch { /* cut short, or no JSON at all */ }
  const damaged = damagedIn(saved);
  return { profile: damaged[0] === '' ? null : migrateProfile(saved), text, damaged, newer: isNewer(saved) };
}
/** Before the next save writes over it. */
function setAside(text: string) {
  try { localStorage.setItem(BROKEN_KEY, text); } catch { /* full, or not allowed */ }
}

export interface LocalProfileStore extends ProfileStore {
  save(profile: Profile, mode?: 'merge' | 'replace'): Promise<void>;
}

export const localProfileStore: LocalProfileStore = {
  async load() {
    try {
      const { profile: found, text, damaged, newer } = stored(), profile = found ?? defaultProfile();
      if (text !== null && (damaged.length || newer)) setAside(text);
      if (damaged.length) {
        tellSavedTrouble('damaged', 'profile_load', `${damaged.length} broken, in ${[...new Set(damaged.map((path) => path.split('.')[0]))].join(', ') || 'all of it'}`);
        try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch { /* full: said by the first save */ } // whole again, so that this is said once
      }
      base ??= copy(profile);
      return profile;
    } catch (err) {
      tellSavedTrouble('refused', 'profile_load', err);
      return defaultProfile();
    }
  },
  async save(profile, mode) {
    try {
      let current: Profile | null = null;
      try { current = stored().profile; } catch { /* not to be read: nothing to merge with */ }
      localStorage.setItem(KEY, JSON.stringify(mergeForSave(profile, current, base, mode)));
      base = copy(profile);
      // A setting migrateProfile does not know is gone after a reload, and nothing says so.
      const lost = lostInSaving(base);
      if (lost.length) reportError({ level: 'error', code: 'setting_not_kept', message: lost.slice(0, 10).join(', '), source: lost[0] });
    } catch (err) {
      // Storage blocked or full: settings last for this visit only.
      tellSavedTrouble('refused', 'profile_save', err);
    }
  },
};
