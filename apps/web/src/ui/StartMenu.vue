<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/700.css';
import {
  AIRCRAFT_CATEGORIES, AVAILABLE_MODES, FLIGHT_MODES, findAircraft, isFlyable,
  type AircraftCategory, type AircraftSpec, type FlightMode,
} from '@f-light/core/aircraft';
import { ASSIST_LEVELS, DEFAULT_ASSIST, isAssistLevel, type AssistLevel } from '@f-light/core/assist';
import { findLesson } from '@f-light/core/lessons';
import { findMap, MAPS, type MapId } from '@f-light/core/maps';
import { startFits, startKindOf, type StartChoice } from '@f-light/core/starts';
import { isShown } from '@f-light/core/release';
import { filterPlaces } from '@f-light/core/place';
import type { FoundPlace } from '@f-light/core/placeSearch';
import {
  aircraftIn, backFrom, canFly, firstAircraft, resumeKind, startScreen, stepAircraft, type MenuScreen,
} from '@f-light/core/menu';
import { isTutorialCompleted, trackCompletion, type Progress } from '@f-light/core/progress';
import { DEFAULT_PASS_SCORE } from '@f-light/core/training';
import { countedSteps, FIT_CLEARANCE, lapsToFly, trackOpening, type RaceTrack } from '@f-light/core/race/track';
import { TRACKS, canRace, findTrack, raceAircraft, optionalCourses, downloadBytes, installCourse } from '../platform/courseContent';
import { isKept } from '../platform/placeFiles';
import type { Mission } from '@f-light/core/mission/mission';
import { MISSIONS, canStartMission, findMission, missionAircraft } from '@f-light/core/mission/missions';
import {
  TUTORIAL_TRACK_IDS, canStartTutorial, defaultTutorialAircraft, defaultTutorialMap,
  findTutorial, firstTutorial, isTrackComingSoon, isTrackPlayable, isTutorialPlayable, tutorialAircraft, tutorialMaps, tutorialsIn,
  type TutorialSpec, type TutorialTrackId,
} from '@f-light/core/tutorials';
import { t } from '../i18n';
import { PLACES_BASE_URL } from '../platform/places';
import AircraftPreview from './AircraftPreview.vue';
import MapDataCredit from './MapDataCredit.vue';
import { disposeTurntable, putOn, turntable } from './turntable';
import { canFullscreen, canRotateScreen, fullscreen, rotateScreen, toggleFullscreen } from './fullscreen';
import { MAP_ART, SKY } from './mapArt';
import { choiceName } from './startName';
import StartPicker from './StartPicker.vue';
import { ensureFocus, moveFocus } from './controllerFocus';
import trainingModeArt from '../assets/modes/mode-training.svg';
import freeflightModeArt from '../assets/modes/mode-freeflight.svg';
import raceModeArt from '../assets/modes/mode-race.svg';
import missionModeArt from '../assets/modes/mode-mission.svg';
import {
  fetchBasicAirport, getBasicAirport, searchWorldAirports, type ResolvedPlaceEntry,
} from '../platform/places';

const MODE_ART: Record<FlightMode, string> = {
  training: trainingModeArt,
  freeflight: freeflightModeArt,
  race: raceModeArt,
  mission: missionModeArt,
};

export interface FlightChoice {
  realistic?: boolean;
  aircraft: string;
  mode: FlightMode;
  map?: string;
  assist?: AssistLevel;
  tutorial?: string;
  track?: string;
  start?: StartChoice;
}

/**
 * afterRun: something was flown; the menu opens on its screen. closable: opened over a paused run (initial is the one flown), which close (Back to flight,
 * lesson, race or mission) returns to unchanged: picks made here then only count with Resume or
 * New. firstVisit: never
 * played, so the menu opens on the modes. switchBound: the controller has a flight mode
 * switch, which can pick another level in flight; switchLevel: the level it picked, flown
 * now instead of the one chosen here.
 */
const props = defineProps<{
  initial: FlightChoice; progress?: Progress; places?: readonly ResolvedPlaceEntry[]; closable: boolean; afterRun: boolean; firstVisit?: boolean; switchBound?: boolean; switchLevel?: AssistLevel; padHints?: boolean; /** Flight recordings (dev and preview builds): buttons to save and to open one. */ recordings?: boolean;
}>();
/**
 * change: each pick, kept even if the menu is closed without flying (not over a paused run);
 * configure: open an aircraft's setup; resume: back to the paused run, with the assist level
 * picked here and, in free flight, maybe another aircraft of the same type; loading: the
 * aircraft shown is on its way, or is in (or there is none to wait for).
 */
const emit = defineEmits<{
  fly: [choice: FlightChoice]; resume: [choice: FlightChoice]; change: [choice: FlightChoice]; configure: [aircraft: string]; settings: []; close: []; saveRecording: []; openRecording: []; loading: [on: boolean, aircraft?: AircraftSpec];
}>();

const mode = ref<FlightMode>(props.initial.mode);
const realistic = ref(props.initial.realistic === true);
const screen = ref<MenuScreen>(startScreen(!!props.firstVisit, props.afterRun, mode.value));
onMounted(() => {
  if (screen.value !== 'mode') return;
  // No aircraft on this screen: the likely one loads meanwhile, for the next.
  try {
    const table = turntable(), next = aircraft.value;
    table.onLoading = (on) => {
      if (!on) table.preview.setShown(false); // drawn once, off the page: its shaders are in
      emit('loading', on, next);
    };
    table.preview.setShown(true);
    putOn(table, next);
  } catch {
    emit('loading', false); // no 3D here: the preview says so when it is asked for
  }
});
// Release builds leave out unreleased modes, aircraft and maps (core release.ts).
const modes = FLIGHT_MODES.filter((m) => isShown('modes', m));
const categories = AIRCRAFT_CATEGORIES.filter((c) => firstAircraft(c));
const releasedMaps = MAPS.filter((m) => isShown('maps', m.id));
const initialAircraft = findAircraft(props.initial.aircraft);
const aircraft = ref(initialAircraft && isShown('aircraft', initialAircraft.id)
  ? initialAircraft : firstAircraft(categories[0] ?? 'airplane')!);
const initialMap = props.initial.map ?? findMap(undefined).id;
const map = ref<string>(isShown('maps', initialMap) ? initialMap : (releasedMaps[0] ?? findMap(undefined)).id);
const mapQuery = ref('');
/** Where it starts, picked for one map; another map or kind of aircraft may have no such place. */
const pickedStart = ref<StartChoice | undefined>(props.initial.start);
const start = computed(() => (startFits(map.value, startKindOf(aircraft.value), pickedStart.value) ? pickedStart.value : undefined));
const remoteAirports = ref<FoundPlace[]>([]);
const searchingAirports = ref(false);
const searchFailed = ref(false);
/** The airport being fetched to fly to, or the one that could not be. */
const openingAirport = ref<string>();
const openFailed = ref<string>();
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let searchSeq = 0;
watch(mapQuery, (q) => {
  clearTimeout(searchTimer);
  const seq = ++searchSeq; // an answer on its way is to the text of before
  const clean = q.trim();
  searchFailed.value = false;
  openingAirport.value = openFailed.value = undefined;
  if (clean.length < 2 || mode.value === 'training') {
    remoteAirports.value = [];
    searchingAirports.value = false;
    return;
  }
  searchingAirports.value = true;
  searchTimer = setTimeout(async () => {
    const hits = await searchWorldAirports(clean);
    if (seq !== searchSeq) return;
    remoteAirports.value = hits ?? [];
    searchFailed.value = !hits;
    searchingAirports.value = false;
  }, 250);
});
onBeforeUnmount(() => {
  clearTimeout(searchTimer);
  searchSeq++;
  disposeTurntable();
});
const openedAssist = isAssistLevel(props.initial.assist) ? props.initial.assist : DEFAULT_ASSIST;
const assist = ref<AssistLevel>(openedAssist);
const savedTutorial = findTutorial(props.initial.tutorial);
const tutorial = ref<TutorialSpec>(
  (savedTutorial && isTutorialPlayable(savedTutorial) ? savedTutorial : undefined) ?? firstTutorial()!,
);
const trainingAircraft = ref<string | undefined>(
  tutorialAircraft(tutorial.value).some((a) => a.id === props.initial.aircraft)
    ? props.initial.aircraft
    : defaultTutorialAircraft(tutorial.value),
);
const trainingMap = ref<MapId>(
  (props.initial.map && tutorial.value.maps.includes(props.initial.map as MapId)
    ? props.initial.map as MapId
    : defaultTutorialMap(tutorial.value)) ?? (findMap(map.value).id as MapId),
);

