// Training, race, and mission selection state, course downloads, and labels (extracted from StartMenu.vue).
import { computed, ref, watch, type Ref } from 'vue';
import { findAircraft, type AircraftSpec } from '@f-light/core/aircraft';
import type { AssistLevel } from '@f-light/core/assist';
import { findLesson } from '@f-light/core/lessons';
import { findMap, type MapId } from '@f-light/core/maps';
import type { Mission } from '@f-light/core/mission/mission';
import { MISSIONS, canStartMission, findMission, missionAircraft } from '@f-light/core/mission/missions';
import { isTutorialCompleted, trackCompletion, type Progress } from '@f-light/core/progress';
import { countedSteps, FIT_CLEARANCE, lapsToFly, trackOpening, type RaceTrack } from '@f-light/core/race/track';
import { DEFAULT_PASS_SCORE } from '@f-light/core/training';
import {
  canStartTutorial, defaultTutorialAircraft, defaultTutorialMap, findTutorial, firstTutorial,
  isTrackComingSoon, isTrackPlayable, isTutorialPlayable, tutorialAircraft, tutorialMaps, tutorialsIn,
  type TutorialSpec, type TutorialTrackId,
} from '@f-light/core/tutorials';
import { TRACKS, canRace, findTrack, installCourse, optionalCourses, raceAircraft } from '../platform/courseContent';
import type { FlightChoice } from './StartMenu.vue';
import { t } from '../i18n';

export interface StartMenuModesDeps {
  initial: FlightChoice;
  assist: Ref<AssistLevel>;
  getProgress: () => Progress | undefined;
  getCurrentMapId: () => string;
}

