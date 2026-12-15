import { decodeGhost, encodeGhost, type Ghost } from '@f-light/core/race/recording';
import { describeError } from './errors';
import { reportError } from './telemetry';

// A race ghost per track, aircraft and flight mode (progress raceKey), beside the profile:
// tens of kilobytes each, kept out of the profile that is saved every change.
const KEY = 'f-light.ghost.';

export function loadGhost(key: string): Ghost | undefined {
  try {
    return decodeGhost(localStorage.getItem(KEY + key));
  } catch {
    return undefined; // storage blocked: no ghost
  }
}

export function saveGhost(key: string, ghost: Ghost) {
  try {
    localStorage.setItem(KEY + key, encodeGhost(ghost));
  } catch (err) {
    // Storage blocked or full: the ghost lasts for this visit only.
    reportError({ level: 'warning', code: 'ghost_save', message: describeError(err) });
  }
}


export function clearGhosts() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(KEY)) localStorage.removeItem(key);
  } catch { /* storage blocked */ }
}
