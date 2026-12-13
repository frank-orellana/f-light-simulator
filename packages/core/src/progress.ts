// Local training progression and achievement records stored in Profile. Designed to work
// offline first and merge cleanly across devices or linked platform accounts (set-union:
// completions and unlocks are monotonic).
import {
  ACHIEVEMENTS, GAME_PLATFORMS, achievementForTrack, achievementForTutorial,
  type AchievementSpec, type GamePlatform,
} from './achievements.ts';
import { findTutorial, tutorialsIn, type TutorialTrackId } from './tutorials.ts';

export interface TutorialProgress {
  /** Epoch ms when the lesson was first completed; absent while only partly finished. */
  completedAt?: number;
  /** Highest 1-based step index reached, for resuming or tracking partial progress. */
  bestStep?: number;
  /** Aircraft id used when completing the lesson. */
  aircraft?: string;
  /** Highest percentage score achieved (0..100). */
  bestScore?: number;
  /** Fastest passing completion time in seconds (for personal bests & future leaderboards). */
  bestTime?: number;
}

export interface AchievementRecord {
  /** Epoch ms when the achievement was first unlocked locally (or imported from a platform). */
  unlockedAt: number;
  /** Epoch ms when each external platform acknowledged the unlock; missing means retry on sync. */
  synced?: Partial<Record<GamePlatform, number>>;
}

/** A pilot's bests on one track, with one aircraft, at one assist level (raceKey). */
export interface RaceRecord {
  /** Fastest counted lap, seconds, penalties included. */
  bestLap?: number;
  /** Fastest finished race (all its laps), seconds. */
  bestTime?: number;
  /** Epoch ms of the latest best. */
  at?: number;
}

export interface Progress {
  tutorials: Record<string, TutorialProgress>;
  achievements: Record<string, AchievementRecord>;
  /** Race bests by raceKey; absent until a first counted lap. */
  races?: Record<string, RaceRecord>;
}

export const emptyProgress = (): Progress => ({ tutorials: {}, achievements: {} });

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isStep = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isScore = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

