// Edits not saved yet, kept in this browser so that a reload or a crash does not lose them. One
// copy for each course, for each map's own scenery, and for each model of the model editor.
import { parseModel, type Model } from '@f-light/core/model/model';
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

export interface UnsavedModel {
  /** When it was kept, ms. */
  at: number;
  /** The revision of the file it was edited from; null: it had none. */
  base: string | null;
  model: Model;
  /** The Spanish name typed for a model never saved. */
  spanishName: string;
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
export const unsavedModelKey = (id: string) => `${PREFIX}model:${id}`;
/** Throws a ModelError when what was kept is no longer a model the editor can show. */
export function readUnsavedModel(id: string): UnsavedModel | null {
  let kept: UnsavedModel | null;
  try {
    kept = JSON.parse(localStorage.getItem(unsavedModelKey(id)) ?? 'null') as UnsavedModel | null;
  } catch {
    return null;
  }
  return kept && { ...kept, model: parseModel(kept.model) };
}
/** false: the browser would not keep it (full, or not allowed). */
export function keepUnsaved(key: string, kept: Unsaved | UnsavedModel): boolean {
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
