// The start menu's rules, apart from how it is drawn: its screens, which aircraft can be
// picked and when a flight can start. The flat Vue menu uses it now, an in-headset (VR)
// panel can later. Screens: pick a mode, set up the flight (aircraft, map, assists), choose
// a map, pick a race track.
import {
  AIRCRAFT, AVAILABLE_MODES, findAircraft, isFlyable, offeredIn, type AircraftCategory, type AircraftSpec,
  type FlightMode,
} from './aircraft.ts';
import { isShown } from './release.ts';

export type MenuScreen = 'mode' | 'select' | 'maps' | 'training' | 'race';

/**
 * The screen the menu opens on: the mode screen on a first visit, otherwise straight to the
 * flight set up (lessons in training mode, tracks in race mode) with the last choices, one tap from flying.
 * Opened during a flight, always the current mode's set-up screen.
 */
export const startScreen = (firstVisit: boolean, inFlight: boolean, mode: FlightMode = 'freeflight'): MenuScreen =>
  firstVisit && !inFlight ? 'mode' : mode === 'training' ? 'training' : mode === 'race' ? 'race' : 'select';

/** Where Back goes: maps back to the active set-up screen, set-up, training or race back to modes. */
export const backFrom = (screen: MenuScreen, mode: FlightMode = 'freeflight'): MenuScreen | undefined =>
  screen === 'maps' ? (mode === 'training' ? 'training' : 'select')
    : screen === 'select' || screen === 'training' || screen === 'race' ? 'mode'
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
