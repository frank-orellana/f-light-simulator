// Training mode's catalogue of tutorials, loaded from data/tutorials.json. Each track groups
// lessons for a discipline (RC planes, full-size planes, RC helicopters, full-size helicopters,
// FPV drones) and sets which aircraft and maps they may use (a lesson may narrow or override
// either). Names and descriptions live in the locales under `tutorialTracks.<id>` and
// `tutorials.<id>`.
import { AVAILABLE_MODES, findAircraft, isFlyable, type AircraftSpec } from './aircraft.ts';
import type { AssistLevel } from './assist.ts';
import type { FieldMap } from './map.ts';
import { MAPS, type MapId } from './maps.ts';
import rawConfig from './data/tutorials.json' with { type: 'json' };

export type TutorialTrackId = 'rcPlane' | 'realPlane' | 'rcHeli' | 'realHeli' | 'fpvDrone';

export const TUTORIAL_TRACK_IDS: readonly TutorialTrackId[] = [
  'rcPlane', 'realPlane', 'rcHeli', 'realHeli', 'fpvDrone',
];

/** A discipline of lessons, with its default allowed aircraft and maps. */
export interface TutorialTrack {
  id: TutorialTrackId;
  aircraft: readonly string[];
  maps: readonly MapId[];
}

/** One guided lesson, with the aircraft and maps it allows and its starting assist level. */
export interface TutorialSpec {
  id: string;
  track: TutorialTrackId;
  aircraft: readonly string[];
  maps: readonly MapId[];
  assist: AssistLevel;
}

interface RawLesson {
  id: string;
  aircraft?: string[];
  maps?: MapId[];
  assist: AssistLevel;
}

interface RawTrack {
  id: TutorialTrackId;
  aircraft: string[];
  maps: MapId[];
  tutorials: RawLesson[];
}

const config = rawConfig as { tracks: RawTrack[] };

export const TUTORIAL_TRACKS: readonly TutorialTrack[] = config.tracks.map(({ id, aircraft, maps }) => ({
  id, aircraft, maps,
}));

export const TUTORIALS: readonly TutorialSpec[] = config.tracks.flatMap((track) =>
  track.tutorials.map((lesson): TutorialSpec => ({
    id: lesson.id,
    track: track.id,
    aircraft: lesson.aircraft ?? track.aircraft,
    maps: lesson.maps ?? track.maps,
    assist: lesson.assist,
  })),
);

export const findTutorial = (id: string | undefined): TutorialSpec | undefined =>
  id ? TUTORIALS.find((t) => t.id === id) : undefined;

export const tutorialsIn = (track: TutorialTrackId): TutorialSpec[] =>
  TUTORIALS.filter((t) => t.track === track);

/** The catalogue aircraft allowed for this tutorial, in the config's order. */
export const tutorialAircraft = (tutorial: TutorialSpec): AircraftSpec[] =>
  tutorial.aircraft.map(findAircraft).filter((a): a is AircraftSpec => !!a);

/** The maps allowed for this tutorial, in the config's order. */
export const tutorialMaps = (tutorial: TutorialSpec): FieldMap[] =>
  tutorial.maps.map((id) => MAPS.find((m) => m.id === id)).filter((m): m is FieldMap => !!m);

/** Whether a tutorial can be flown today: at least one flyable allowed aircraft and one map. */
export const isTutorialPlayable = (tutorial: TutorialSpec): boolean =>
  tutorialAircraft(tutorial).some(isFlyable) && tutorialMaps(tutorial).length > 0;

/** Whether a track has at least one playable tutorial today. */
export const isTrackPlayable = (track: TutorialTrackId): boolean =>
  tutorialsIn(track).some(isTutorialPlayable);

/** The first playable tutorial in a track, or its first tutorial if all are coming soon. */
export function firstTutorial(track?: TutorialTrackId): TutorialSpec | undefined {
  const list = track ? tutorialsIn(track) : TUTORIALS;
  return list.find(isTutorialPlayable) ?? list[0];
}

/** The default aircraft id for a tutorial: first flyable allowed one, or first listed. */
export function defaultTutorialAircraft(tutorial: TutorialSpec): string | undefined {
  const allowed = tutorialAircraft(tutorial);
  return (allowed.find(isFlyable) ?? allowed[0])?.id;
}

/** The default map id for a tutorial: first valid allowed map. */
export function defaultTutorialMap(tutorial: TutorialSpec): MapId | undefined {
  return tutorialMaps(tutorial)[0]?.id as MapId | undefined;
}

/** Whether a tutorial can start with the chosen aircraft and map. */
export function canStartTutorial(
  tutorialId: string | undefined,
  aircraftId: string | undefined,
  mapId: string | undefined,
): boolean {
  if (!AVAILABLE_MODES.includes('training')) return false;
  const tutorial = findTutorial(tutorialId);
  if (!tutorial || !aircraftId || !mapId) return false;
  if (!tutorial.aircraft.includes(aircraftId) || !tutorial.maps.includes(mapId as MapId)) return false;
  const aircraft = findAircraft(aircraftId);
  const map = MAPS.find((m) => m.id === mapId);
  return !!aircraft && isFlyable(aircraft) && !!map;
}
