// Lesson step definitions indexed by TutorialSpec.id (data/tutorials.json).
// Tracks are added incrementally per docs/TRAINING.md; lessons without step definitions
// yet fall back cleanly until authored.
import { RC_PLANE_LESSONS } from './lessons/rcPlane.ts';
import type { LessonDefinition } from './training.ts';
import { tutorialsIn } from './tutorials.ts';

export const LESSONS: readonly LessonDefinition[] = [
  ...RC_PLANE_LESSONS,
];

export const findLesson = (id: string | undefined): LessonDefinition | undefined =>
  id ? LESSONS.find((l) => l.id === id) : undefined;

/** The next lesson in the same track that has step definitions, or null if at the end. */
export function nextLessonInTrack(tutorialId: string): string | null {
  const current = findLesson(tutorialId);
  if (!current) return null;
  const list = tutorialsIn(current.track);
  const idx = list.findIndex((t) => t.id === tutorialId);
  if (idx < 0) return null;
  for (let i = idx + 1; i < list.length; i++) {
    if (findLesson(list[i].id)) return list[i].id;
  }
  return null;
}
