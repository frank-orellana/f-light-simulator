import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACHIEVEMENTS, achievementForTrack, achievementForTutorial,
  findAchievement, platformAchievementId,
} from '../src/achievements.ts';
import { syncAchievements, type GameAccountBridge } from '../src/gameAccount.ts';
import { defaultProfile, migrateProfile } from '../src/profile.ts';
import {
  emptyProgress, isTutorialCompleted, mergeProgress, normalizeProgress, raceKey, recordRaceResult,
  recordTutorialCompletion, recordTutorialScore, recordTutorialStep, trackCompletion, unsyncedAchievements,
} from '../src/progress.ts';
import { TUTORIALS, TUTORIAL_TRACKS, tutorialsIn } from '../src/tutorials.ts';

test('every tutorial and track has a unique, stable ASCII achievement id', () => {
  const ids = new Set<string>();
  assert.equal(ACHIEVEMENTS.length, TUTORIALS.length + TUTORIAL_TRACKS.length);
  for (const a of ACHIEVEMENTS) {
    assert.match(a.id, /^[a-z0-9_]+$/);
    assert.ok(!ids.has(a.id), `duplicate achievement id: ${a.id}`);
    ids.add(a.id);
    assert.equal(findAchievement(a.id), a);
    assert.equal(platformAchievementId(a, 'steam'), a.id);
  }
  for (const lesson of TUTORIALS) {
    assert.equal(achievementForTutorial(lesson.id)?.id, lesson.achievement);
  }
  for (const track of TUTORIAL_TRACKS) {
    const ach = achievementForTrack(track.id);
    assert.equal(ach?.id, track.achievement);
    assert.equal(ach?.target, tutorialsIn(track.id).length);
  }
});

test('completing lessons unlocks lesson achievements, tracks progress, and unlocks the track achievement when finished', () => {
  let progress = emptyProgress();
  const lessons = tutorialsIn('rcPlane');

  // Partial step progress stays monotonic and does not mark the lesson completed.
  progress = recordTutorialStep(progress, lessons[0].id, 2);
  progress = recordTutorialStep(progress, lessons[0].id, 1);
  assert.equal(progress.tutorials[lessons[0].id]?.bestStep, 2);
  assert.ok(!isTutorialCompleted(progress, lessons[0].id));

  // Complete all but the last lesson: only lesson achievements unlock.
  for (let i = 0; i < lessons.length - 1; i++) {
    const res = recordTutorialCompletion(progress, lessons[i].id, { aircraft: 'cadet', now: 1000 + i });
    progress = res.progress;
    assert.deepEqual(res.unlocked.map((a) => a.id), [lessons[i].achievement]);
    assert.equal(res.trackProgress?.current, i + 1);
    assert.equal(res.trackProgress?.target, lessons.length);
  }
  assert.equal(trackCompletion(progress, 'rcPlane').completed, lessons.length - 1);
  assert.equal(progress.achievements.track_rc_plane, undefined);

  // Re-completing an already finished lesson does not re-unlock or overwrite its first timestamp.
  const repeat = recordTutorialCompletion(progress, lessons[0].id, { aircraft: 'kestrel', now: 9999 });
  assert.deepEqual(repeat.unlocked, []);
  assert.equal(repeat.progress.tutorials[lessons[0].id]?.completedAt, 1000);

  // Finishing the final lesson unlocks both the lesson achievement and the track achievement.
  const finalLesson = lessons[lessons.length - 1];
  const last = recordTutorialCompletion(progress, finalLesson.id, { aircraft: 'cadet', now: 2000 });
  progress = last.progress;
  assert.deepEqual(last.unlocked.map((a) => a.id), [finalLesson.achievement, 'track_rc_plane']);
  assert.equal(trackCompletion(progress, 'rcPlane').completed, lessons.length);
  assert.equal(progress.achievements.track_rc_plane?.unlockedAt, 2000);
});