/** Validates and cleans stored progress from a profile; corrupt entries are dropped safely. */
export function normalizeProgress(saved: unknown): Progress {
  if (!saved || typeof saved !== 'object') return emptyProgress();
  const raw = saved as { tutorials?: unknown; achievements?: unknown; races?: unknown };
  const tutorials: Record<string, TutorialProgress> = {};
  if (raw.tutorials && typeof raw.tutorials === 'object') {
    for (const [id, entry] of Object.entries(raw.tutorials as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue;
      const t = entry as Partial<TutorialProgress>;
      const clean: TutorialProgress = {};
      if (isTime(t.completedAt)) clean.completedAt = t.completedAt;
      if (isStep(t.bestStep)) clean.bestStep = t.bestStep;
      if (typeof t.aircraft === 'string' && t.aircraft) clean.aircraft = t.aircraft;
      if (isScore(t.bestScore)) clean.bestScore = Math.round(t.bestScore);
      if (isTime(t.bestTime)) clean.bestTime = t.bestTime;
      if (clean.completedAt !== undefined || clean.bestStep !== undefined || clean.bestScore !== undefined) {
        tutorials[id] = clean;
      }
    }
  }
  const achievements: Record<string, AchievementRecord> = {};
  if (raw.achievements && typeof raw.achievements === 'object') {
    for (const [id, entry] of Object.entries(raw.achievements as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue;
      const a = entry as { unlockedAt?: unknown; synced?: unknown };
      if (!isTime(a.unlockedAt)) continue;
      const clean: AchievementRecord = { unlockedAt: a.unlockedAt };
      if (a.synced && typeof a.synced === 'object') {
        const synced: Partial<Record<GamePlatform, number>> = {};
        for (const p of GAME_PLATFORMS) {
          const ts = (a.synced as Record<string, unknown>)[p];
          if (isTime(ts)) synced[p] = ts;
        }
        if (Object.keys(synced).length) clean.synced = synced;
      }
      achievements[id] = clean;
    }
  }
  const races = cleanRaces(raw.races);
  return { tutorials, achievements, ...(races ? { races } : {}) };
}

function cleanRaces(saved: unknown): Record<string, RaceRecord> | undefined {
  if (!saved || typeof saved !== 'object') return undefined;
  const races: Record<string, RaceRecord> = {};
  for (const [key, entry] of Object.entries(saved as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Partial<RaceRecord>;
    const clean: RaceRecord = {};
    if (isTime(r.bestLap)) clean.bestLap = r.bestLap;
    if (isTime(r.bestTime)) clean.bestTime = r.bestTime;
    if (isTime(r.at)) clean.at = r.at;
    if (clean.bestLap !== undefined || clean.bestTime !== undefined) races[key] = clean;
  }
  return Object.keys(races).length ? races : undefined;
}

/**
 * Where a race's bests are kept: per track, aircraft and assist level, as leaderboards will
 * split them (RACING.md, decision on assists).
 */
export const raceKey = (track: string, aircraft: string, assist: string) => `${track}|${aircraft}|${assist}`;

export interface RaceResultRecord {
  progress: Progress;
  /** This lap or race beat the stored best (or is the first). */
  newLap: boolean;
  newTime: boolean;
}

/** Keeps a counted lap's time and/or a finished race's time when they beat the bests. Pure. */
export function recordRaceResult(
  progress: Progress,
  key: string,
  result: { lap?: number; time?: number; now?: number },
): RaceResultRecord {
  const prev = progress.races?.[key];
  const newLap = isTime(result.lap) && !(prev?.bestLap !== undefined && prev.bestLap <= result.lap);
  const newTime = isTime(result.time) && !(prev?.bestTime !== undefined && prev.bestTime <= result.time);
  if (!newLap && !newTime) return { progress, newLap, newTime };
  const next: RaceRecord = {
    ...prev,
    ...(newLap ? { bestLap: result.lap } : {}),
    ...(newTime ? { bestTime: result.time } : {}),
    at: result.now ?? Date.now(),
  };
  return { progress: { ...progress, races: { ...progress.races, [key]: next } }, newLap, newTime };
}

export const isTutorialCompleted = (progress: Progress | undefined, tutorialId: string): boolean =>
  typeof progress?.tutorials[tutorialId]?.completedAt === 'number';

export function trackCompletion(
  progress: Progress | undefined,
  trackId: TutorialTrackId,
): { completed: number; total: number } {
  const lessons = tutorialsIn(trackId);
  const completed = lessons.filter((l) => isTutorialCompleted(progress, l.id)).length;
  return { completed, total: lessons.length };
}

/** Records the furthest step reached in a lesson without marking it completed. */
export function recordTutorialStep(progress: Progress, tutorialId: string, step: number): Progress {
  if (!findTutorial(tutorialId) || !isStep(step)) return progress;
  const prev = progress.tutorials[tutorialId];
  if (prev?.bestStep !== undefined && prev.bestStep >= step) return progress;
  return {
    ...progress,
    tutorials: { ...progress.tutorials, [tutorialId]: { ...prev, bestStep: step } },
  };
}

/** Records a non-passing attempt's score (keeps highest bestScore without marking completed). */
export function recordTutorialScore(progress: Progress, tutorialId: string, score: number): Progress {
  if (!findTutorial(tutorialId) || !isScore(score)) return progress;
  const rounded = Math.round(score);
  const prev = progress.tutorials[tutorialId];
  if (prev?.bestScore !== undefined && prev.bestScore >= rounded) return progress;
  return {
    ...progress,
    tutorials: { ...progress.tutorials, [tutorialId]: { ...prev, bestScore: rounded } },
  };
}

export interface TutorialCompletionResult {
  progress: Progress;
  /** Achievements newly unlocked by this completion (lesson and/or whole track). */
  unlocked: AchievementSpec[];
  /** Current incremental progress on the lesson's track achievement, if any. */
  trackProgress?: { achievement: AchievementSpec; current: number; target: number };
}

/**
 * Marks a tutorial completed and unlocks its lesson achievement (and the track achievement
 * once every lesson in that track is done). Pure: returns a new Progress.
 */
export function recordTutorialCompletion(
  progress: Progress,
  tutorialId: string,
  options: { aircraft?: string; score?: number; elapsed?: number; now?: number } = {},
): TutorialCompletionResult {
  const tutorial = findTutorial(tutorialId);
  if (!tutorial) return { progress, unlocked: [] };
  const now = options.now ?? Date.now();
  const prev = progress.tutorials[tutorialId];
  const bestScore = isScore(options.score) ? highest(prev?.bestScore, Math.round(options.score)) : prev?.bestScore;
  const bestTime = isTime(options.elapsed) ? earliest(prev?.bestTime, options.elapsed) : prev?.bestTime;
  const nextTutorial: TutorialProgress = {
    ...prev,
    completedAt: prev?.completedAt ?? now,
    ...(options.aircraft ? { aircraft: options.aircraft } : {}),
    ...(bestScore !== undefined ? { bestScore } : {}),
    ...(bestTime !== undefined ? { bestTime } : {}),
  };
  const tutorials = { ...progress.tutorials, [tutorialId]: nextTutorial };
  const achievements = { ...progress.achievements };
  const unlocked: AchievementSpec[] = [];

  const lessonAch = achievementForTutorial(tutorialId);
  if (lessonAch && !achievements[lessonAch.id]) {
    achievements[lessonAch.id] = { unlockedAt: now };
    unlocked.push(lessonAch);
  }

  const next: Progress = { ...progress, tutorials, achievements };
  const { completed, total } = trackCompletion(next, tutorial.track);
  const trackAch = achievementForTrack(tutorial.track);
  let trackProgress: TutorialCompletionResult['trackProgress'];
  if (trackAch) {
    trackProgress = { achievement: trackAch, current: completed, target: total };
    if (total > 0 && completed >= total && !achievements[trackAch.id]) {
      achievements[trackAch.id] = { unlockedAt: now };
      unlocked.push(trackAch);
    }
  }
  return { progress: next, unlocked, trackProgress };
}

/** Records that an external platform has acknowledged an unlocked achievement. */
export function markAchievementSynced(
  progress: Progress,
  achievementId: string,
  platform: GamePlatform,
  now = Date.now(),
): Progress {
  const existing = progress.achievements[achievementId];
  if (!existing) return progress;
  return {
    ...progress,
    achievements: {
      ...progress.achievements,
      [achievementId]: { ...existing, synced: { ...existing.synced, [platform]: now } },
    },
  };
}

/** Known achievements unlocked locally that have not yet been acknowledged by this platform. */
export function unsyncedAchievements(
  progress: Progress,
  platform: GamePlatform,
): { spec: AchievementSpec; record: AchievementRecord }[] {
  return ACHIEVEMENTS
    .map((spec) => ({ spec, record: progress.achievements[spec.id] }))
    .filter((entry): entry is { spec: AchievementSpec; record: AchievementRecord } =>
      !!entry.record && !entry.record.synced?.[platform]);
}

const earliest = (a?: number, b?: number) =>
  a === undefined ? b : b === undefined ? a : Math.min(a, b);
const highest = (a?: number, b?: number) =>
  a === undefined ? b : b === undefined ? a : Math.max(a, b);

/** Monotonic merge of two progress objects (e.g. local + account sync across devices). */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const tutorials: Record<string, TutorialProgress> = { ...a.tutorials };
  for (const [id, entry] of Object.entries(b.tutorials)) {
    const cur = tutorials[id];
    if (!cur) {
      tutorials[id] = { ...entry };
      continue;
    }
    const completedAt = earliest(cur.completedAt, entry.completedAt);
    const bestStep = highest(cur.bestStep, entry.bestStep);
    const bestScore = highest(cur.bestScore, entry.bestScore);
    const bestTime = earliest(cur.bestTime, entry.bestTime);
    const aircraft = cur.aircraft ?? entry.aircraft;
    tutorials[id] = {
      ...(completedAt !== undefined ? { completedAt } : {}),
      ...(bestStep !== undefined ? { bestStep } : {}),
      ...(bestScore !== undefined ? { bestScore } : {}),
      ...(bestTime !== undefined ? { bestTime } : {}),
      ...(aircraft ? { aircraft } : {}),
    };
  }

  const achievements: Record<string, AchievementRecord> = {};
  const allIds = new Set([...Object.keys(a.achievements), ...Object.keys(b.achievements)]);
  for (const id of allIds) {
    const left = a.achievements[id];
    const right = b.achievements[id];
    if (!left) {
      achievements[id] = { unlockedAt: right!.unlockedAt, ...(right!.synced ? { synced: { ...right!.synced } } : {}) };
      continue;
    }
    if (!right) {
      achievements[id] = { unlockedAt: left.unlockedAt, ...(left.synced ? { synced: { ...left.synced } } : {}) };
      continue;
    }
    const synced: Partial<Record<GamePlatform, number>> = {};
    for (const p of GAME_PLATFORMS) {
      const ts = earliest(left.synced?.[p], right.synced?.[p]);
      if (ts !== undefined) synced[p] = ts;
    }
    achievements[id] = {
      unlockedAt: Math.min(left.unlockedAt, right.unlockedAt),
      ...(Object.keys(synced).length ? { synced } : {}),
    };
  }
  const races: Record<string, RaceRecord> = { ...a.races };
  for (const [key, entry] of Object.entries(b.races ?? {})) {
    const cur = races[key];
    const bestLap = earliest(cur?.bestLap, entry.bestLap);
    const bestTime = earliest(cur?.bestTime, entry.bestTime);
    const at = highest(cur?.at, entry.at);
    races[key] = {
      ...(bestLap !== undefined ? { bestLap } : {}),
      ...(bestTime !== undefined ? { bestTime } : {}),
      ...(at !== undefined ? { at } : {}),
    };
  }
  return { tutorials, achievements, ...(Object.keys(races).length ? { races } : {}) };
}
