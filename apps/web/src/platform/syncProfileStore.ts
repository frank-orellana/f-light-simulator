// Offline-first ProfileStore that keeps the local profile in localStorage and syncs it with
// /v1/profile when signed in: on startup, on sign-in, after a short debounce following edits,
// and whenever the browser comes back online. Conflicts resolve through core mergeProfile.
import { apiSession } from './apiSession';
import { reportAsyncError } from './errors';
import { cloudProfile, guestProfile, migrateProfile, profileForDevice, type CloudProfile, type Profile, type ProfileStore } from '@f-light/core/profile';
import { mergeProfile } from '@f-light/core/profileMerge';
import { formFactor } from './device';
import { describeError } from './errors';
import { localProfileStore, type LocalProfileStore } from './localProfileStore';
import { reportError, resetTelemetryInstall } from './telemetry';
import { clearGhosts } from './ghostStore';

const API: string | undefined = import.meta.env.VITE_API_URL;
const BASE_KEY = 'f-light.profile.syncBase';
const META_KEY = 'f-light.profile.syncMeta';
const SAVE_DEBOUNCE_MS = 1500;

interface RemoteProfileResponse {
  profile: CloudProfile | null;
  version?: number;
  updatedAt?: number;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked
  }
}

function removeKey(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // storage blocked
  }
}

export interface SyncingProfileStore extends ProfileStore {
  /** Sets the active signed-in user id (or null on sign-out) and triggers sync when signed in. */
  setAccount(userId: string | null, currentProfile?: Profile): Promise<Profile | null>;
  /** Pulls, merges (3-way when previously synced, 2-way on first sign-in), and pushes if needed. */
  syncNow(currentProfile?: Profile): Promise<Profile | null>;
  /** Subscribes to merged profiles arriving from the server. */
  onSynced(listener: (profile: Profile) => void): () => void;
}

export function createSyncingProfileStore(local: LocalProfileStore = localProfileStore): SyncingProfileStore {
  let activeUserId: string | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<Profile | null> | null = null;
  const listeners = new Set<(profile: Profile) => void>();

  const emit = (profile: Profile) => {
    for (const fn of listeners) fn(profile);
  };

  function owner() {
    return readJson<{ userId: string }>(META_KEY)?.userId;
  }

  function readBase(userId: string): Profile | undefined {
    const raw = owner() === userId && readJson<unknown>(BASE_KEY);
    return raw ? migrateProfile(raw) : undefined;
  }
  let request: AbortController | undefined;

  function cancelSync() {
    clearTimeout(pendingTimer);
    request?.abort();
    inFlight = null;
  }

  async function runSync(currentProfile?: Profile): Promise<Profile | null> {
    const userId = activeUserId;
    if (!userId || !API || navigator.onLine === false) return null;
    const form = formFactor();
    const url = API + '/v1/profile?owner=' + encodeURIComponent(userId);
    request = new AbortController();
    const { signal } = request;
    const init = { signal };
    try {
      let candidate = currentProfile ?? await local.load();
      let base = readBase(userId);
      const res = await apiSession(url, init);
      if (res.status === 401 || res.status === 403 || res.status === 503) return null;
      if (!res.ok) throw new Error('GET profile HTTP ' + res.status);
      let data = await res.json() as RemoteProfileResponse;

      // Only publish a confirmed snapshot. A local edit or account change aborts this round.
      for (let attempt = 0; attempt < 3; attempt++) {
        if (signal.aborted) return null;
        const stamp = data.updatedAt ?? data.profile?.updatedAt ?? 0;
        const remote = data.profile && { ...profileForDevice(data.profile, form, candidate), updatedAt: stamp };
        if (remote) candidate = mergeProfile(candidate, remote, { base });
        const shared = cloudProfile(candidate, form);
        const unchanged = remote && data.profile?.layoutsByForm?.[form]
          && JSON.stringify({ ...shared, updatedAt: stamp }) === JSON.stringify(cloudProfile(remote, form));
        if (!unchanged) {
          const put = await apiSession(url, {
            ...init, method: 'PUT', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ profile: shared, expectedUpdatedAt: stamp }),
          });
          if (put.status === 409) {
            data = (await put.json() as { current: RemoteProfileResponse }).current;
            base = remote ?? undefined;
            continue;
          }
          if (!put.ok) throw new Error('PUT profile HTTP ' + put.status);
          data = await put.json() as RemoteProfileResponse;
        }
        if (signal.aborted || !data.profile) return null;
        const saved = profileForDevice(data.profile, form, candidate);
        saved.updatedAt = data.updatedAt ?? saved.updatedAt;
        await local.save(saved);
        if (signal.aborted) return null;
        writeJson(BASE_KEY, saved);
        emit(saved);
        return saved;
      }
      throw new Error('Profile conflict retry limit reached');
    } catch (err) {
      if (!signal.aborted) reportError({ level: 'warning', code: 'profile_sync', message: describeError(err) });
      return null;
    }
  }
  function syncNow(currentProfile?: Profile): Promise<Profile | null> {
    if (inFlight) return inFlight;
    const p = runSync(currentProfile).finally(() => {
      if (inFlight === p) inFlight = null;
    });
    inFlight = p;
    return p;
  }

  function scheduleSync() {
    if (!activeUserId || !API) return;
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => { syncNow().catch(reportAsyncError); }, SAVE_DEBOUNCE_MS);
  }

  return {
    async load() {
      return local.load();
    },
    async save(profile) {
      cancelSync();
      profile.updatedAt = Date.now();
      await local.save(profile);
      if (activeUserId) scheduleSync();
    },
    async setAccount(userId, currentProfile) {
      cancelSync();
      const previous = activeUserId ?? owner();
      activeUserId = userId;
      if (previous && previous !== userId) {
        const guest = guestProfile(currentProfile ?? await local.load());
        removeKey(BASE_KEY);
        removeKey(META_KEY);
        clearGhosts();
        resetTelemetryInstall();
        await local.save(guest, 'replace');
        if (activeUserId !== userId) return null;
        emit(guest);
        currentProfile = guest;
      }
      if (!userId) return null;
      if (previous !== userId) {
        removeKey(BASE_KEY);
        writeJson(META_KEY, { userId });
      }
      return syncNow(currentProfile);
    },
    syncNow,
    onSynced(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const syncingProfileStore = createSyncingProfileStore(localProfileStore);