test('profiles saved before progression get empty progress, and invalid entries are dropped', () => {
  const migrated = migrateProfile({ version: 2, flight: { aircraft: 'cadet', mode: 'freeflight' } });
  assert.deepEqual(migrated.progress, emptyProgress());
  assert.deepEqual(defaultProfile().progress, emptyProgress());

  const cleaned = normalizeProgress({
    tutorials: {
      'rc-plane-takeoff': { completedAt: 1234, bestStep: 3, aircraft: 'cadet' },
      corrupt: { completedAt: -5, bestStep: 1.5 },
    },
    achievements: {
      tutorial_rc_plane_takeoff: { unlockedAt: 1234, synced: { steam: 1500, bogus: 999 } },
      bad: { unlockedAt: 'nope' },
    },
  });
  assert.deepEqual(cleaned.tutorials, {
    'rc-plane-takeoff': { completedAt: 1234, bestStep: 3, aircraft: 'cadet' },
  });
  assert.deepEqual(cleaned.achievements, {
    tutorial_rc_plane_takeoff: { unlockedAt: 1234, synced: { steam: 1500 } },
  });
});

test('merging progress keeps the earliest completions/unlocks, highest steps, and all platform syncs', () => {
  const local = normalizeProgress({
    tutorials: {
      'rc-plane-controls': { completedAt: 2000, bestStep: 4, aircraft: 'cadet' },
      'rc-plane-takeoff': { bestStep: 2 },
    },
    achievements: {
      tutorial_rc_plane_controls: { unlockedAt: 2000, synced: { steam: 2100 } },
    },
  });
  const remote = normalizeProgress({
    tutorials: {
      'rc-plane-controls': { completedAt: 1000, bestStep: 3, aircraft: 'kestrel' },
      'rc-plane-takeoff': { bestStep: 4 },
      'fpv-drone-hover': { completedAt: 1500, aircraft: 'whoop' },
    },
    achievements: {
      tutorial_rc_plane_controls: { unlockedAt: 1000, synced: { googlePlay: 1200 } },
      tutorial_fpv_drone_hover: { unlockedAt: 1500, synced: { googlePlay: 1600 } },
    },
  });
  const merged = mergeProgress(local, remote);
  assert.equal(merged.tutorials['rc-plane-controls']?.completedAt, 1000);
  assert.equal(merged.tutorials['rc-plane-controls']?.bestStep, 4);
  assert.equal(merged.tutorials['rc-plane-takeoff']?.bestStep, 4);
  assert.equal(merged.tutorials['fpv-drone-hover']?.completedAt, 1500);
  assert.deepEqual(merged.achievements.tutorial_rc_plane_controls, {
    unlockedAt: 1000,
    synced: { steam: 2100, googlePlay: 1200 },
  });
  assert.equal(merged.achievements.tutorial_fpv_drone_hover?.unlockedAt, 1500);
});

test('tutorial completions persist highest bestScore and fastest bestTime across replays and merges', () => {
  let progress = emptyProgress();
  // Failed attempt records bestScore without completing the lesson.
  progress = recordTutorialScore(progress, 'rc-plane-controls', 62);
  assert.equal(progress.tutorials['rc-plane-controls']?.bestScore, 62);
  assert.equal(isTutorialCompleted(progress, 'rc-plane-controls'), false);
  assert.equal(normalizeProgress(progress).tutorials['rc-plane-controls']?.bestScore, 62);

  progress = recordTutorialCompletion(progress, 'rc-plane-controls', {
    aircraft: 'cadet', score: 82, elapsed: 45.2, now: 1000,
  }).progress;
  assert.equal(progress.tutorials['rc-plane-controls']?.bestScore, 82);
  assert.equal(progress.tutorials['rc-plane-controls']?.bestTime, 45.2);

  // Better score + slower time keeps highest score and fastest time.
  progress = recordTutorialCompletion(progress, 'rc-plane-controls', {
    aircraft: 'cadet', score: 96, elapsed: 51.0, now: 2000,
  }).progress;
  assert.equal(progress.tutorials['rc-plane-controls']?.bestScore, 96);
  assert.equal(progress.tutorials['rc-plane-controls']?.bestTime, 45.2);

  // Merge with a faster run from another device keeps both bests.
  const remote = normalizeProgress({
    tutorials: { 'rc-plane-controls': { completedAt: 1500, bestScore: 88, bestTime: 38.4 } },
  });
  const merged = mergeProgress(progress, remote);
  assert.equal(merged.tutorials['rc-plane-controls']?.bestScore, 96);
  assert.equal(merged.tutorials['rc-plane-controls']?.bestTime, 38.4);
});

