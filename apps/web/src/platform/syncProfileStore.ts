// Offline-first ProfileStore that keeps the local profile in localStorage and syncs it with
// /v1/profile when signed in: on startup, on sign-in, after a short debounce following edits,
// and whenever the browser comes back online. Conflicts resolve through core mergeProfile.
import { migrateProfile, type Profile, type ProfileStore } from '@f-light/core/profile';
import { mergeProfile } from '@f-light/core/profileMerge';
import { describeError } from './errors';
import { localProfileStore } from './localProfileStore';
import { reportError } from './telemetry';

const API: string | undefined = import.meta.env.VITE_API_URL;
const BASE_KEY = 'f-light.profile.syncBase';
const META_KEY = 'f-light.profile.syncMeta';
const SAVE_DEBOUNCE_MS = 1500;

interface SyncMeta {
  userId: string;
  serverUpdatedAt: number;
  dirty: boolean;
}

interface RemoteProfileResponse {
  profile: Profile | null;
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

export function createSyncingProfileStore(local: ProfileStore = localProfileStore): SyncingProfileStore {
  let activeUserId: string | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<Profile | null> | null = null;
  const listeners = new Set<(profile: Profile) => void>();

  const emit = (profile: Profile) => {
    for (const fn of listeners) fn(profile);
  };

  function readMeta(): SyncMeta | null {
    const m = readJson<Partial<SyncMeta>>(META_KEY);
    if (!m || typeof m.userId !== 'string' || typeof m.serverUpdatedAt !== 'number') return null;
    return { userId: m.userId, serverUpdatedAt: m.serverUpdatedAt, dirty: m.dirty === true };
  }

  function readBase(userId: string): Profile | undefined {
    const meta = readMeta();
    if (!meta || meta.userId !== userId) return undefined;
    const raw = readJson<unknown>(BASE_KEY);
    return raw ? migrateProfile(raw) : undefined;
  }

  function saveSyncState(userId: string, profile: Profile, serverUpdatedAt: number, dirty: boolean) {
    writeJson(BASE_KEY, profile);
    writeJson(META_KEY, { userId, serverUpdatedAt, dirty } satisfies SyncMeta);
  }

  async function pushToServer(
    userId: string,
    profile: Profile,
    expectedUpdatedAt: number,
    base: Profile | undefined,
    attempt = 0,
  ): Promise<{ profile: Profile; updatedAt: number } | null> {
    if (!API) return null;
    const res = await fetch(`${API}/v1/profile`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ profile, expectedUpdatedAt }),
    });
    if (res.status === 401 || res.status === 503) return null;
    if (res.status === 409 && attempt < 2) {
      const body = await res.json() as { current?: { profile?: unknown; updatedAt?: number } };
      if (body.current?.profile && typeof body.current.updatedAt === 'number') {
        const remote = migrateProfile(body.current.profile);
        const merged = mergeProfile(profile, remote, { base });
        await local.save(merged);
        return pushToServer(userId, merged, body.current.updatedAt, remote, attempt + 1);
      }
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const saved = await res.json() as { profile: unknown; updatedAt: number };
    const normalized = migrateProfile(saved.profile);
    const stamped = { ...normalized, updatedAt: saved.updatedAt };
    await local.save(stamped);
    saveSyncState(userId, stamped, saved.updatedAt, false);
    return { profile: stamped, updatedAt: saved.updatedAt };
  }

  async function runSync(currentProfile?: Profile): Promise<Profile | null> {
    const userId = activeUserId;
    if (!userId || !API) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

    try {
      const localProfile = currentProfile ?? await local.load();
      const meta = readMeta();
      const sameUser = meta?.userId === userId;
      const base = sameUser ? readBase(userId) : undefined;
      const dirty = !sameUser || (meta?.dirty ?? true);

      const getRes = await fetch(`${API}/v1/profile`, { credentials: 'include' });
      if (getRes.status === 401 || getRes.status === 503) return null;
      if (!getRes.ok) throw new Error(`GET /v1/profile HTTP ${getRes.status}`);

      const remoteData = await getRes.json() as RemoteProfileResponse;
      if (!remoteData.profile) {
        // Server has no profile yet: push the local profile as the initial cloud copy.
        const pushed = await pushToServer(userId, localProfile, 0, undefined);
        if (pushed) emit(pushed.profile);
        return pushed?.profile ?? null;
      }

      const remoteUpdatedAt = remoteData.updatedAt ?? remoteData.profile.updatedAt ?? 0;
      const remoteProfile = { ...migrateProfile(remoteData.profile), updatedAt: remoteUpdatedAt };

      if (!dirty && sameUser && meta?.serverUpdatedAt === remoteUpdatedAt) {
        return null;
      }

      const merged = mergeProfile(localProfile, remoteProfile, { base });
      const remoteUnchanged = JSON.stringify(merged) === JSON.stringify(remoteProfile);

      if (remoteUnchanged) {
        await local.save(remoteProfile);
        saveSyncState(userId, remoteProfile, remoteUpdatedAt, false);
        emit(remoteProfile);
        return remoteProfile;
      }

      const pushed = await pushToServer(userId, merged, remoteUpdatedAt, base);
      if (pushed) emit(pushed.profile);
      return pushed?.profile ?? null;
    } catch (err) {
      reportError({ level: 'warning', code: 'profile_sync', message: describeError(err) });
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
    pendingTimer = setTimeout(() => { void syncNow(); }, SAVE_DEBOUNCE_MS);
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      if (activeUserId) void syncNow();
    });
  }

  return {
    async load() {
      return local.load();
    },
    async save(profile) {
      await local.save(profile);
      const meta = readMeta();
      if (activeUserId) {
        writeJson(META_KEY, {
          userId: activeUserId,
          serverUpdatedAt: meta?.userId === activeUserId ? meta.serverUpdatedAt : 0,
          dirty: true,
        } satisfies SyncMeta);
        scheduleSync();
      } else if (meta) {
        writeJson(META_KEY, { ...meta, dirty: true } satisfies SyncMeta);
      }
    },
    async setAccount(userId, currentProfile) {
      clearTimeout(pendingTimer);
      activeUserId = userId;
      if (!userId) {
        removeKey(BASE_KEY);
        removeKey(META_KEY);
        return null;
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
