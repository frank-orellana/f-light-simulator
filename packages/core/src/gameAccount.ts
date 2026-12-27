// Platform-agnostic game account seam for Steam, Google Play Games, Apple Game Center, etc.
// Core never touches platform SDKs: each runtime provides a GameAccountBridge implementation,
// and syncAchievements reconciles offline unlocks and track progress against it.
import {
  achievementForTrack, findAchievementByPlatformId,
  type AchievementSpec, type GamePlatform,
} from './achievements.ts';
import {
  markAchievementSynced, trackCompletion, unsyncedAchievements,
  type AchievementRecord, type Progress,
} from './progress.ts';
import { TUTORIAL_TRACK_IDS } from './tutorials.ts';

/**
 * The identity a Steam session ticket is made for (Steamworks GetAuthTicketForWebApi), which the
 * server asks Steam to match (AuthenticateUserTicket's identity, as Valve advises): a ticket made
 * for another service cannot sign in here.
 */
export const STEAM_TICKET_IDENTITY = 'f-light';

export interface PlatformAccount {
  platform: GamePlatform;
  /** Platform-scoped player id (opaque string; no email or IP). */
  id: string;
  displayName?: string;
}

/**
 * Implemented per distribution target (web no-op today, Steamworks / Google Play Games /
 * Game Center later). Every call is best-effort and never blocks gameplay.
 */
export interface GameAccountBridge {
  readonly platform: GamePlatform | 'local';
  /** The signed-in platform account, or null when offline / not signed in. */
  account(): Promise<PlatformAccount | null>;
  /** Reports an unlocked achievement to the platform; returns true when acknowledged. */
  unlockAchievement(achievement: AchievementSpec, record: AchievementRecord): Promise<boolean>;
  /** Reports step progress for an incremental achievement (e.g. 2 of 4 lessons in a track). */
  reportAchievementProgress?(achievement: AchievementSpec, current: number, target: number): Promise<boolean>;
  /** Returns achievement ids (internal or platform-specific) already unlocked on the platform. */
  fetchUnlocked?(): Promise<readonly string[]>;
}

export interface AchievementSyncResult {
  progress: Progress;
  /** Canonical achievement ids acknowledged by the platform during this sync. */
  pushed: string[];
  /** Canonical achievement ids newly imported from the platform during this sync. */
  pulled: string[];
}

/**
 * Reconciles local achievements with the active platform account: pulls any unlocks already
 * earned on the platform, pushes unsynced local unlocks, and reports partial track progress.
 */
export async function syncAchievements(
  progress: Progress,
  bridge: GameAccountBridge,
  now = Date.now(),
): Promise<AchievementSyncResult> {
  if (bridge.platform === 'local') return { progress, pushed: [], pulled: [] };
  const platform = bridge.platform;
  const signedIn = await bridge.account().catch(() => null);
  if (!signedIn) return { progress, pushed: [], pulled: [] };

  let next = progress;
  const pulled: string[] = [];
  if (bridge.fetchUnlocked) {
    const remoteIds = await bridge.fetchUnlocked().catch(() => [] as readonly string[]);
    for (const remoteId of remoteIds) {
      const spec = findAchievementByPlatformId(remoteId, platform);
      if (!spec) continue;
      const existing = next.achievements[spec.id];
      if (!existing) {
        next = {
          ...next,
          achievements: {
            ...next.achievements,
            [spec.id]: { unlockedAt: now, synced: { [platform]: now } },
          },
        };
        pulled.push(spec.id);
      } else if (!existing.synced?.[platform]) {
        next = markAchievementSynced(next, spec.id, platform, now);
      }
    }
  }

  const pushed: string[] = [];
  for (const { spec, record } of unsyncedAchievements(next, platform)) {
    const ok = await bridge.unlockAchievement(spec, record).catch(() => false);
    if (ok) {
      next = markAchievementSynced(next, spec.id, platform, now);
      pushed.push(spec.id);
    }
  }

  if (bridge.reportAchievementProgress) {
    for (const trackId of TUTORIAL_TRACK_IDS) {
      const { completed, total } = trackCompletion(next, trackId);
      const spec = achievementForTrack(trackId);
      if (spec && completed > 0 && completed < total) {
        await bridge.reportAchievementProgress(spec, completed, total).catch(() => false);
      }
    }
  }

  return { progress: next, pushed, pulled };
}