const downloading = ref('');
const failedCourse = ref('');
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
const raceTrack = ref<RaceTrack | undefined>(findTrack(props.initial.track ?? '') ?? TRACKS[0]);
// A downloaded race can be removed in the settings, over this menu.
watch(TRACKS, () => { if (raceTrack.value && !TRACKS.includes(raceTrack.value)) raceTrack.value = TRACKS[0]; });
const racers = computed(() => raceTrack.value ? raceAircraft(raceTrack.value) : []);
const raceAircraftId = ref<string | undefined>(
  racers.value.some((a) => a.id === props.initial.aircraft) ? props.initial.aircraft : racers.value[0]?.id,
);
watch(raceTrack, () => {
  if (!racers.value.some((a) => a.id === raceAircraftId.value)) raceAircraftId.value = racers.value[0]?.id;
});
const raceAircraftSpec = computed(() => (raceAircraftId.value ? findAircraft(raceAircraftId.value) : undefined));
const raceFlyable = computed(() => canRace(raceTrack.value?.id, raceAircraftId.value));
const mission = ref<Mission>(findMission(props.initial.track ?? '') ?? MISSIONS[0]);
const missionAircraftList = computed(() => missionAircraft(mission.value));
const missionAircraftId = ref<string | undefined>(
  missionAircraftList.value.some((a) => a.id === props.initial.aircraft)
    ? props.initial.aircraft
    : missionAircraftList.value[0]?.id,
);
watch(mission, () => {
  if (!missionAircraftList.value.some((a) => a.id === missionAircraftId.value)) {
    missionAircraftId.value = missionAircraftList.value[0]?.id;
  }
});
const missionAircraftSpec = computed(() => (missionAircraftId.value ? findAircraft(missionAircraftId.value) : undefined));
const missionFlyable = computed(() => canStartMission(mission.value.id, missionAircraftId.value));
const missionText = (m: Mission) =>
  t.missions[m.id as keyof typeof t.missions] ?? { name: m.id, description: '', objectives: {} };
const trackText = (track: Pick<RaceTrack, 'id'>) =>
  t.raceTracks[track.id as keyof typeof t.raceTracks] ?? { name: track.id, description: '' };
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

const text = (a: AircraftSpec) => t.aircraft[a.id as keyof typeof t.aircraft];
const lessonText = (lesson: TutorialSpec) => t.tutorials[lesson.id as keyof typeof t.tutorials];
const place = (id: string) => {
  const known = t.maps[id as MapId];
  if (known) return known;
  const entry = props.places?.find((p) => p.slug === id);
  if (entry) {
    const code = entry.id.startsWith('airport:') ? entry.id.slice('airport:'.length) : '';
    return { name: entry.name ?? id, description: code };
  }
  const basic = getBasicAirport(id) ?? remoteAirports.value.find((a) => a.slug === id);
  if (basic) {
    const loc = [basic.code, basic.city, basic.country].filter(Boolean).join(' · ');
    return { name: basic.name, description: loc };
  }
  return { name: id, description: '' };
};
const art = (id: string) => MAP_ART[id as MapId] ?? MAP_ART.marshfield;
const inType = computed(() => aircraftIn(aircraft.value.category));
const soon = computed(() => !isFlyable(aircraft.value));
const flyable = computed(() => canFly(aircraft.value.id, mode.value));
const configurable = computed(() => !!aircraft.value.flight); // every flyable one has rates to set
const trackLessons = computed(() => tutorialsIn(tutorial.value.track));
const lessonAircraft = computed(() => tutorialAircraft(tutorial.value));
const lessonMaps = computed(() => tutorialMaps(tutorial.value));
const trainingAircraftSpec = computed(() => (trainingAircraft.value ? findAircraft(trainingAircraft.value) : undefined));
const trainingFlyable = computed(() => canStartTutorial(tutorial.value.id, trainingAircraft.value, trainingMap.value));
const allMaps = computed(() => {
  const known = new Set<string>(MAPS.map((m) => m.id));
  const extra = (props.places ?? [])
    .filter((p) => !known.has(p.slug) && isShown('maps', p.slug))
    .map((p) => ({ id: p.slug, imageryCredit: undefined as string | undefined, terrainCredit: undefined as string | undefined }));
  return [...releasedMaps, ...extra];
});
const placeEntry = (id: string) => props.places?.find((p) => p.slug === id);
const placeCode = (id: string) => {
  const entry = placeEntry(id);
  return entry?.id.startsWith('airport:') ? entry.id.slice('airport:'.length) : undefined;
};
const placeBadge = (id: string) => {
  const entry = placeEntry(id);
  if (!entry) return '';
  if (!entry.shippable) return t.mapOriginDraft;
  if (entry.origin === 'remote') {
    const mb = (entry.bytes / 1e6).toFixed(1);
    if (isKept(entry.slug)) return t.downloads.kept;
    return `${t.mapOriginOnline} · ${mb} MB`;
  }
  return t.mapOriginBundled;
};
const shownMaps = computed(() => {
  if (mode.value === 'training') return lessonMaps.value;
  const searchable = allMaps.value.map((m) => ({
    ...m,
    name: place(m.id).name,
    description: place(m.id).description,
    code: placeCode(m.id),
  }));
  return filterPlaces(searchable, mapQuery.value);
});
const otherAirports = computed(() => {
  if (mode.value === 'training') return [];
  const knownSlugs = new Set(allMaps.value.map((m) => m.id.toLowerCase()));
  const knownCodes = new Set(
    (props.places ?? [])
      .map((p) => (p.id.startsWith('airport:') ? p.id.slice('airport:'.length).toLowerCase() : ''))
      .filter(Boolean),
  );
  return remoteAirports.value.filter(
    (a) => !knownSlugs.has(a.slug.toLowerCase()) && !knownCodes.has(a.code.toLowerCase()),
  );
});
async function pickBasicAirport(slug: string) {
  openFailed.value = undefined;
  openingAirport.value = slug;
  const fetched = await fetchBasicAirport(slug);
  if (openingAirport.value !== slug) return; // another was picked meanwhile, or the search changed
  openingAirport.value = undefined;
  if (screen.value !== 'maps') return;
  if (fetched) pickMap(slug);
  else openFailed.value = slug;
}
const activeMap = computed(() => (mode.value === 'training' ? trainingMap.value : map.value));
const title = computed(() => ({
  mode: t.title, select: t.flightTitle, training: t.trainingTitle, race: t.raceTitle, mission: t.missionTitle, maps: t.chooseMap, starts: t.starts.title,
})[screen.value]);
const back = computed(() => backFrom(screen.value, mode.value));
const credits = computed(() => {
  const list = shownMaps.value.flatMap((m) => [
    m.imageryCredit && t.imageryCredit(m.imageryCredit), m.terrainCredit && t.terrainCredit(m.terrainCredit),
  ]).filter((c): c is string => !!c);
  return [...new Set(list)];
});
const summary = computed(() => (soon.value
  ? t.comingSoon(text(aircraft.value).name)
  : t.readyAt(text(aircraft.value).name, place(map.value).name)));
