// Lesson step definitions indexed by TutorialSpec.id (data/tutorials.json).
import { FPV_DRONE_LESSONS } from './lessons/fpvDrone.ts';
import { RC_HELI_LESSONS } from './lessons/rcHeli.ts';
import { RC_PLANE_LESSONS } from './lessons/rcPlane.ts';
import { REAL_HELI_LESSONS } from './lessons/realHeli.ts';
import { REAL_PLANE_LESSONS } from './lessons/realPlane.ts';
import type { LessonDefinition } from './training.ts';
import { isTutorialPlayable, tutorialsIn } from './tutorials.ts';

export const LESSONS: readonly LessonDefinition[] = [
  ...RC_PLANE_LESSONS,
  ...REAL_PLANE_LESSONS,
  ...RC_HELI_LESSONS,
  ...REAL_HELI_LESSONS,
  ...FPV_DRONE_LESSONS,
];

export const findLesson = (id: string | undefined): LessonDefinition | undefined =>
  id ? LESSONS.find((l) => l.id === id) : undefined;

/** The next playable lesson in the same track that has step definitions, or null if at the end. */
export function nextLessonInTrack(tutorialId: string): string | null {
  const current = findLesson(tutorialId);
  if (!current) return null;
  const list = tutorialsIn(current.track);
  const idx = list.findIndex((t) => t.id === tutorialId);
  if (idx < 0) return null;
  for (let i = idx + 1; i < list.length; i++) {
    if (findLesson(list[i].id) && isTutorialPlayable(list[i])) return list[i].id;
  }
  return null;
}
