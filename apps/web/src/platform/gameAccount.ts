import type { GameAccountBridge } from '@f-light/core/gameAccount';
import { debugLog } from './debug';

/**
 * Default web bridge before any external game account (Steam, Google Play Games, Game
 * Center) is connected. Returns no signed-in account so locally earned achievements stay
 * stored in Profile.progress and flush automatically once a platform bridge is wired in.
 */
export const localGameAccount: GameAccountBridge = {
  platform: 'local',
  async account() {
    return null;
  },
  async unlockAchievement(achievement) {
    debugLog(`gameAccount(local): queued achievement ${achievement.id}`);
    return false;
  },
  async reportAchievementProgress(achievement, current, target) {
    debugLog(`gameAccount(local): progress ${achievement.id} (${current}/${target})`);
    return false;
  },
};