const trainingSummary = computed(() => (trainingFlyable.value && trainingAircraftSpec.value
  ? t.trainingReady(lessonText(tutorial.value).name, text(trainingAircraftSpec.value).name, place(trainingMap.value).name)
  : t.trainingComingSoon(t.tutorialTracks[tutorial.value.track])));
const raceSummary = computed(() => (raceTrack.value && raceAircraftSpec.value
  ? t.raceReady(trackText(raceTrack.value).name, text(raceAircraftSpec.value).name, place(raceTrack.value.map).name)
  : t.raceNoAircraft));
const missionSummary = computed(() => (missionAircraftSpec.value
  ? t.missionReady(missionText(mission.value).name, text(missionAircraftSpec.value).name, place(mission.value.map).name)
  : t.missionNoAircraft));

function pickType(c: AircraftCategory) {
  if (aircraft.value.category !== c) aircraft.value = firstAircraft(c)!;
}
/** Steps through the type; stays put past its ends. */
const step = (n: number) => { aircraft.value = stepAircraft(aircraft.value.id, n) ?? aircraft.value; };
const peeks = computed(() => (['prev', 'next'] as const)
  .map((side) => ({ side, aircraft: stepAircraft(aircraft.value.id, side === 'prev' ? -1 : 1) }))
  .filter((p): p is { side: 'prev' | 'next'; aircraft: AircraftSpec } => !!p.aircraft));
function formatLessonTime(sec: number) {
  const whole = Math.max(0, Math.round(sec));
  const mins = Math.floor(whole / 60);
  const rem = String(whole % 60).padStart(2, '0');
  return `${mins}:${rem}`;
}

function trackBadge(track: TutorialTrackId) {
  if (!isTrackPlayable(track) || isTrackComingSoon(track)) return { text: t.training.trackSoon, full: false };
  const { completed, total } = trackCompletion(props.progress, track);
  if (total > 0 && completed >= total) return { text: '✓', full: true };
  return { text: `${completed}/${total}`, full: false };
}

function lessonStatus(lesson: TutorialSpec): { text: string; tone: 'soon' | 'done' | 'progress' | 'none' } {
  if (!isTutorialPlayable(lesson)) return { text: t.soon, tone: 'soon' };
  const entry = props.progress?.tutorials[lesson.id];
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
  assist.value = next.assist;
}
function pickTrack(track: TutorialTrackId) {
  const list = tutorialsIn(track);
  const next = list.find((l) => isTutorialPlayable(l) && !isTutorialCompleted(props.progress, l.id))
    ?? firstTutorial(track);
  if (next) pickTutorial(next);
}

