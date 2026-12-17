// One landmark per thing in a place: a peak listed by both Wikidata and GNIS comes from the
// index as two rows, a few hundred metres apart and under nearly the same name. build-place
// merges such rows when it lists a place's landmarks (place.json `landmarks`).

/** What merging looks at: a landmark as build-place lists it, x and z in the place's frame (m). */
export interface MergeableLandmark {
  id: string;
  name: string;
  kind: string | null;
  x: number;
  z: number;
  size_m: number | null;
}

/** Rows of one kind under the same name count as one landmark this close, m. */
export const SAME_LANDMARK_M = 500;

const SHORT: Record<string, string> = { mt: 'mount', mtn: 'mountain', st: 'saint', pt: 'point' };

/** A name as compared: no accents, case, punctuation or "(…)" note; Mt, Mtn, St and Pt spelt out. */
export function landmarkKey(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
    .split(' ').filter(Boolean).map((w) => SHORT[w] ?? w).join(' ');
}

/** Which of two rows for one landmark to keep: Wikidata's (it has measures), else the first. */
const rank = (l: MergeableLandmark) => (l.id.startsWith('wikidata:') ? 0 : 1);

/**
 * The landmarks with near-identical rows merged: same kind, same name (landmarkKey) and within
 * SAME_LANDMARK_M of each other. The kept row (Wikidata's, or the first) takes the larger size
 * of the two; the order of the kept rows stays as given.
 */
export function mergeLandmarks<T extends MergeableLandmark>(landmarks: readonly T[]): T[] {
  const kept: T[] = [];
  for (const l of landmarks) {
    const key = landmarkKey(l.name);
    const at = kept.findIndex((k) => k.kind === l.kind && landmarkKey(k.name) === key
      && Math.hypot(k.x - l.x, k.z - l.z) <= SAME_LANDMARK_M);
    if (at < 0) { kept.push({ ...l }); continue; }
    const other = kept[at], [keep, drop] = rank(l) < rank(other) ? [l, other] : [other, l];
    const sizes = [keep.size_m, drop.size_m].filter((s): s is number => s !== null);
    kept[at] = { ...keep, size_m: sizes.length ? Math.max(...sizes) : null };
  }
  return kept;
}
