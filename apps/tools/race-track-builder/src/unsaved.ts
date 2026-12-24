// Edits not saved yet, kept in this browser so that a reload or a crash does not lose them. One
// copy for each course, and for each map's own scenery.
import type { RaceTrack } from '@f-light/core/race/track';

export interface Unsaved {
  /** When it was kept, ms. */
  at: number;
  /** The course and map it was edited from (their revisions): another one was saved since when these differ. */
  base: string;
  /** Both layers together, as they are edited (scopes.ts, combine). */
  track: RaceTrack;
  /** The saved version they were made to, both layers too, to compare with one saved since; null: never saved. */
  from: RaceTrack | null;
}

const PREFIX = 'f-light.builder.unsaved.';
export const unsavedKey = (track: Pick<RaceTrack, 'id'> & Partial<RaceTrack>, mapOnly: boolean) => PREFIX + (mapOnly ? `map:${track.map}` : `race:${track.id}`);

export function readUnsaved(key: string): Unsaved | null {
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null') as Unsaved | null;
    return kept?.track?.gates && kept.track.sequence && kept.track.slots ? kept : null;
  } catch {
    return null;
  }
}
/** false: the browser would not keep it (full, or not allowed). */
export function keepUnsaved(key: string, kept: Unsaved): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(kept));
    return true;
  } catch {
    return false;
  }
}
export function dropUnsaved(key: string) {
  try {
    localStorage.removeItem(key);
  } catch { /* nothing was kept either */ }
}