// Keyboard & controller-friendly navigation on the training menu screen (Training.dc.html).
function onTrainingKey(e: KeyboardEvent) {
  if (screen.value !== 'training') return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const list = trackLessons.value;
    const idx = list.findIndex((l) => l.id === tutorial.value.id);
    const next = list[Math.max(0, Math.min(list.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) pickTutorial(next);
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && lessonAircraft.value.length > 1) {
    e.preventDefault();
    const list = lessonAircraft.value;
    const idx = list.findIndex((a) => a.id === trainingAircraft.value);
    const next = list[Math.max(0, Math.min(list.length - 1, idx + (e.key === 'ArrowRight' ? 1 : -1)))];
    if (next) trainingAircraft.value = next.id;
  } else if (e.key === 'PageUp' || e.key === 'PageDown') {
    e.preventDefault();
    const idx = TUTORIAL_TRACK_IDS.indexOf(tutorial.value.track);
    const next = TUTORIAL_TRACK_IDS[Math.max(0, Math.min(TUTORIAL_TRACK_IDS.length - 1, idx + (e.key === 'PageDown' ? 1 : -1)))];
    if (next) pickTrack(next);
  }
}
onMounted(() => window.addEventListener('keydown', onTrainingKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onTrainingKey));
function pickMode(m: FlightMode) {
  mode.value = m;
  if (m === 'training') {
    pickTutorial(tutorial.value);
    screen.value = 'training';
  } else if (m === 'race') {
    screen.value = 'race';
  } else if (m === 'mission') {
    screen.value = 'mission';
  } else {
    screen.value = 'select';
  }
}
function pickMap(id: string) {
  if (mode.value === 'training') {
    trainingMap.value = id as MapId;
    screen.value = 'training';
  } else {
    map.value = id;
    screen.value = 'select';
  }
}

const choice = (): FlightChoice => (mode.value === 'race' && raceTrack.value
  ? {
      aircraft: raceAircraftId.value ?? aircraft.value.id,
      mode: 'race',
      map: raceTrack.value.map,
      assist: assist.value,
      track: raceTrack.value.id,
    }
  : mode.value === 'mission'
  ? {
      aircraft: missionAircraftId.value ?? aircraft.value.id,
      mode: 'mission',
      map: mission.value.map,
      assist: assist.value,
      track: mission.value.id,
    }
  : mode.value === 'training'
  ? {
      aircraft: trainingAircraft.value ?? aircraft.value.id,
      mode: 'training',
      map: trainingMap.value,
      assist: assist.value,
      tutorial: tutorial.value.id,
    }
  : { aircraft: aircraft.value.id, mode: mode.value, map: map.value, assist: assist.value, realistic: realistic.value, start: start.value });
/**
 * Only flyable selections are remembered: a coming-soon one couldn't be flown next time either.
 * Over a paused run nothing is kept until Resume or New: Back to <run> cancels the changes.
 */
const changed = () => {
  if (props.closable) return;
  const ok = mode.value === 'race' ? raceFlyable.value
    : mode.value === 'mission' ? missionFlyable.value
    : mode.value === 'training' ? trainingFlyable.value
    : !soon.value;
  if (ok) emit('change', choice());
};
watch([aircraft, mode, map, assist, realistic, pickedStart, tutorial, trainingAircraft, trainingMap, raceTrack, raceAircraftId, mission, missionAircraftId], changed);
/** A level tapped: also the one already chosen, to take it back from the switch. */
function pickLevel(a: AssistLevel) {
  if (a === assist.value) changed();
  else assist.value = a;
}
/**
 * Opened over a paused run (docs/design/README.md, "In flight and the selection screens"): what
 * Resume does with the choice now ('same', 'swap'), or undefined when only New is offered.
 */
const defaultMap = findMap(undefined).id;
const resumeAs = computed(() => {
  if (!props.closable) return undefined;
  if (mode.value === 'freeflight' && realistic.value !== (props.initial.realistic === true)) return undefined;
  // A race is flown in one flight mode: its times are kept by it.
  if (mode.value === 'race' && assist.value !== openedAssist) return undefined;
  const kind = resumeKind(props.initial, choice(), defaultMap);
  return kind === 'same' || (kind === 'swap' && flyable.value) ? kind : undefined;
});
const canResume = computed(() => !!resumeAs.value);
/** Back to flight, lesson, race or mission: by the kind of run paused. */
const backLabel = computed(() => t.backTo[props.initial.mode]);
const flightNote = computed(() => {
  if (!props.closable) return undefined;
  if (resumeAs.value === 'same') return { text: t.runNotes.same[mode.value], lost: false };
  if (resumeAs.value === 'swap') return { text: t.runNotes.swap, lost: false };
  // A lesson, race or mission keeps its aircraft: say so when that is all that changed.
  const onlyAircraft = props.initial.mode !== 'freeflight'
    && resumeKind(props.initial, { ...choice(), aircraft: props.initial.aircraft }, defaultMap) === 'same';
  return { text: [onlyAircraft && t.runNotes.fixed[mode.value], t.runNotes.lost[mode.value]].filter(Boolean).join(' '), lost: true };
});
const flyLabel = computed(() => (props.closable ? t.newRun[mode.value] : t.fly));
function resume() {
  if (resumeAs.value) emit('resume', choice());
}
function fly() {
  const ok = mode.value === 'race' ? raceFlyable.value
    : mode.value === 'mission' ? missionFlyable.value
    : mode.value === 'training' ? trainingFlyable.value
    : flyable.value;
  if (ok) emit('fly', choice());
}

// A swipe across the aircraft's name steps to the next or previous one.
let swipeFrom: number | undefined;
function swipeEnd(e: PointerEvent) {
  const d = e.clientX - (swipeFrom ?? e.clientX);
  swipeFrom = undefined;
  if (Math.abs(d) > 40) step(d < 0 ? 1 : -1);
}

const root = ref<HTMLElement>();
const padNav = ref(false);
watch(() => props.padHints, (on) => { if (on) padNav.value = true; }, { immediate: true });
watch(screen, async () => {
  mapQuery.value = ''; // the maps open on the whole list
  if (!padNav.value) return;
  await nextTick();
  if (root.value) ensureFocus(root.value);
});
function navigate(dx: number, dy: number) {
  padNav.value = true;
  if (root.value) moveFocus(root.value, dx, dy);
}
function confirm() {
  padNav.value = true;
  if (!root.value) return;
  const el = ensureFocus(root.value);
  if (el && el.tagName !== 'INPUT') el.click();
}
/** Back to the whole list of maps; false: nothing was searched. */
function clearSearch(): boolean {
  if (screen.value !== 'maps' || !mapQuery.value) return false;
  mapQuery.value = '';
  return true;
}
function goBack(): boolean {
  if (clearSearch()) return true;
  if (!back.value) return false;
  screen.value = back.value;
  return true;
}
/** Esc or the phone's back button: a screen back, but over a paused run only from the maps; false: back to the run. */
const escape = () => (screen.value === 'maps' || screen.value === 'starts' || !props.closable) && goBack();
defineExpose({ navigate, confirm, goBack, escape });
</script>

<template>
  <div ref="root" class="start" :class="{ 'pad-nav': padNav }" @pointerdown="padNav = false">
    <header class="wide">
      <button v-if="back" class="icon" :aria-label="t.back" :title="t.back" @click="screen = back">‹</button>
      <h1>{{ title }}</h1>
      <span v-if="padHints" class="pad-hints" aria-hidden="true">
        <span class="hint-chip"><kbd>A</kbd> {{ t.padSelect }}</span>
        <span v-if="back || closable" class="hint-chip"><kbd>B</kbd> {{ back ? t.back : backLabel }}</span>
      </span>
      <span v-if="screen !== 'mode'" class="mode">{{ t.modes[mode].name }}</span>
      <template v-if="recordings">
        <button v-if="closable" class="text" :aria-label="t.recording.saveTip" :title="t.recording.saveTip" @click="emit('saveRecording')">
          <span class="long">{{ t.recording.save }}</span><svg class="short" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="6" /></svg>
        </button>
        <button class="icon" :aria-label="t.recording.open" :title="t.recording.open" @click="emit('openRecording')">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M4 2l10 6l-10 6z" /></svg>
        </button>
      </template>
      <button class="text" :aria-label="t.settings" @click="emit('settings')">
        <span class="long">{{ t.settings }}</span><span class="short" aria-hidden="true">⚙︎</span>
      </button>
      <button
        v-if="canFullscreen" class="icon" :aria-pressed="fullscreen" :aria-label="t.fullscreen" :title="t.fullscreen"
        @click="toggleFullscreen"
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M1 5V1h4M11 1h4v4M15 11v4h-4M5 15H1v-4" />
        </svg>
      </button>
      <button v-if="canRotateScreen" class="icon" :aria-label="t.rotateScreen" :title="t.rotateScreen" @click="rotateScreen">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 8h9v13H3zM15 15h6v6h-6M14 3a7 7 0 0 1 7 7M18.4 8L21 10.4L23 7.6" />
        </svg>
      </button>
      <button v-if="closable" class="text back" :aria-label="backLabel" @click="emit('close')">
        <span class="long">{{ backLabel }}</span><span class="short" aria-hidden="true">↩</span>
      </button>
    </header>

    <div v-if="screen === 'mode'" class="modes wide" role="group" :aria-label="t.flightMode">
      <button
        v-for="(m, i) in modes" :key="m" :data-mode="m" :disabled="!AVAILABLE_MODES.includes(m)"
        :aria-pressed="m === mode" @click="pickMode(m)"
      >
        <div class="mode-art-wrap" aria-hidden="true">
          <img class="mode-art" :src="MODE_ART[m]" alt="">
        </div>
        <div class="mode-copy">
          <span class="number">{{ i + 1 }}</span>
          <span class="name">{{ t.modes[m].name }}</span>
          <span class="desc">{{ t.modes[m].description }}</span>
          <span v-if="!AVAILABLE_MODES.includes(m)" class="soon">{{ t.soon }}</span>
        </div>
      </button>
    </div>

    <template v-else-if="screen === 'select'">
      <div class="split wide">
        <section class="pane" :aria-label="t.aircraftLabel">
          <div class="chips" role="group" :aria-label="t.aircraftType">
            <button
              v-for="c in categories" :key="c" :aria-pressed="c === aircraft.category" @click="pickType(c)"
            >{{ t.categories[c] }}</button>
          </div>
          <AircraftPreview :aircraft="aircraft" :name="text(aircraft).name" @loading="(on, a) => emit('loading', on, a)">
            <!-- The aircraft before and after this one in its type, a picture of each. -->
            <button
              v-for="p in peeks" :key="p.side" class="peek" :class="p.side"
              :aria-label="`${p.side === 'prev' ? t.previousAircraft : t.nextAircraft}: ${text(p.aircraft).name}`"
              :title="text(p.aircraft).name" @click="step(p.side === 'prev' ? -1 : 1)"
            >
              <span aria-hidden="true">{{ p.side === 'prev' ? '‹' : '' }} {{ isFlyable(p.aircraft) ? '' : t.soon }} {{ p.side === 'next' ? '›' : '' }}</span>
              <img v-if="p.aircraft.flight?.look.model" :src="`models/${p.aircraft.flight.look.model}-thumb.png`" alt="">
              <span v-else class="peek-name">{{ text(p.aircraft).name }}</span>
            </button>
          </AircraftPreview>
          <div class="picker" @pointerdown="swipeFrom = $event.clientX" @pointerup="swipeEnd">
            <div class="about">
              <h2>{{ text(aircraft).name }}</h2>
              <div class="desc">{{ text(aircraft).description }}</div>
              <div class="dots" aria-hidden="true">
                <span v-for="a in inType" :key="a.id" :class="{ on: a === aircraft }" />
              </div>
            </div>
          </div>
          <div class="stats">
            <span><span class="label">{{ t.span }}</span> <b>{{ t.metres(aircraft.span.toFixed(2)) }}</b></span>
            <span>
              <span class="label">{{ t.weight }}</span> <b>{{ t.kilograms(String(Number(aircraft.mass.toPrecision(2)))) }}</b>
            </span>
          </div>
          <button v-if="configurable" class="text configure" @click="emit('configure', aircraft.id)">
            {{ t.setupOpen(text(aircraft).name) }}
          </button>
        </section>

        <section class="pane settings" :aria-label="t.flightSettings">
          <div class="thumb">
            <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <rect width="160" height="90" :fill="SKY" />
              <path :d="art(map).far" :fill="art(map).farColour" />
              <path :d="art(map).near" :fill="art(map).nearColour" />
              <path :d="art(map).feature" :fill="art(map).featureColour" />
            </svg>
            <div class="caption">
              <div class="about"><h3>{{ place(map).name }}</h3><div class="desc">{{ place(map).description }}</div></div>
              <button class="text" @click="screen = 'maps'">{{ t.changeMap }}</button>
            </div>
          </div>
          <button class="text start-place" @click="screen = 'starts'">{{ t.starts.from(choiceName(start)) }}</button>
          <h3 class="label assists-title">{{ t.assistLabel }}</h3>
          <div class="chips assists" role="group" :aria-label="t.assistLabel">
            <button v-for="a in ASSIST_LEVELS" :key="a" :aria-pressed="a === assist" @click="pickLevel(a)">
              {{ t.assists[a].name }}<span v-if="a === switchLevel" class="badge">{{ t.assistSwitchBadge }}</span>
            </button>
          </div>
          <p class="assist-text">{{ t.assists[assist].description }}</p>
          <p v-if="switchBound" class="note">{{ t.assistSwitchNote }}</p>
          <div class="chips assists" role="group" :aria-label="t.realism">
            <button :aria-pressed="!realistic" @click="realistic = false">{{ t.relaxed }}</button>
            <button :aria-pressed="realistic" @click="realistic = true">{{ t.realistic }}</button>
          </div>
        </section>
      </div>
      <div class="bar wide">
        <span role="status">
          {{ summary }}<span v-if="flightNote" class="flight-note" :class="{ lost: flightNote.lost }">{{ flightNote.text }}</span>
        </span>
        <button v-if="canResume" class="fly" @click="resume">{{ t.inGame.resume }}</button>
        <button class="fly" :class="{ second: canResume }" :disabled="!flyable" @click="fly">{{ flyLabel }}</button>
      </div>
    </template>

    <template v-else-if="screen === 'training'">
      <div class="split wide">
        <section class="pane" :aria-label="t.trainingLessons">
          <div class="chips tracks" role="tablist" :aria-label="t.trainingTrack">
            <button
              v-for="track in TUTORIAL_TRACK_IDS" :key="track" role="tab"
              :aria-selected="track === tutorial.track" :aria-pressed="track === tutorial.track"
              :class="{ muted: !isTrackPlayable(track) }"
              @click="pickTrack(track)"
            >
              <span>{{ t.tutorialTracks[track] }}</span>
              <span class="track-cnt" :class="{ full: trackBadge(track).full }">
                {{ trackBadge(track).text }}
              </span>
            </button>
          </div>
          <div class="lessons" role="list" :aria-label="t.trainingLessons">
            <button
              v-for="(lesson, i) in trackLessons" :key="lesson.id" role="listitem"
              :aria-current="lesson.id === tutorial.id ? 'true' : undefined"
              :aria-pressed="lesson.id === tutorial.id"
              :class="{ muted: !isTutorialPlayable(lesson) }"
              @click="pickTutorial(lesson)"
            >
              <span
                class="lesson-num"
                :class="{
                  done: isTutorialCompleted(progress, lesson.id),
                  partial: !isTutorialCompleted(progress, lesson.id) && lessonStatus(lesson).tone === 'progress',
                }"
                :aria-label="isTutorialCompleted(progress, lesson.id) ? t.lessonCompleted : undefined"
              >
                {{ isTutorialCompleted(progress, lesson.id) ? '✓' : i + 1 }}
              </span>
              <span class="about">
                <h3>{{ lessonText(lesson).name }}</h3>
                <span class="desc ldesc">{{ lessonText(lesson).description }}</span>
              </span>
              <span v-if="lessonStatus(lesson).text" class="lesson-stat" :class="lessonStatus(lesson).tone">
                {{ lessonStatus(lesson).text }}
              </span>
            </button>
          </div>
        </section>

        <section class="pane settings" :aria-label="t.trainingSetup">
          <h3 class="label">{{ t.aircraftLabel }}</h3>
          <template v-if="lessonAircraft.length">
            <div v-if="lessonAircraft.length > 1" class="chips" role="group" :aria-label="t.aircraftLabel">
              <button
                v-for="a in lessonAircraft" :key="a.id" :aria-pressed="a.id === trainingAircraft"
                @click="trainingAircraft = a.id"
              >
                {{ text(a).name }}<span v-if="!isFlyable(a)" class="soon-inline">{{ t.soon }}</span>
              </button>
            </div>
            <h2 v-else-if="trainingAircraftSpec">{{ text(trainingAircraftSpec).name }}</h2>
            <p v-if="trainingAircraftSpec" class="desc">{{ text(trainingAircraftSpec).description }}</p>
            <button
              v-if="trainingAircraftSpec?.flight" class="text configure"
              @click="emit('configure', trainingAircraftSpec.id)"
            >
              {{ t.setupOpen(text(trainingAircraftSpec).name) }}
            </button>
            <AircraftPreview
              v-if="trainingAircraftSpec" :aircraft="trainingAircraftSpec" :name="text(trainingAircraftSpec).name"
              @loading="(on, a) => emit('loading', on, a)"
            />
          </template>
          <p v-else class="desc">{{ t.trainingNoAircraft }}</p>

          <div class="map-row">
            <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <rect width="160" height="90" :fill="SKY" />
              <path :d="art(trainingMap).far" :fill="art(trainingMap).farColour" />
              <path :d="art(trainingMap).near" :fill="art(trainingMap).nearColour" />
              <path :d="art(trainingMap).feature" :fill="art(trainingMap).featureColour" />
            </svg>
            <div class="about"><h3>{{ place(trainingMap).name }}</h3></div>
            <button v-if="lessonMaps.length > 1" class="text" @click="screen = 'maps'">{{ t.changeMap }}</button>
          </div>

          <p v-if="tutorial.assist === 'acro'" class="note">{{ t.training.acroNote }}</p>
        </section>
      </div>
      <div class="bar wide">
        <span role="status">
          {{ trainingSummary }}<span v-if="flightNote" class="flight-note" :class="{ lost: flightNote.lost }">{{ flightNote.text }}</span>
        </span>
        <button v-if="canResume" class="fly" @click="resume">{{ t.inGame.resume }}</button>
        <button class="fly" :class="{ second: canResume }" :disabled="!trainingFlyable" @click="fly">
          {{ trainingFlyable ? flyLabel : t.soon }}
        </button>
      </div>
    </template>

    <template v-else-if="screen === 'race'">
      <div class="split wide">
        <section class="pane" :aria-label="t.raceTracksLabel">
          <div class="lessons" role="list" :aria-label="t.raceTracksLabel">
            <button
              v-for="(track, i) in TRACKS" :key="track.id" role="listitem"
              :aria-current="track.id === raceTrack?.id ? 'true' : undefined" :aria-pressed="track.id === raceTrack?.id"
              @click="raceTrack = track"
            >
              <span class="lesson-num">{{ i + 1 }}</span>
              <span class="about">
                <h3>{{ trackText(track).name }}</h3>
                <span class="desc ldesc">{{ trackText(track).description }}</span>
                <span class="desc ldesc">{{ place(track.map).name }} · {{ trackMeta(track) }}</span>
              </span>
            </button>
            <button v-for="file in optionalCourses" :key="file.key" role="listitem"
              :title="t.courseDownloadTip" :disabled="!!downloading" @click="downloadCourse(file)">
              <span class="about" :title="t.courseDownloadTip">
                <h3 :title="t.courseDownloadTip">{{ trackText({ id: file.key.slice(5) }).name }}</h3>
                <span class="desc ldesc" :title="t.courseDownloadTip">{{ downloading === file.key ? t.courseLoading : failedCourse === file.key ? t.courseRetry : t.courseDownload(Math.ceil(downloadBytes(file) / 1024)) }}</span>
              </span>
            </button>
            <p v-if="!TRACKS.length && !optionalCourses.length" :title="t.courseDownloadTip">{{ t.noCourses }}</p>
          </div>
        </section>

        <section class="pane settings" :aria-label="t.raceSetup">
          <h3 class="label">{{ t.aircraftLabel }}</h3>
          <template v-if="racers.length">
            <div class="chips" role="group" :aria-label="t.aircraftLabel">
              <button v-for="a in racers" :key="a.id" :aria-pressed="a.id === raceAircraftId" @click="raceAircraftId = a.id">
                {{ text(a).name }}
              </button>
            </div>
            <p v-if="raceAircraftSpec" class="desc">{{ text(raceAircraftSpec).description }}</p>
            <button v-if="raceAircraftSpec?.flight" class="text configure" @click="emit('configure', raceAircraftSpec.id)">
              {{ t.setupOpen(text(raceAircraftSpec).name) }}
            </button>
            <AircraftPreview
              v-if="raceAircraftSpec" :aircraft="raceAircraftSpec" :name="text(raceAircraftSpec).name"
              @loading="(on, a) => emit('loading', on, a)"
            />
          </template>
          <p v-else class="desc">{{ t.raceNoAircraft }}</p>

          <h3 class="label assists-title">{{ t.assistLabel }}</h3>
          <div class="chips assists" role="group" :aria-label="t.assistLabel">
            <button v-for="a in ASSIST_LEVELS" :key="a" :aria-pressed="a === assist" @click="pickLevel(a)">
              {{ t.assists[a].name }}<span v-if="a === switchLevel" class="badge">{{ t.assistSwitchBadge }}</span>
            </button>
          </div>
          <p class="assist-text">{{ t.assists[assist].description }}</p>

          <div v-if="raceTrack" class="map-row">
            <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <rect width="160" height="90" :fill="SKY" />
              <path :d="art(raceTrack.map).far" :fill="art(raceTrack.map).farColour" />
              <path :d="art(raceTrack.map).near" :fill="art(raceTrack.map).nearColour" />
              <path :d="art(raceTrack.map).feature" :fill="art(raceTrack.map).featureColour" />
            </svg>
            <div class="about"><h3>{{ place(raceTrack.map).name }}</h3></div>
          </div>
        </section>
      </div>
      <div class="bar wide">
        <span role="status">
          {{ raceSummary }}<span v-if="flightNote" class="flight-note" :class="{ lost: flightNote.lost }">{{ flightNote.text }}</span>
        </span>
        <button v-if="canResume" class="fly" @click="resume">{{ t.inGame.resume }}</button>
        <button class="fly" :class="{ second: canResume }" :disabled="!raceFlyable" @click="fly">{{ flyLabel }}</button>
      </div>
    </template>

    <template v-else-if="screen === 'mission'">
      <div class="split wide">
        <section class="pane" :aria-label="t.missionListLabel">
          <div class="lessons" role="list" :aria-label="t.missionListLabel">
            <button
              v-for="(m, i) in MISSIONS" :key="m.id" role="listitem"
              :aria-current="m.id === mission.id ? 'true' : undefined" :aria-pressed="m.id === mission.id"
              @click="mission = m"
            >
              <span class="lesson-num">{{ i + 1 }}</span>
              <span class="about">
                <h3>{{ missionText(m).name }}</h3>
                <span class="desc ldesc">{{ missionText(m).description }}</span>
                <span class="desc ldesc">
                  {{ place(m.map).name }}<template v-if="m.engineFailure"> · {{ t.mission.engineOutTag }}</template>
                </span>
              </span>
            </button>
          </div>
        </section>

        <section class="pane settings" :aria-label="t.missionSetup">
          <h3 class="label">{{ t.aircraftLabel }}</h3>
          <template v-if="missionAircraftList.length">
            <div class="chips" role="group" :aria-label="t.aircraftLabel">
              <button
                v-for="a in missionAircraftList" :key="a.id" :aria-pressed="a.id === missionAircraftId"
                @click="missionAircraftId = a.id"
              >
                {{ text(a).name }}
              </button>
            </div>
            <p v-if="missionAircraftSpec" class="desc">{{ text(missionAircraftSpec).description }}</p>
            <button v-if="missionAircraftSpec?.flight" class="text configure" @click="emit('configure', missionAircraftSpec.id)">
              {{ t.setupOpen(text(missionAircraftSpec).name) }}
            </button>
            <AircraftPreview
              v-if="missionAircraftSpec" :aircraft="missionAircraftSpec" :name="text(missionAircraftSpec).name"
              @loading="(on, a) => emit('loading', on, a)"
            />
          </template>
          <p v-else class="desc">{{ t.missionNoAircraft }}</p>

          <h3 class="label assists-title">{{ t.assistLabel }}</h3>
          <div class="chips assists" role="group" :aria-label="t.assistLabel">
            <button v-for="a in ASSIST_LEVELS" :key="a" :aria-pressed="a === assist" @click="pickLevel(a)">
              {{ t.assists[a].name }}<span v-if="a === switchLevel" class="badge">{{ t.assistSwitchBadge }}</span>
            </button>
          </div>
          <p class="assist-text">{{ t.assists[assist].description }}</p>

          <div class="map-row">
            <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <rect width="160" height="90" :fill="SKY" />
              <path :d="art(mission.map).far" :fill="art(mission.map).farColour" />
              <path :d="art(mission.map).near" :fill="art(mission.map).nearColour" />
              <path :d="art(mission.map).feature" :fill="art(mission.map).featureColour" />
            </svg>
            <div class="about"><h3>{{ place(mission.map).name }}</h3></div>
          </div>
        </section>
      </div>
      <div class="bar wide">
        <span role="status">
          {{ missionSummary }}<span v-if="flightNote" class="flight-note" :class="{ lost: flightNote.lost }">{{ flightNote.text }}</span>
        </span>
        <button v-if="canResume" class="fly" @click="resume">{{ t.inGame.resume }}</button>
        <button class="fly" :class="{ second: canResume }" :disabled="!missionFlyable" @click="fly">{{ flyLabel }}</button>
      </div>
    </template>

    <StartPicker
      v-else-if="screen === 'starts'" :model-value="start" :map="map" :kind="startKindOf(aircraft)" :places="places ?? []"
      @update:model-value="pickedStart = $event" @done="screen = 'select'"
    />

    <div v-else class="maps-wrap wide">
      <div v-if="mode !== 'training'" class="map-search">
        <input
          v-model="mapQuery"
          type="search"
          :placeholder="t.mapSearchPlaceholder"
          :aria-label="t.mapSearchPlaceholder"
        >
        <button v-if="mapQuery" class="text" @click="clearSearch">{{ t.mapSearchClear }}</button>
      </div>
      <div class="maps" role="group" :aria-label="t.mapLabel">
        <button v-for="m in shownMaps" :key="m.id" :aria-pressed="m.id === activeMap" @click="pickMap(m.id)">
          <svg viewBox="0 0 160 90" aria-hidden="true">
            <rect width="160" height="90" :fill="SKY" />
            <path :d="art(m.id).far" :fill="art(m.id).farColour" />
            <path :d="art(m.id).near" :fill="art(m.id).nearColour" />
            <path :d="art(m.id).feature" :fill="art(m.id).featureColour" />
          </svg>
          <span class="caption">
            <b>{{ place(m.id).name }}<span v-if="placeBadge(m.id)" class="place-tag">{{ placeBadge(m.id) }}</span></b>
            <span class="desc">{{ place(m.id).description }}</span>
          </span>
        </button>
        <p v-if="!shownMaps.length && !otherAirports.length && !searchingAirports && !searchFailed" class="no-maps">{{ t.mapNoMatches }}</p>
        <p v-if="searchingAirports" class="no-maps">{{ t.mapSearching }}</p>
        <p v-if="searchFailed" class="no-maps">{{ t.mapSearchFailed }}</p>
        <template v-if="otherAirports.length">
          <h3 class="other-hd">{{ t.mapOtherAirports }}</h3>
          <button
            v-for="a in otherAirports"
            :key="a.slug"
            :aria-pressed="a.slug === activeMap"
            :aria-busy="a.slug === openingAirport"
            @click="pickBasicAirport(a.slug)"
          >
            <svg viewBox="0 0 160 90" aria-hidden="true">
              <rect width="160" height="90" :fill="SKY" />
              <path :d="art('marshfield').far" :fill="art('marshfield').farColour" />
              <path :d="art('marshfield').near" :fill="art('marshfield').nearColour" />
              <path :d="art('marshfield').feature" :fill="art('marshfield').featureColour" />
            </svg>
            <span class="caption">
              <b>{{ a.name }}<span class="place-tag basic">{{ t.mapOriginBasic }}</span></b>
              <span v-if="a.slug === openFailed" class="desc">{{ t.mapOpenFailed }}</span>
              <span v-else class="desc">{{ [a.code, a.city, a.country, a.runways ? t.mapRunwayCount(a.runways) : ''].filter(Boolean).join(' · ') }}</span>
            </span>
          </button>
        </template>
        <p class="credits"><template v-for="c in credits" :key="c">{{ c }}<br></template><MapDataCredit :full="!!PLACES_BASE_URL" /></p>
      </div>
    </div>
    <p v-if="screen === 'mode'" class="credits first wide"><MapDataCredit /></p>
  </div>
