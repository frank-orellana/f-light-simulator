import type { AchievementSpec } from '@f-light/core/achievements';
import { t } from '../i18n';

/** An achievement in the player's words: its lesson's name, or the track completed. */
export function achievementLabel(a: AchievementSpec): string {
  if (a.kind === 'track' && a.trackId) return t.training.trackUnlocked(t.tutorialTracks[a.trackId]);
  return t.tutorials[a.tutorialId as keyof typeof t.tutorials]?.name ?? a.id;
}
