// The start menu's rules, apart from how it is drawn: its screens, which aircraft can be
// picked and when a flight can start. The flat Vue menu uses it now, an in-headset (VR)
// panel can later. Screens: pick a mode, set up the flight (aircraft, map, assists), choose
// a map, pick a race track.
import {
  AIRCRAFT, AVAILABLE_MODES, findAircraft, isFlyable, offeredIn, type AircraftCategory, type AircraftSpec,
  type FlightMode,
} from './aircraft.ts';
import { isShown } from './release.ts';
import { sameStart, type StartChoice } from './starts.ts';

export type MenuScreen = 'mode' | 'select' | 'maps' | 'starts' | 'training' | 'race' | 'mission';

/**
 * The screen the menu opens on: the mode screen on a first visit, otherwise straight to the
 * flight set up (lessons in training mode, tracks in race mode, missions in mission mode) with
 * the last choices, one tap from flying. Opened during a flight, always the current mode's set-up screen.
 */
export const startScreen = (firstVisit: boolean, inFlight: boolean, mode: FlightMode = 'freeflight'): MenuScreen =>
  firstVisit && !inFlight ? 'mode'
    : mode === 'training' ? 'training'
    : mode === 'race' ? 'race'
    : mode === 'mission' ? 'mission'
    : 'select';

/** Where Back goes: the places to start back to the set-up screen, maps back to the active set-up screen, set-up/training/race/mission back to modes. */
export const backFrom = (screen: MenuScreen, mode: FlightMode = 'freeflight'): MenuScreen | undefined =>
  screen === 'starts' ? 'select' : screen === 'maps' ? (mode === 'training' ? 'training' : 'select')
    : screen === 'select' || screen === 'training' || screen === 'race' || screen === 'mission' ? 'mode'
    : undefined;

/** The aircraft of a type this build shows (release builds leave out unreleased ones). */
export const aircraftIn = (category: AircraftCategory): AircraftSpec[] =>
  AIRCRAFT.filter((a) => a.category === category && isShown('aircraft', a.id));

/** The aircraft a type opens on: its first flyable one, or its first coming soon. */
export function firstAircraft(category: AircraftCategory): AircraftSpec | undefined {
  const list = aircraftIn(category);
  return list.find(isFlyable) ?? list[0];
}

/**
 * The aircraft step places before or after this one in its type; undefined past either end
 * (the carousel stops there, showing what is beside it instead of wrapping round).
 */
export function stepAircraft(id: string, step: number): AircraftSpec | undefined {
  const a = findAircraft(id);
  if (!a) return undefined;
  const list = aircraftIn(a.category);
  const at = list.indexOf(a);
  return at < 0 ? undefined : list[at + step];
}

/** Whether a flight can start: an aircraft that flies, in a mode that is playable and offers it. */
export function canFly(aircraft: string | undefined, mode: FlightMode) {
  const a = aircraft ? findAircraft(aircraft) : undefined;
  return !!a && isFlyable(a) && AVAILABLE_MODES.includes(mode) && offeredIn(a, mode)
    && isShown('aircraft', a.id) && isShown('modes', mode);
}

/** A run (flight, lesson, race or mission) as the selection screens see it. */
export interface RunChoice {
  aircraft: string;
  mode: FlightMode;
  map?: string;
  tutorial?: string;
  track?: string;
  level?: number;
  start?: StartChoice;
}

/**
 * What Resume does on a selection screen opened from a paused run (docs/design/README.md,
 * "In flight and the selection screens"): 'same' goes back to it as it was (a changed assist
 * level applies live), 'swap' puts another aircraft of the same type in its place, keeping its
 * position (free flight only: lessons, races and missions fix the aircraft), and undefined
 * means only New is offered: another map, starting place, category, mode, lesson or race starts over.
 */
export function resumeKind(run: RunChoice, choice: RunChoice, defaultMap?: string): 'same' | 'swap' | undefined {
  if (choice.mode !== run.mode || (choice.map ?? defaultMap) !== (run.map ?? defaultMap)) return undefined;
  if (choice.mode === 'freeflight' && !sameStart(choice.start, run.start)) return undefined;
  if (choice.mode === 'training' && choice.tutorial !== run.tutorial) return undefined;
  if ((choice.mode === 'race' || choice.mode === 'mission') && choice.track !== run.track) return undefined;
  if (choice.mode === 'mission' && (choice.level ?? 1) !== (run.level ?? 1)) return undefined;
  if (choice.aircraft === run.aircraft) return 'same';
  if (choice.mode !== 'freeflight') return undefined;
  const now = findAircraft(choice.aircraft), was = findAircraft(run.aircraft);
  return now && was && now.category === was.category && canFly(now.id, choice.mode) ? 'swap' : undefined;
}