</template>

<style scoped>
/* Container queries: the layout follows the menu's own shape (portrait, short landscape). */
.start {
  position: fixed; inset: 0; z-index: 5; display: flex; flex-direction: column; container-type: size;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  background: #0d141c; color: #eef3f7; font: 15px/1.4 Barlow, system-ui, sans-serif;
}
.wide { width: 100%; max-width: 1600px; margin-inline: auto; box-sizing: border-box; }
h1, h2, h3, .number, .name, .fly, .maps b {
  margin: 0; font-family: 'Barlow Condensed', Barlow, system-ui, sans-serif; font-weight: 700;
}
button {
  font: inherit; color: inherit; cursor: pointer; min-height: 44px;
  border: 1px solid #2c3d4e; background: #17222e; border-radius: 10px;
}
button:disabled { opacity: 0.45; cursor: default; }
button:focus-visible, .pad-nav button:focus, .pad-nav input:focus {
  outline: 3px solid #6fd0ff; outline-offset: 2px;
}
.pad-hints { display: flex; align-items: center; gap: 10px; font-size: 13px; color: #a9bac9; white-space: nowrap; }
.hint-chip { display: inline-flex; align-items: center; gap: 5px; }
.hint-chip kbd {
  display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; padding: 0 6px;
  border-radius: 99px; border: 1px solid #4d6780; background: #1a2736; color: #eef3f7;
  font: 700 12px/1 system-ui, sans-serif;
}
.icon { width: 44px; font-size: 22px; flex: none; }
.text { padding: 0 14px; font-weight: 600; }
.desc { font-size: 13px; color: #a9bac9; }
.label { color: #a9bac9; }
p { margin: 0; font-size: 14px; }
.note { font-size: 13px; color: #6fd0ff; }

header {
  display: flex; align-items: center; gap: 8px; min-height: 60px; padding: 8px 16px; border-bottom: 1px solid #223140;
}
h1 { flex: 1; min-width: 0; font-size: 24px; }
.mode {
  padding: 5px 10px; border-radius: 99px; white-space: nowrap;
  background: #ff8a3d; color: #1a0d02; font-size: 13px; font-weight: 600;
}

.modes {
  flex: 1; min-height: 0; overflow: auto; padding: 20px;
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(2, minmax(0, 1fr)); gap: 16px;
}
.modes button {
  position: relative; overflow: hidden; display: flex; flex-direction: column;
  justify-content: flex-end; align-items: flex-start; padding: 22px 24px; text-align: left;
  background: #0d141c; border-radius: 14px;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}
.modes button:not(:disabled):hover {
  border-color: #38bdf8; box-shadow: 0 12px 30px #02081299;
}
.modes button:not(:disabled):hover .mode-art { transform: scale(1.04); }
.modes button[aria-pressed='true'] { border-color: #ff8a3d; border-width: 2px; }
.mode-art-wrap {
  position: absolute; inset: 0; pointer-events: none; overflow: hidden;
}
.mode-art-wrap::after {
  content: ''; position: absolute; inset: 0;
  background: linear-gradient(to top, #090f1df2 0%, #090f1dcc 32%, #090f1d38 64%, #090f1d14 100%);
}
.mode-art {
  width: 100%; height: 100%; object-fit: cover; object-position: 56% 42%; display: block;
  transition: transform 0.28s ease;
}
.mode-copy {
  position: relative; z-index: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 3px;
  max-width: 85%;
}
.number { font-size: 32px; line-height: 1; color: #ff8a3d; text-shadow: 0 2px 10px #090f1d; }
.modes .name { font-size: 32px; line-height: 1.05; text-shadow: 0 2px 12px #090f1d; }
.modes .desc { font-size: 15px; color: #cbd5e1; text-shadow: 0 1px 8px #090f1d; }
.soon { font-size: 13px; font-weight: 600; }
@media (prefers-reduced-motion: reduce) {
  .modes button, .mode-art { transition: none; }
  .modes button:not(:disabled):hover .mode-art { transform: none; }
}

.split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.pane {
  min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 12px; padding: 16px; box-sizing: border-box;
}
.settings { background: #111b25; }
.chips { display: flex; gap: 8px; }
.chips button { flex: 1; font-weight: 600; }
.tracks { overflow-x: auto; flex: none; padding-bottom: 2px; }
.tracks button {
  flex: 1 0 auto; display: flex; align-items: center; justify-content: center; gap: 8px;
  padding: 0 12px; white-space: nowrap;
}
.tracks button.muted { opacity: 0.65; }
.track-cnt {
  font-size: 12px; padding: 1px 7px; border-radius: 99px; background: #243444; color: #c3d0db;
}
.tracks [aria-pressed='true'] .track-cnt { background: #d5dde4; color: #0d141c; }
.track-cnt.full, .tracks [aria-pressed='true'] .track-cnt.full { background: #3ecf8e; color: #06130d; }
.lessons { display: flex; flex-direction: column; gap: 8px; }
.lessons button {
  display: flex; align-items: center; gap: 12px; min-height: 64px; padding: 10px 14px;
  border-radius: 12px; text-align: left; width: 100%;
}
.lessons button.muted { opacity: 0.55; }
.lessons [aria-pressed='true'] { border-color: #ff8a3d; background: #1b2c3d; }
.lesson-num {
  flex: none; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center;
  border: 2px solid transparent; font: 700 20px 'Barlow Condensed', Barlow, sans-serif; color: #ff8a3d;
}
.lesson-num.done { background: #3ecf8e; color: #06130d; }
.lesson-num.partial { border-color: #ff8a3d; }
.lesson-stat {
  flex: none; font-size: 12px; font-weight: 600; padding: 2px 8px; border-radius: 99px; white-space: nowrap;
}
.lesson-stat.done { background: #3ecf8e22; color: #8be3a1; }
.lesson-stat.progress { background: #ff8a3d33; color: #ffb178; }
.lesson-stat.soon { background: #243444; color: #c3d0db; }
.lessons h3 { font-size: 19px; }
.lessons .desc { display: block; }
.soon-inline { margin-left: 6px; font-size: 11px; opacity: 0.75; }
.map-row {
  display: flex; align-items: center; gap: 12px; border-radius: 12px; background: #17222e; overflow: hidden; flex: none;
}
.map-row svg { width: 96px; height: 54px; flex: none; display: block; }
.map-row h3 { font-size: 20px; padding: 6px 0; }
.map-row button { margin-right: 8px; }
.assists { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.chips [aria-pressed='true'] { background: #eef3f7; color: #0d141c; }
.badge { margin-left: 6px; padding: 1px 6px; border-radius: 6px; background: #6fd0ff33; color: #2a8cc0; font-size: 11px; }
.picker { display: flex; align-items: center; gap: 8px; touch-action: pan-y; user-select: none; }
.about { flex: 1; min-width: 0; }
.picker .about { text-align: center; }
h2 { font-size: 28px; }
.dots { display: flex; justify-content: center; gap: 6px; margin-top: 6px; }
.dots span { width: 6px; height: 6px; border-radius: 3px; background: #3a4d60; }
.dots .on { width: 20px; background: #ff8a3d; }
.stats { display: flex; justify-content: center; gap: 24px; font-size: 14px; }
.configure { align-self: center; }
/* The aircraft either side, at the edges of the turntable. */
.stage .peek {
  position: absolute; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; align-items: center;
  gap: 2px; width: 72px; min-height: 60px; padding: 4px; font-size: 12px; background: #0d141c99;
}
.peek.prev { left: 6px; }
.peek.next { right: 6px; }
.peek img { display: block; width: 64px; height: 42px; object-fit: contain; opacity: 0.85; }
.peek-name { font-size: 11px; line-height: 1.2; color: #a9bac9; }

.thumb { position: relative; flex: 1 0 150px; border-radius: 14px; overflow: hidden; }
.thumb svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.thumb .caption {
  position: absolute; left: 0; right: 0; bottom: 0; display: flex; align-items: center; gap: 12px;
  padding: 10px 12px; background: #080d13d1;
}
.thumb h3 { font-size: 22px; }
.thumb .desc { color: #c3d0db; }
h3.label { font-size: 17px; }

.bar {
  display: flex; align-items: center; justify-content: flex-end; gap: 16px; padding: 10px 16px; border-top: 1px solid #223140;
  anchor-name: --start-bar; /* BugReport.vue: its notice stands on the bar */
}
.bar [role='status'] { flex: 1; font-size: 14px; color: #a9bac9; }
.fly { min-height: 56px; padding: 0 48px; border-color: #ff8a3d; background: #ff8a3d; color: #1a0d02; font-size: 24px; }
/* Beside Resume, New flight is the second choice. */
.fly.second { border-color: #2c3d4e; background: #17222e; color: #eef3f7; }
.flight-note { display: block; font-size: 12px; color: #6fd0ff; }
.flight-note.lost { color: #ffb36b; }
.back { border-color: #6fd0ff; color: #6fd0ff; white-space: nowrap; }

.maps-wrap {
  flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
}
.map-search {
  display: flex; gap: 8px; padding: 12px 16px 0;
}
.map-search button { flex: none; }
.map-search input {
  flex: 1; min-width: 0; max-width: 420px; padding: 10px 14px; border-radius: 10px;
  border: 1px solid #2c3d4e; background: #17222e; color: #eef3f7; font: inherit;
  box-sizing: border-box;
}
.map-search input::-webkit-search-cancel-button { display: none; } /* the button beside it, which phones have too */
.map-search input:focus {
  outline: 2px solid #6fd0ff; border-color: #6fd0ff;
}
.place-tag {
  margin-left: 8px; padding: 1px 6px; border-radius: 6px; vertical-align: 1px;
  background: #6fd0ff26; color: #8ad8ff; font: 600 11px/1.4 Barlow, system-ui, sans-serif;
}
.place-tag.basic {
  background: #ffffff1a; color: #c7d4e0;
}
.other-hd {
  grid-column: 1 / -1; margin: 10px 0 0; font-size: 15px; opacity: 0.8; letter-spacing: 0.03em;
  text-transform: uppercase;
}
.no-maps {
  grid-column: 1 / -1; margin: 12px 0; opacity: 0.7;
}
.maps {
  flex: 1; min-height: 0; overflow: auto; padding: 16px; align-content: start;
  /* As high as each card needs: rows that may shrink cut off the names when one column is too long. */
  display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); grid-auto-rows: max-content; gap: 16px;
}
.maps button { padding: 0; overflow: hidden; text-align: left; border: 3px solid #2c3d4e; }
.maps [aria-pressed='true'] { border-color: #ff8a3d; }
.maps svg { display: block; width: 100%; }
.maps .caption { display: block; padding: 10px 12px; }
.maps b { display: block; font-size: 22px; }
.credits { grid-column: 1 / -1; font-size: 12px; line-height: 1.5; color: #a9bac9; }
.credits.first { margin: 0; padding: 0 16px 10px; text-align: center; }

.short { display: none; }

@container (orientation: portrait) {
  .split { display: block; overflow: auto; }
  .pane { overflow: visible; }
  .stage { flex: none; height: 250px; }
  .thumb { flex: none; height: 180px; }
  .assists { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  /* Rows never shorter than their cards: the page scrolls instead of the cards spilling over. */
  .modes { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-auto-rows: minmax(min-content, 1fr); gap: 12px; padding: 14px; }
  .modes button { justify-content: center; padding: 16px 18px; }
  .mode-art { object-position: 68% 46%; }
  .mode-art-wrap::after {
    background: linear-gradient(90deg, #090f1df2 0%, #090f1dd9 40%, #090f1d45 72%, #090f1d14 100%);
  }
  .mode-copy { max-width: 62%; }
}
@container (orientation: landscape) and (max-height: 500px) {
  .pane { padding: 8px; gap: 6px; }
  .stage { flex: 1 0 110px; }
  .thumb { flex: 1 0 120px; }
  .assists { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .modes { grid-template-columns: repeat(4, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); padding: 10px; gap: 10px; }
  .modes button { padding: 12px; }
  .mode-art { object-position: 58% 36%; }
  .mode-copy { max-width: 100%; }
  .number { font-size: 22px; }
  .modes .name { font-size: 22px; }
  .modes .desc { font-size: 12px; }
}
/* Narrow phones: the header keeps only its icons. */
@container (orientation: portrait) and (max-width: 500px) {
  .mode, .long { display: none; }
  .short { display: inline; }
}
/* Phones: a slim header and bar, leaving the room to the content. */
@container ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  header { min-height: 40px; padding: 2px 8px; }
  h1 { font-size: 17px; }
  .start header button { position: relative; min-height: 32px; height: 32px; min-width: 32px; width: auto; padding: 0 8px; font-size: 14px; }
  .start header button::after { content: ''; position: absolute; inset: -5px -3px; } /* a bigger target to tap */
  .bar { padding: 3px 8px; gap: 8px; }
  .bar [role='status'] { font-size: 12px; }
  /* Still a big target: the one button every visit ends on. */
  .fly { min-height: 46px; padding: 0 36px; font-size: 22px; }
}
/* Small phones: smaller type, and the headings and texts that can go do. */
@container ((orientation: portrait) and (max-width: 380px)) or ((orientation: landscape) and (max-height: 340px)) {
  .assists-title, .thumb .desc, .ldesc { display: none; }
  .settings .stage { display: none; }
  .map-row svg { width: 64px; height: 36px; }
  .pane { padding: 6px 8px; gap: 5px; }
  .pane button { min-height: 32px; font-size: 13px; }
  h2 { font-size: 20px; }
  .thumb h3 { font-size: 17px; }
  .picker .desc, .assist-text, .stats { font-size: 12px; line-height: 1.3; }
  .note { font-size: 11px; line-height: 1.3; }
  .assists { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
  .modes { gap: 8px; padding: 8px; }
  .number { font-size: 20px; }
  .modes .name { font-size: 20px; }
  .modes .desc { font-size: 12px; }
}
@container (orientation: portrait) and (max-width: 380px) {
  .stage { flex: none; height: 180px; }
  .thumb { height: 120px; }
  .modes button { padding: 10px 14px; }
  .mode-copy { max-width: 66%; }
}
@container (orientation: landscape) and (max-height: 340px) {
  .picker .desc, .note, .stage :deep(.drag) { display: none; }
  .stage { flex: 1 0 78px; }
  .thumb { flex: 1 0 70px; }
  .pane button { min-height: 28px; }
  .stage .peek { width: 60px; min-height: 48px; }
  .peek img { width: 48px; height: 32px; }
  .modes button { padding: 8px; }
}
</style>
