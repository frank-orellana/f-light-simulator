// The start menu's rules, apart from how it is drawn: its screens, which aircraft can be
// picked and when a flight can start. The flat Vue menu uses it now, an in-headset (VR)
// panel can later. Screens: pick a mode, set up the flight (aircraft, map, assists), choose
// a map.
import {
  AIRCRAFT, AVAILABLE_MODES, findAircraft, isFlyable, type AircraftCategory, type AircraftSpec, type FlightMode,
} from './aircraft.ts';

export type MenuScreen = 'mode' | 'select' | 'maps';

/**
 * The screen the menu opens on: the mode screen on a first visit, otherwise straight to the
 * flight set up with the last choices, one tap from flying. Opened during a flight, always
 * the set-up screen.
 */
export const startScreen = (firstVisit: boolean, inFlight: boolean): MenuScreen =>
  firstVisit && !inFlight ? 'mode' : 'select';

/** Where Back goes: the maps screen back to the set-up, the set-up back to the modes. */
export const backFrom = (screen: MenuScreen): MenuScreen | undefined =>
  screen === 'maps' ? 'select' : screen === 'select' ? 'mode' : undefined;

export const aircraftIn = (category: AircraftCategory): AircraftSpec[] =>
  AIRCRAFT.filter((a) => a.category === category);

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
  return list[list.indexOf(a) + step];
}

/** Whether a flight can start: an aircraft that flies, in a mode that is playable. */
export function canFly(aircraft: string | undefined, mode: FlightMode) {
  const a = aircraft ? findAircraft(aircraft) : undefined;
  return !!a && isFlyable(a) && AVAILABLE_MODES.includes(mode);
}
