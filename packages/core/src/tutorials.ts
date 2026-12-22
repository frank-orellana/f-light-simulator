// Training mode's catalogue of tutorials, loaded from data/tutorials.json. Each track groups
// lessons for a discipline (RC planes, full-size planes, RC helicopters, full-size helicopters,
// FPV drones) and sets which aircraft and maps they may use (a lesson may narrow or override
// either). Names and descriptions live in the locales under `tutorialTracks.<id>` and
// `tutorials.<id>`.
import { AVAILABLE_MODES, findAircraft, isFlyable, type AircraftSpec } from './aircraft.ts';
import type { AssistLevel } from './assist.ts';
import type { FieldMap } from './map.ts';
import { MAPS, type MapId } from './maps.ts';
import { isShown } from './release.ts';
import rawConfig from './data/tutorials.json' with { type: 'json' };

export type TutorialTrackId = 'rcPlane' | 'realPlane' | 'rcHeli' | 'realHeli' | 'fpvDrone';

export const TUTORIAL_TRACK_IDS: readonly TutorialTrackId[] = [
  'rcPlane', 'realPlane', 'rcHeli', 'realHeli', 'fpvDrone',
];

/** External platform stores whose achievement IDs can be mapped onto our own. */
export type GamePlatform = 'steam' | 'googlePlay' | 'gameCenter';
export const GAME_PLATFORMS: readonly GamePlatform[] = ['steam', 'googlePlay', 'gameCenter'];

/** Optional store-specific achievement IDs (e.g. Steam API name, Google Play CgkI… id). */
export type PlatformIds = Partial<Record<GamePlatform, string>>;

/** A discipline of lessons, with its default allowed aircraft and maps. */
export interface TutorialTrack {
  id: TutorialTrackId;
  /** Stable achievement id unlocked when every lesson in this track is completed. */
  achievement: string;
  platformIds?: PlatformIds;
  aircraft: readonly string[];
  maps: readonly MapId[];
  /** True when the track is not yet ready to fly and should be shown as coming soon. */
  comingSoon?: boolean;
}

/** One guided lesson, with the aircraft and maps it allows and its starting assist level. */
export interface TutorialSpec {
  id: string;
  track: TutorialTrackId;
  /** Stable achievement id unlocked when this lesson is completed. */
  achievement: string;
  platformIds?: PlatformIds;
  aircraft: readonly string[];
  maps: readonly MapId[];
  assist: AssistLevel;
  /** True when the lesson is disabled and shown as coming soon. */
  comingSoon?: boolean;
}

interface RawLesson {
  id: string;
  achievement: string;
  platformIds?: PlatformIds;
  aircraft?: string[];
  maps?: MapId[];
  assist: AssistLevel;
  comingSoon?: boolean;
}

interface RawTrack {
  id: TutorialTrackId;
  achievement: string;
  platformIds?: PlatformIds;
  aircraft: string[];
  maps: MapId[];
  comingSoon?: boolean;
  tutorials: RawLesson[];
}

const config = rawConfig as { tracks: RawTrack[] };

export const TUTORIAL_TRACKS: readonly TutorialTrack[] = config.tracks.map(
  ({ id, achievement, platformIds, aircraft, maps, comingSoon }) => ({
    id, achievement, ...(platformIds ? { platformIds } : {}), aircraft, maps,
    ...(comingSoon ? { comingSoon } : {}),
  }),
);

export const TUTORIALS: readonly TutorialSpec[] = config.tracks.flatMap((track) =>
  track.tutorials.map((lesson): TutorialSpec => {
    const comingSoon = lesson.comingSoon ?? track.comingSoon;
    return {
      id: lesson.id,
      track: track.id,
      achievement: lesson.achievement,
      ...(lesson.platformIds ? { platformIds: lesson.platformIds } : {}),
      aircraft: lesson.aircraft ?? track.aircraft,
      maps: lesson.maps ?? track.maps,
      assist: lesson.assist,
      ...(comingSoon ? { comingSoon } : {}),
    };
  }),
);

export const findTutorial = (id: string | undefined): TutorialSpec | undefined =>
  id ? TUTORIALS.find((t) => t.id === id) : undefined;

export const tutorialsIn = (track: TutorialTrackId): TutorialSpec[] =>
  TUTORIALS.filter((t) => t.track === track);

/** The catalogue aircraft allowed for this tutorial that this build shows (release.ts), in the config's order. */
export const tutorialAircraft = (tutorial: TutorialSpec): AircraftSpec[] =>
  tutorial.aircraft.map(findAircraft).filter((a): a is AircraftSpec => !!a && isShown('aircraft', a.id));

/** The maps allowed for this tutorial, in the config's order. */
export const tutorialMaps = (tutorial: TutorialSpec): FieldMap[] =>
  tutorial.maps.map((id) => MAPS.find((m) => m.id === id)).filter((m): m is FieldMap => !!m);

/** Whether a tutorial can be flown today: has at least one flyable allowed aircraft and one map.
 *  Lessons flagged `comingSoon` remain playable for preview/polishing while still showing their badge. */
export const isTutorialPlayable = (tutorial: TutorialSpec): boolean =>
  tutorialAircraft(tutorial).some(isFlyable) && tutorialMaps(tutorial).length > 0;

/** Whether a track has at least one playable tutorial today. */
export const isTrackPlayable = (track: TutorialTrackId): boolean =>
  tutorialsIn(track).some(isTutorialPlayable);

/** Whether every tutorial in a track is still marked coming soon (unfinished / in polish). */
export const isTrackComingSoon = (track: TutorialTrackId): boolean => {
  const list = tutorialsIn(track);
  return list.length > 0 && list.every((t) => !!t.comingSoon);
};

/** The first finished playable tutorial in a track, falling back to any playable or first listed. */
export function firstTutorial(track?: TutorialTrackId): TutorialSpec | undefined {
  const list = track ? tutorialsIn(track) : TUTORIALS;
  return list.find((t) => isTutorialPlayable(t) && !t.comingSoon)
    ?? list.find(isTutorialPlayable)
    ?? list[0];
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
  if (!tutorialAircraft(tutorial).some((a) => a.id === aircraftId) || !tutorial.maps.includes(mapId as MapId)) return false;
  const aircraft = findAircraft(aircraftId);
  const map = MAPS.find((m) => m.id === mapId);
  return !!aircraft && isFlyable(aircraft) && !!map;
}