export function useStartMenuModes(deps: StartMenuModesDeps) {
  const savedTutorial = findTutorial(deps.initial.tutorial);
  const tutorial = ref<TutorialSpec>(
    (savedTutorial && isTutorialPlayable(savedTutorial) ? savedTutorial : undefined) ?? firstTutorial()!,
  );
  const trainingAircraft = ref<string | undefined>(
    tutorialAircraft(tutorial.value).some((a) => a.id === deps.initial.aircraft)
      ? deps.initial.aircraft
      : defaultTutorialAircraft(tutorial.value),
  );
  const trainingMap = ref<MapId>(
    (deps.initial.map && tutorial.value.maps.includes(deps.initial.map as MapId)
      ? deps.initial.map as MapId
      : defaultTutorialMap(tutorial.value)) ?? (findMap(deps.getCurrentMapId()).id as MapId),
  );

  const downloading = ref('');
  const failedCourse = ref('');
  const raceTrack = ref<RaceTrack | undefined>(findTrack(deps.initial.track ?? '') ?? TRACKS[0]);
  // A downloaded race can be removed in the settings, over this menu.
  watch(TRACKS, () => { if (raceTrack.value && !TRACKS.includes(raceTrack.value)) raceTrack.value = TRACKS[0]; });
  const racers = computed(() => raceTrack.value ? raceAircraft(raceTrack.value) : []);
  const raceAircraftId = ref<string | undefined>(
    racers.value.some((a) => a.id === deps.initial.aircraft) ? deps.initial.aircraft : racers.value[0]?.id,
  );
  watch(raceTrack, () => {
    if (!racers.value.some((a) => a.id === raceAircraftId.value)) raceAircraftId.value = racers.value[0]?.id;
  });
  const raceAircraftSpec = computed(() => (raceAircraftId.value ? findAircraft(raceAircraftId.value) : undefined));
  const raceFlyable = computed(() => canRace(raceTrack.value?.id, raceAircraftId.value));

  const mission = ref<Mission>(findMission(deps.initial.track ?? '') ?? MISSIONS[0]);
  const missionAircraftList = computed(() => missionAircraft(mission.value));
  const missionAircraftId = ref<string | undefined>(
    missionAircraftList.value.some((a) => a.id === deps.initial.aircraft)
      ? deps.initial.aircraft
      : missionAircraftList.value[0]?.id,
  );
  // Which of the mission's levels, from 1: the one flown last, for that mission only.
  const flownLevel = deps.initial.track === mission.value.id ? deps.initial.level ?? 1 : 1;
  const missionLevel = ref(Math.min(flownLevel, mission.value.levels?.length ?? 1));
  watch(mission, () => {
    missionLevel.value = 1;
    if (!missionAircraftList.value.some((a) => a.id === missionAircraftId.value)) {
      missionAircraftId.value = missionAircraftList.value[0]?.id;
    }
  });
  const missionAircraftSpec = computed(() => (missionAircraftId.value ? findAircraft(missionAircraftId.value) : undefined));
  const missionFlyable = computed(() => canStartMission(mission.value.id, missionAircraftId.value));

  async function downloadCourse(file: typeof optionalCourses[number]) {
    if (downloading.value) return;
    downloading.value = file.key;
    failedCourse.value = '';
    try {
      const track = await installCourse(file);
      if (!track) throw new Error(file.key);
      TRACKS.push(track);
      optionalCourses.splice(optionalCourses.indexOf(file), 1);
      raceTrack.value = track;
    } catch {
      failedCourse.value = file.key;
    } finally {
      downloading.value = '';
    }
  }

  const missionText = (m: Mission): { name: string; description: string; levels?: { name: string; description: string }[] } =>
    t.missions[m.id as keyof typeof t.missions] ?? { name: m.id, description: '' };
  const trackText = (track: Pick<RaceTrack, 'id'>) =>
    t.raceTracks[track.id as keyof typeof t.raceTracks] ?? { name: track.id, description: '' };
  const text = (a: AircraftSpec) => t.aircraft[a.id as keyof typeof t.aircraft];
  const lessonText = (lesson: TutorialSpec) => t.tutorials[lesson.id as keyof typeof t.tutorials];

  /** A track's shape in a line: layout, laps (or endless), gates, and the biggest span that fits. */
  function trackMeta(track: RaceTrack) {
    const laps = lapsToFly(track);
    const opening = trackOpening(track);
    return [
      t.race.layouts[track.layout],
      laps ? t.race.lapsCount(laps) : t.race.endless[track.format as 'bestLap' | 'practice'],
      t.race.gatesCount(countedSteps(track).length),
      Number.isFinite(opening) ? t.race.fits((opening / FIT_CLEARANCE).toFixed(1)) : '',
    ].filter(Boolean).join(' · ');
  }

  const trackLessons = computed(() => tutorialsIn(tutorial.value.track));
  const lessonAircraft = computed(() => tutorialAircraft(tutorial.value));
  const lessonMaps = computed(() => tutorialMaps(tutorial.value));
  const trainingAircraftSpec = computed(() => (trainingAircraft.value ? findAircraft(trainingAircraft.value) : undefined));
  const trainingFlyable = computed(() => canStartTutorial(tutorial.value.id, trainingAircraft.value, trainingMap.value));

  function formatLessonTime(sec: number) {
    const whole = Math.max(0, Math.round(sec));
    const mins = Math.floor(whole / 60);
    const rem = String(whole % 60).padStart(2, '0');
    return `${mins}:${rem}`;
  }

  function trackBadge(track: TutorialTrackId) {
    if (!isTrackPlayable(track) || isTrackComingSoon(track)) return { text: t.training.trackSoon, full: false };
    const { completed, total } = trackCompletion(deps.getProgress(), track);
    if (total > 0 && completed >= total) return { text: '✓', full: true };
    return { text: `${completed}/${total}`, full: false };
  }

  function lessonStatus(lesson: TutorialSpec): { text: string; tone: 'soon' | 'done' | 'progress' | 'none' } {
    if (!isTutorialPlayable(lesson)) return { text: t.soon, tone: 'soon' };
    const entry = deps.getProgress()?.tutorials[lesson.id];
    if (entry?.completedAt !== undefined) {
      const time = entry.bestTime !== undefined ? formatLessonTime(entry.bestTime) : undefined;
      return { text: t.training.rowCompleted(entry.bestScore, time), tone: 'done' };
    }
    if (entry?.bestScore !== undefined) {
      const pass = findLesson(lesson.id)?.passScore ?? DEFAULT_PASS_SCORE;
      return { text: t.training.rowLowScore(entry.bestScore, pass), tone: 'progress' };
    }
    if (entry?.bestStep !== undefined && entry.bestStep > 0) {
      const total = findLesson(lesson.id)?.steps.length;
      if (total) return { text: t.training.stepOf(Math.min(entry.bestStep, total), total), tone: 'progress' };
    }
    if (lesson.comingSoon) return { text: t.soon, tone: 'soon' };
    return { text: '', tone: 'none' };
  }

  function pickTutorial(next: TutorialSpec) {
    tutorial.value = next;
    if (!trainingAircraft.value || !tutorialAircraft(next).some((a) => a.id === trainingAircraft.value)) {
      trainingAircraft.value = defaultTutorialAircraft(next);
    }
    if (!next.maps.includes(trainingMap.value)) {
      trainingMap.value = defaultTutorialMap(next) ?? trainingMap.value;
    }
    deps.assist.value = next.assist;
  }

  function pickTrack(track: TutorialTrackId) {
    const list = tutorialsIn(track);
    const next = list.find((l) => isTutorialPlayable(l) && !isTutorialCompleted(deps.getProgress(), l.id))
      ?? firstTutorial(track);
    if (next) pickTutorial(next);
  }

  return {
    tutorial,
    trainingAircraft,
    trainingMap,
    downloading,
    failedCourse,
    raceTrack,
    racers,
    raceAircraftId,
    raceAircraftSpec,
    raceFlyable,
    mission,
    missionAircraftList,
    missionAircraftId,
    missionAircraftSpec,
    missionFlyable,
    missionLevel,
    downloadCourse,
    missionText,
    trackText,
    text,
    lessonText,
    trackMeta,
    trackLessons,
    lessonAircraft,
    lessonMaps,
    trainingAircraftSpec,
    trainingFlyable,
    trackBadge,
    lessonStatus,
    pickTutorial,
    pickTrack,
  };
}
