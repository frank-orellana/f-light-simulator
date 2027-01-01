// What is saved on this device and could not be read, or cannot be saved: the player is told once (ui/SavedTrouble.vue), and the game goes on.
import { shallowRef } from 'vue';
import { describeError } from './errors';
import { reportError } from './telemetry';

/** damaged: some of it was broken, and is left out from now on. refused: full, or not allowed here: what changes lasts for this visit. */
export type SavedTrouble = 'damaged' | 'refused';
export const savedTrouble = shallowRef<SavedTrouble>();
const told = new Set<string>();

/** code: what of it, as the error reports have it. Each is reported once a visit, as the same thing would be refused again and again. */
export function tellSavedTrouble(trouble: SavedTrouble, code: string, cause: unknown) {
  if (told.has(code)) return;
  told.add(code);
  savedTrouble.value ??= trouble;
  reportError({ level: trouble === 'damaged' ? 'error' : 'warning', code, message: typeof cause === 'string' ? cause : describeError(cause) });
}