test('syncAchievements pushes unsynced unlocks, pulls remote unlocks, reports track progress, and retries failures', async () => {
  let progress = recordTutorialCompletion(emptyProgress(), 'rc-plane-controls', { now: 1000 }).progress;
  progress = recordTutorialCompletion(progress, 'rc-plane-takeoff', { now: 1100 }).progress;

  // Offline / local bridge: no-op, leaves achievements unsynced.
  const offlineBridge: GameAccountBridge = {
    platform: 'local',
    account: async () => null,
    unlockAchievement: async () => false,
  };
  const offlineRes = await syncAchievements(progress, offlineBridge, 2000);
  assert.deepEqual(offlineRes.pushed, []);
  assert.deepEqual(offlineRes.pulled, []);
  assert.equal(unsyncedAchievements(offlineRes.progress, 'steam').length, 2);

  // Steam bridge where the second unlock fails once, then succeeds on retry.
  let failSecond = true;
  const reportedProgress: Array<{ id: string; current: number; target: number }> = [];
  const steamBridge: GameAccountBridge = {
    platform: 'steam',
    account: async () => ({ platform: 'steam', id: '76561198000000000', displayName: 'Pilot' }),
    fetchUnlocked: async () => ['tutorial_fpv_drone_hover'],
    unlockAchievement: async (spec) => {
      if (spec.id === 'tutorial_rc_plane_takeoff' && failSecond) {
        failSecond = false;
        return false;
      }
      return true;
    },
    reportAchievementProgress: async (spec, current, target) => {
      reportedProgress.push({ id: spec.id, current, target });
      return true;
    },
  };

  const first = await syncAchievements(progress, steamBridge, 3000);
  assert.deepEqual(first.pulled, ['tutorial_fpv_drone_hover']);
  assert.deepEqual(first.pushed, ['tutorial_rc_plane_controls']);
  assert.equal(first.progress.achievements.tutorial_fpv_drone_hover?.synced?.steam, 3000);
  assert.equal(first.progress.achievements.tutorial_rc_plane_controls?.synced?.steam, 3000);
  assert.equal(first.progress.achievements.tutorial_rc_plane_takeoff?.synced?.steam, undefined);
  assert.deepEqual(reportedProgress, [{ id: 'track_rc_plane', current: 2, target: 4 }]);

  // Second sync retries only the one that failed.
  const second = await syncAchievements(first.progress, steamBridge, 4000);
  assert.deepEqual(second.pulled, []);
  assert.deepEqual(second.pushed, ['tutorial_rc_plane_takeoff']);
  assert.equal(unsyncedAchievements(second.progress, 'steam').length, 0);
});

test('race bests: per track, aircraft and assist; only better times replace them; cleaned and merged', () => {
  const key = raceKey('town-strip-loop', 'racer', 'acro');
  let r = recordRaceResult(emptyProgress(), key, { lap: 21.5, now: 1000 });
  assert.equal(r.newLap, true);
  assert.equal(r.newTime, false);
  assert.deepEqual(r.progress.races?.[key], { bestLap: 21.5, at: 1000 });
  r = recordRaceResult(r.progress, key, { lap: 23, time: 70, now: 2000 });
  assert.deepEqual([r.newLap, r.newTime], [false, true]);
  assert.deepEqual(r.progress.races?.[key], { bestLap: 21.5, bestTime: 70, at: 2000 });
  const same = recordRaceResult(r.progress, key, { lap: 30, time: 90 });
  assert.equal(same.progress, r.progress, 'nothing better: unchanged');
  assert.equal(recordRaceResult(r.progress, raceKey('town-strip-loop', 'racer', 'angle'), { lap: 25 }).newLap, true);

  const cleaned = normalizeProgress({ ...r.progress, races: { [key]: r.progress.races![key], bad: { bestLap: -1 }, worse: 3 } });
  assert.deepEqual(cleaned.races, r.progress.races);
  assert.equal(normalizeProgress({ tutorials: {}, achievements: {} }).races, undefined);

  const remote = normalizeProgress({ races: { [key]: { bestLap: 20.9, bestTime: 75, at: 1500 } } });
  assert.deepEqual(mergeProgress(r.progress, remote).races?.[key], { bestLap: 20.9, bestTime: 70, at: 2000 });
  // Lesson completions keep the race bests.
  const done = recordTutorialCompletion(r.progress, 'rc-plane-controls', { now: 3000 }).progress;
  assert.deepEqual(done.races, r.progress.races);
});
