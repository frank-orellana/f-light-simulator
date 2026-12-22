// What release builds leave out. Dev builds show everything; release builds hide the modes,
// aircraft and maps listed here. To release one, take it off the list.
import type { FlightMode } from './aircraft.ts';

export interface Unreleased {
  modes: readonly FlightMode[];
  /** Aircraft ids (aircraft.ts). */
  aircraft: readonly string[];
  /** Map ids (maps.ts) or place slugs. */
  maps: readonly string[];
}

/** Unfinished features: shown in dev builds, hidden in release builds. */
export const UNRELEASED: Unreleased = {
  modes: [],
  aircraft: ['cadetModel'],
  maps: [],
};

// Off until the app says it is a dev build, so a release build hides by default.
let showAll = false;

/** Dev builds call this with true (apps/web main.ts); release builds leave it off. */
export function showUnreleased(on: boolean) {
  showAll = on;
}

/** Whether this build shows the mode, aircraft or map. */
export const isShown = (kind: keyof Unreleased, id: string, list: Unreleased = UNRELEASED) =>
  showAll || !(list[kind] as readonly string[]).includes(id);
