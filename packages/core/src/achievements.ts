// Achievement catalogue shared across all platforms (web, Steam, Google Play Games, Game
// Center). Internal ids are stable ASCII snake_case strings; store-specific overrides (such
// as Google Play's generated ids) live in platformIds once developer accounts are configured.
import {
  GAME_PLATFORMS, TUTORIALS, TUTORIAL_TRACKS, tutorialsIn,
  type GamePlatform, type PlatformIds, type TutorialTrackId,
} from './tutorials.ts';

export { GAME_PLATFORMS, type GamePlatform, type PlatformIds };

export type AchievementKind = 'tutorial' | 'track';

export interface AchievementSpec {
  id: string;
  kind: AchievementKind;
  tutorialId?: string;
  trackId?: TutorialTrackId;
  /** Total steps for incremental achievements (e.g. lessons in a training track). */
  target?: number;
  platformIds?: PlatformIds;
}

const tutorialAchievements: AchievementSpec[] = TUTORIALS.map((t) => ({
  id: t.achievement,
  kind: 'tutorial',
  tutorialId: t.id,
  ...(t.platformIds ? { platformIds: t.platformIds } : {}),
}));

const trackAchievements: AchievementSpec[] = TUTORIAL_TRACKS.map((track) => ({
  id: track.achievement,
  kind: 'track',
  trackId: track.id,
  target: tutorialsIn(track.id).length,
  ...(track.platformIds ? { platformIds: track.platformIds } : {}),
}));

export const ACHIEVEMENTS: readonly AchievementSpec[] = [
  ...tutorialAchievements,
  ...trackAchievements,
];

export const findAchievement = (id: string | undefined): AchievementSpec | undefined =>
  id ? ACHIEVEMENTS.find((a) => a.id === id) : undefined;

export const achievementForTutorial = (tutorialId: string): AchievementSpec | undefined =>
  ACHIEVEMENTS.find((a) => a.kind === 'tutorial' && a.tutorialId === tutorialId);

export const achievementForTrack = (trackId: TutorialTrackId): AchievementSpec | undefined =>
  ACHIEVEMENTS.find((a) => a.kind === 'track' && a.trackId === trackId);

/** The identifier to send to a given platform (falls back to our stable internal id). */
export const platformAchievementId = (spec: AchievementSpec, platform: GamePlatform): string =>
  spec.platformIds?.[platform] ?? spec.id;

/** Finds an achievement by either our internal id or a platform's mapped id. */
export const findAchievementByPlatformId = (
  id: string,
  platform: GamePlatform,
): AchievementSpec | undefined =>
  ACHIEVEMENTS.find((a) => a.id === id || a.platformIds?.[platform] === id);
