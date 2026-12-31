<script setup lang="ts">
import { bugOpen } from './platform/bugReport';
import {  FRAME_RATE } from './platform/devFeatures';
import { inAndroidApp, readHeat, type Heat } from './platform/androidApp';
import { reportAsyncError } from './platform/errors';

import {
  computed, defineAsyncComponent, nextTick, onBeforeUnmount, onErrorCaptured, onMounted, ref, watch, watchEffect,
} from 'vue';
import { checklistFor } from '@f-light/core/checklists';
import { realismOf, selectRealism } from '@f-light/core/profile';
import { ComponentAirplane } from '@f-light/core/airplane';
import { Helicopter } from '@f-light/core/helicopter';
import { windIn } from '@f-light/core/wind';
import { touch as newTouch } from '@f-light/core/world';
import { DigitalSticks, NEUTRAL } from '@f-light/core/input';
import { rotate, setVec, type Quat, type Vec3 } from '@f-light/core/math';
import type {   KeySwitch } from '@f-light/core/keys';
import {
  AIRCRAFT, createFlightModel, findAircraft, hasFlaps, isFlyable, type AircraftSpec, type AirplaneLook,
  openingViewOf, startViewOf, viewsOf,
} from '@f-light/core/aircraft';
import { pilotOnGround, type FieldMap, type MapAnchor } from '@f-light/core/map';
import { flyingStart } from '@f-light/core/flyingStart';
import { heightFrom, chosenStart, onWater, startKindOf, usualStart } from '@f-light/core/starts';
import { terrainReach } from '@f-light/core/terrain';
import { findMap } from '@f-light/core/maps';
import { isShown } from '@f-light/core/release';
import {  FlightSession } from '@f-light/core/session';
import { findTrack } from './platform/courseContent';
import { findMission } from '@f-light/core/mission/missions';
import {  withEngineOut } from '@f-light/core/mission/runner';
import { ghostPose } from '@f-light/core/race/recording';
import { gateMiddle } from '@f-light/core/gates';
import { finiteState, stallWarning, type AircraftState } from '@f-light/core/flightModel';
import { ASSIST_LEVELS, DEFAULT_ASSIST, isAssistLevel, type AssistLevel } from '@f-light/core/assist';
import { defaultProfile, type Profile } from '@f-light/core/profile';
import type { PowerNow } from '@f-light/core/power';
import { syncAchievements } from '@f-light/core/gameAccount';
import { findLesson } from '@f-light/core/lessons';
import { findTutorial } from '@f-light/core/tutorials';
import { applySetup, withSetup, type AircraftSetup } from '@f-light/core/setup';
import {
    presetOf, withPreset, type GraphicsSettings,
} from '@f-light/core/settings';
import { syncingProfileStore } from './platform/syncProfileStore';
import { ACCOUNTS, fetchSession, type AccountUser } from './platform/account';
import { hearSignIns } from './platform/appSignIn';
import { localGameAccount } from './platform/gameAccount';
import { createControlCalls, type ControlCall } from './input/controlCalls';
import { buzz, type Buzz } from './input/haptics';
import { createKeyboard, FLAP_NOTCHES } from './input/keyboard';
import { createMouse } from './input/mouse';
import Checklist from './ui/Checklist.vue';
import { createInputs } from './input/sources';
import { createTouchSticks } from './input/touch';
import {  guessPreset, prefersTouch } from './platform/device';
import { reportError, setTelemetryEnabled, track } from './platform/telemetry';
import { crashCrumb, describeError } from './platform/errors';
import { debug } from './platform/debug';
import { ControlWatch } from '@f-light/core/controlWatch';
import { loadFlightCode } from './render/flightCode';
import { nextView, startRenderer, VIEWS, type Renderer, type ScreenPoint, type ShaderFailure, type View } from './render/scene';
import { treeShape } from '@f-light/core/trees';
import {  loadTreeFile } from './render/field';
import { endAhead, loadAhead } from './platform/mapAhead';
import { catalogFor, getBasicAirport, NoPlace, placeNameOf, placesAway } from './platform/places';
import { i18n, setLanguage, t } from './i18n';
import ControllerDialog from './ui/ControllerDialog.vue';
import ControllerConnect from './ui/ControllerConnect.vue';
import ControllerStatus from './ui/ControllerStatus.vue';
import ControlsCard from './ui/ControlsCard.vue';
import Live from './ui/Live.vue';
import Osd from './ui/osd/Osd.vue';
import DebugPanel from './ui/DebugPanel.vue';
import SettingsScreen, { type SettingsTab } from './ui/SettingsScreen.vue';
import StartMenu, { type FlightChoice } from './ui/StartMenu.vue';
import WelcomeScreen from './ui/WelcomeScreen.vue';
import AircraftSetupScreen from './ui/AircraftSetup.vue';
import { FastForwardSticks } from '@f-light/core/fastForward';
import { controls, radioScreen, status, updateStatus } from './ui/live';
import { inputLabel } from './ui/inputLabel';
import {   keyLabel } from './ui/keyHints';
import ViewButton from './ui/ViewButton.vue';
import InGameMenu from './ui/InGameMenu.vue';
import { createSound } from './audio/sound';
import { benchStore } from './dev/benchProfile';
import { createHitches } from './dev/hitches';
import { createSpeedCheck } from './dev/speedCheck';
import { soundLevels } from '@f-light/core/sound';
import FlightReplay from './ui/FlightReplay.vue';
import OnScreenSticks from './ui/OnScreenSticks.vue';
import TrainingHud from './ui/TrainingHud.vue';
import {   type TrainingInputKind } from './ui/trainingCopy';
import TrainingSummary from './ui/TrainingSummary.vue';
import RaceHud from './ui/RaceHud.vue';
import BuildTag from './ui/BuildTag.vue';
import RaceSummary from './ui/RaceSummary.vue';
import UsageBar from './ui/UsageBar.vue';
import VrChoice from './ui/VrChoice.vue';
import MissionHud from './ui/MissionHud.vue';
import MissionSummary from './ui/MissionSummary.vue';
import { guardBackButton, pressEscape } from './platform/backButton';
import { onBackground } from './platform/background';
import { keepSaves } from './platform/storage';
import { keepScreenOn } from './platform/wakeLock';
import {  fullLandscape, onFullscreenLeft } from './ui/fullscreen';
import EyeViews from './ui/EyeViews.vue';
import GogglesBell from './ui/GogglesBell.vue';
import { useControllers } from './app/useControllers';
import { useDownloadReports } from './app/useDownloadReports';
import { SETTLE_SECONDS, START_SECONDS, useFrameTelemetry } from './app/useFrameTelemetry';
import { useMission } from './app/useMission';
import { usePadMenuNav } from './app/usePadMenuNav';
import { usePoiPreview } from './app/usePoiPreview';
import { useProfileSettings } from './app/useProfileSettings';
import { RACER, useRace } from './app/useRace';
import { useRecordings } from './app/useRecordings';
import { useTraining } from './app/useTraining';
import { useUsageReports } from './app/useUsageReports';
import { useViewControls } from './app/useViewControls';
import { useVrSession } from './app/useVrSession';
import { covered as menuCovered } from './ui/turntable';

/** The aircraft was put somewhere (any reset): a race must not count gates across the jump. */
let movedByReset = false;
// The game rules live in core (session.ts); this file only shows them and feeds them input.
const session = new FlightSession(findMap(undefined), createFlightModel(findAircraft('cadet')!.flight!), () => {
  inputs.reset();
  movedByReset = true;
});

const canvas = ref<HTMLCanvasElement>();
const canvasKey = ref(0); // a new canvas for a new renderer: WebGL fixes MSAA per canvas
const view = ref<View>('ground');
/** Fast forward: the flight runs this many times faster (button, key or controller). */
const SPEEDS = [1, 2, 4];
const speed = ref(1);
const fastSticks = new FastForwardSticks();
const nextSpeed = () => { speed.value = SPEEDS[(SPEEDS.indexOf(speed.value) + 1) % SPEEDS.length]; };
/**
 * The view drawn: from the cockpit or on board, a crash is watched from behind (chase) until
 * the reset; the chosen view comes back after it.
 */
const shownView = (): View => (session.aircraft.state.crashed && (view.value === 'cockpit' || view.value === 'onboard') ? 'chase' : view.value);
// From the ground view the aircraft must stay in sight: a smaller flying area.
watch(view, (v) => { session.standing = v === 'ground'; }, { immediate: true });
const profile = ref<Profile>(defaultProfile());
const settingsOpen = ref(false); // pauses the simulation while open
const controlsOpen = ref(false); // what each control does, looked up in flight: it pauses too
const settingsTab = ref<SettingsTab>('general');
const editingLayout = ref(false); // dragging OSD elements around; also paused
const loaded = ref(false);
/**
 * false while the start menu (the selection screens) is up. Menu (Esc) opens it over a run,
 * which pauses there; Back to <run> or Resume closes it again.
 */
const flying = ref(false);
watch(flying, (on) => crashCrumb('screen', on ? 'flight' : 'menu'), { immediate: true }); // for a crash report
const hasFlown = ref(false); // the start screen can then be closed to resume that flight
const firstVisit = ref(false); // never played: the start menu opens on the modes
const graphicsFailed = ref(false);
const graphicsStopped = ref(false); // every frame fails, in a view built anew too (framesFail)
const graphicsAway = ref(false); // lost, and not given back in time (drawAgain)
/** The welcome message, before the start menu: at each start till the player turns it off. */
const welcomeUp = ref(false);
/** The start menu covers the whole screen: the 3D view is not drawn under it. */
const startMenuUp = computed(() => loaded.value && !flying.value && !editingLayout.value);

/** The flight ran last frame: not paused, no menu over it. */
let flightRuns = false;
const {
  calibrating, laterFor, onComputer, adviceSeen, headsetTipSeen, headsetTip,
  pad, pads, selectPad, padActive, padConfig, mapping, padName, padSource, padKnown, flownPad, selectedPad,
  radioActive, suggestCalibration, knownPrompt, padAdvice, keepKnown,
  setUpController, saveCalibration, useController, otherControllers, importController, deleteController,
} = useControllers({
  profile, loaded, welcomeUp, flying, editingLayout,
  inVr: () => inVr.value,
  powerNow,
  save: () => save(),
});
const {
  recentreView, stepViewLook, gogglesNeed, gogglesOn, drawnGraphics, toGoggles, buttonsShown, hint, showHint, attachGestures,
} = useViewControls({
  profile, view, speed, flying, pad, onComputer,
  flownFpv: () => flownFpv.value,
  inVr: () => inVr.value,
  previewSlug: () => previewSlug.value,
  gogglesBlocked: () => settingsOpen.value || calibrating.value || suggestCalibration.value || !!padAdvice.value
    || controlsOpen.value || checklistOpen.value || !!replay.value || raceDone.value || missionDone.value || trainingComplete.value,
  canGesture: () => (flying.value || editingLayout.value) && !settingsOpen.value && !(previewSlug.value && previewFreeCamera.value),
  getRenderer: () => renderer,
  save: () => save(),
});
/** What power on a controller that does not hold it depends on (KeptPower). */
function powerNow(): PowerNow {
  const a = flown.value ? findAircraft(flown.value) : undefined;
  return {
    airplane: a?.category === 'airplane' ? a.scale : null, running: flightRuns,
    rate: profile.value.keyRates.throttle, sprung: powerSprings(),
  };
}
/** The on-screen sticks show the controls while flying; shown during training hints too so sticks can highlight. */
const showSticks = computed(() => flying.value && (profile.value.touch === 'on' || trainingStickHints.value.length > 0));
/**
 * Shown sticks always take touch and the mouse, also while a controller flies: the sources
 * combine (last moved wins per axis), so a drag takes that axis until the controller moves.
 * A connected controller that the database knows flies without any setup, so blocking the
 * sticks for it left a computer with a radio plugged in no way to drag them.
 */
const touchable = showSticks;
const trainingInputKind = computed<TrainingInputKind>(() => {
  if (radioActive.value) return padConfig.value?.type ?? pad.value?.info.type ?? 'gamepad';
  return onComputer.value ? 'keyboard' : 'touch';
});
/** A value worked out every frame that seldom changes: the same object until it does, so what shows it can rest. */
function steady<T>(get: () => T) {
  return computed<T>((old) => {
    const now = get();
    return old !== undefined && JSON.stringify(old) === JSON.stringify(now) ? old : now;
  });
}
/**
 * The running step's controls to show: its control, then any it uses beside it (a turn's rudder);
 * with none, the live steering cue's stick move (the rings), unless stick help is off.
 */
const trainingStickHints = steady(() => {
  const s = trainingSnapshot.value;
  if (s?.phase !== 'running') return [];
  if (s.controlHint) return [s.controlHint, ...s.alsoHints];
  return profile.value.lessonStickHelp && s.liveCue?.hint ? [s.liveCue.hint] : [];
});

// Every input source in use is combined; see input/sources.ts. The keyboard always works.
const keyboard = createKeyboard(
  () => profile.value.keys, () => profile.value.keyRates, onKey,
  powerSprings,
);
const touch = createTouchSticks(() => touchable.value, () => profile.value.stickMode);
watch(() => profile.value.stickMode, () => touch.source.reset?.()); // throttle stick back to idle
// VR (developers' builds, app/useVrSession.ts): immersive in the Ground, Cockpit or Onboard view (no
// Chase, for motion sickness), flying with the Quest's hand remotes or any controller
// (input/xrRemotes.ts, render/xr.ts, app/useVrSession.ts).
const {
  xrSource, vrReady, inVr, vrGuideOpen, vrWithPad,
  getVr, dropVr, isEnteringVr, startVr, stepVrPanels,
} = useVrSession({
  profile, debug, flying, view, hint: computed(() => hint.value), flapText: computed(() => flapText.value),
  pad, padName, padActive, mapping, padSource,
  getInputs: () => inputs,
  getRenderer: () => renderer,
  powerNow, save: () => save(), showHint, reportFrames: (ended) => reportFrames(ended), applyGraphics,
  trainingSnapshot: computed(() => training.trainingSnapshot.value),
  trainingUnlocked: computed(() => training.trainingUnlocked.value),
  trainingComplete: computed(() => training.trainingComplete.value),
  getUnlockedAt: () => training.getUnlockedAt(),
  trainingInputKind,
  trainingStickHints,
  showingPause: computed(() => training.showingPause.value),
  lessonMinimal: computed(() => training.lessonMinimal.value),
  raceSnapshot: computed(() => race.raceSnapshot.value),
  raceDone: computed(() => race.raceDone.value),
  raceLoading: computed(() => race.raceLoading.value),
  raceCrash: computed(() => race.raceCrash.value),
  raceName: computed(() => race.raceName.value),
  racePb: computed(() => race.racePb.value),
  raceNewBest: new Proxy({ lap: false, time: false }, {
    get: (_, k: 'lap' | 'time') => race.raceNewBest[k],
    set: (_, k: 'lap' | 'time', v: boolean) => { race.raceNewBest[k] = v; return true; },
  }),
  getRaceRunner: () => race.getRunner(),
  osdShown: computed(() => osdShown.value),
  osdAircraft: computed(() => osdAircraft.value),
  osdCategory: computed(() => osdCategory.value),
  flownViews: () => flownViews.value,
  flownFpv: () => flownFpv.value,
  turtleInputs: () => turtleInputs.value,
  startPauses: () => startPauses(),
  startNextLesson: (id) => training.startNextLesson(id),
  replayLesson: () => training.replayLesson(),
  restartRace: () => race.restartRace(),
  changeLessonStickHelp: (on) => changeLessonStickHelp(on),
  retryTrainingStep: () => training.retryTrainingStep(),
  skipTrainingStep: () => training.skipTrainingStep(),
  playerReset, recentreView,
});

// The mouse flies only while its setting is on and a flight is under way (not in the menus).
const mouse = createMouse(() => profile.value.mouseFlight && flying.value && !settingsOpen.value && !editingLayout.value);
const inputs = createInputs([keyboard, touch.source, padSource, xrSource, mouse]);
/** A gamepad moved last of all the inputs: still so after a reset, which forgets who moved. */
let padFlying = false;
function notePadFlying() {
  if (inputs.isActive(padSource)) padFlying = true;
  else if ([keyboard, touch.source, xrSource, mouse].some((source) => inputs.isActive(source))) padFlying = false;
}
/** Vibrates what the player flies with, if it can: the remotes in VR, or the gamepad flying (not one lying on the desk). */
function feel(kind: Buzz) {
  if (!profile.value.vibration) return;
  if (inVr.value && !vrWithPad.value) xrSource.buzz(kind);
  else if (padFlying || inVr.value) buzz(flownPad(), kind);
}
/** A race's or mission's event, heard and felt. */
function signal(cue: 'gate' | 'missed' | 'lap' | 'best' | 'finish' | 'count' | 'go') {
  sound.play(cue, profile.value.soundVolume);
  feel(cue);
}
/** A controller (gamepad, radio, headset remotes) is the active input: its chip shows in flight. */
const controllerActive = ref(false);

/** The benchmark (dev and bench builds, ?bench=; dev/bench.ts): its own profile, straight into the flight. */
const benchOn = (import.meta.env.DEV || import.meta.env.MODE === 'bench') && new URLSearchParams(location.search).has('bench');
const store = benchOn ? benchStore : syncingProfileStore;
const save = () => { store.save(profile.value).catch(reportAsyncError); };
const accountUser = ref<AccountUser | null>(null);
const { startUsageReports, usageAsked, usageOn } = useUsageReports(profile);

function applySyncedProfile(merged: Profile) {
  profile.value = merged;
  setLanguage(merged.language);
  session.restartInPlace = merged.restartInPlace;
  if (!merged.showWelcome) welcomeUp.value = false;
}

/** The browser's answer to a sign-in is told there. */
function showAccount() {
  if (!ACCOUNTS) return;
  welcomeUp.value = false;
  settingsTab.value = 'account';
  settingsOpen.value = true;
}

let accountRevision = 0;
async function setSignedInAccount(user: AccountUser | null) {
  accountRevision++;
  accountUser.value = user;
  if (benchOn) return;
  await syncingProfileStore.setAccount(user?.id ?? null, profile.value);
}

function onOnline() {
  restoreAccount().catch(reportAsyncError);
  findPlaces();
}
async function restoreAccount() {
  const revision = accountRevision;
  const user = await fetchSession();
  if (user !== undefined && revision === accountRevision) await setSignedInAccount(user);
}

const training = useTraining({
  session, profile, flying, view, flownViews: () => flownViews.value, inVr,
  getRenderer: () => renderer, feel, save, showHint, fly,
});
const {
  trainingSnapshot, inLesson, pauseNote, lessonMinimal, trainingUnlocked, trainingComplete, vrLessonChase,
  placeLessonPilot, showTraining, startTraining, replayLesson, retryTrainingStep, skipTrainingStep, startNextLesson,
} = training;
const steerCue = steady(() => trainingSnapshot.value?.steerCue ?? null);
// Platform hooks (docs/PLATFORMS.md). The screen stays on while flown with a controller or a
// headset's remotes, which touch nothing. Sent to the background or out of full screen (Esc
// there, where the browser keeps the key), the flight pauses under the menu. After a flight,
// the browser is asked to keep the saves.
watchEffect(() => keepScreenOn(flying.value && controllerActive.value && !benchOn));
// Not on the way into VR or in it: the headset's session takes the page out of full screen, and may hide it.
const pauseFlight = () => { if (flying.value && !benchOn && !previewSlug.value && !isEnteringVr() && !inVr.value) flying.value = false; };
const stopBackground = onBackground(pauseFlight);
const stopFullscreenLeft = onFullscreenLeft(pauseFlight);
watch(flying, (now) => { if (!now && hasFlown.value) keepSaves(); });
/**
 * The OSD as shown: a minimal lesson hides the readouts but keeps the radio (the RC pilot's
 * transmitter in the Ground view), also when the player has it off: it teaches its screen.
 */
const osdShown = computed(() => {
  const saved = profile.value.osd, osd = gogglesOn.value ? { ...saved, show: { ...saved.show, radioScreen: false } } : saved; // the goggles have no second picture
  if (!lessonMinimal.value || editingLayout.value) return osd;
  const show = Object.fromEntries(Object.keys(osd.show).map((k) => [k, k === 'radioScreen'])) as typeof osd.show;
  return { ...osd, show };
});

const groundAt = (x: number, z: number) => session.sim.world.heightAt(x, z);
const touched = newTouch(), touchedPoint: [number, number, number] = [0, 0, 0];
/** As drawn, for the FPV camera: aeroways lie up to this far above the ground that is hit (worldAeroways.ts), m. */
const PAVED_LIFT = 0.04;
const solidAt = (x: number, y: number, z: number) => {
  setVec(touchedPoint, x, y, z);
  const { depth } = session.sim.world.touchAt(touchedPoint, touched);
  return depth > 0 || (depth > -PAVED_LIFT && !!session.map.world?.surfaceAt(x, z));
};

const race = useRace({
  session, profile, flown: () => flown.value, flownLevel: () => flownLevel.value, welcomeUp,
  getRenderer: () => renderer, groundAt,
  clearMovedByReset: () => { movedByReset = false; },
  signal, save, fly,
});
const {
  raceSnapshot, raceDone, inRace, raceNow, raceLoading, settleRace, raceCrash, raceName,
  racePb, raceNewBest, lapRecorder, ghostAt, raceStartSlot, reportRaceEnd, stopRace, startRace,
  flyTestTrack, onHashChange, restartRace,
} = race;

const mission = useMission({
  session, profile, flying, previewSlug: () => previewSlug.value, view, flown: () => flown.value, getHome: () => home, groundAt,
  getRenderer: () => renderer,
  hasRace: () => !!race.getRunner(),
  hasTraining: () => !!training.getRunner(),
  signal,
});
const {
  missionSnapshot, inMission, shownMission, missionId, missionDone, flapText,
  drawMission, drawStart, stopMission, startMission, restartMission,
} = mission;
/** The run is over, its results seen: the menu has nothing to resume. */
const runOver = computed(() => raceDone.value || missionDone.value || trainingComplete.value);
const canReturn = computed(() => hasFlown.value && !runOver.value);

/** Reset (R, the quick button or a controller's reset): restarts the run, a lesson, race or mission too. */
const reset = () => {
  recentreView();
  if (race.getRunner()) restartRace();
  else if (mission.getRunner()) restartMission();
  else if (training.getRunner()) replayLesson();
  else {
    session.reset();
    prepareGroundStart();
  }
};
/** The player asked for it: say what happened. */
function playerReset() {
  if (replay.value) {
    replayAt.value = replayFrom.value;
    replaying.value = true;
    return;
  }
  reset();
  showHint(t.inGame.restarted[race.getRunner() ? 'race' : mission.getRunner() ? 'mission' : training.getRunner() ? 'lesson' : 'flight']);
}
function playerRecentre() {
  recentreView();
  showHint(t.inGame.viewCentred);
}
const {
  recordings, replay, replayAt, replayFrom, replayTo, replaying,
  saveRecording, openRecording, stepReplay, saveReplay, closeReplay, recordingKey,
} = useRecordings({
  benchOn, session, profile, flown: () => flown.value, view, speed, flying,
  clearHint: () => { hint.value = ''; },
  pad, pads, mapping, inVr, settingsOpen,
  settingsTab: () => settingsTab.value,
  calibrating, editingLayout, startMenuUp, graphicsFailed, accountUser,
  trainingSnapshot: computed(() => trainingSnapshot.value),
  raceSnapshot: computed(() => raceSnapshot.value),
  missionSnapshot: computed(() => missionSnapshot.value),
  getRecentFps: () => recentFps,
  getRenderer: () => renderer,
  getPlaces: () => getPlaces(),
  showHint: (text, ms) => showHint(text, ms),
  fly: (choice) => fly(choice),
  reset,
});
/** Reload bypassing the cache: Firefox honours the non-standard flag, others ignore it. */
const reloadPage = () => (location as Location & { reload(force?: boolean): void }).reload(true);

/** The aircraft being flown (its id); the one whose setup screen is open; a setup changed there. */
const flown = ref<string>();
const setupFor = ref<string | null>(null);
const setupAircraft = computed(() => (setupFor.value ? findAircraft(setupFor.value) : undefined));
/** Whether the flown aircraft has an FPV camera: its cockpit view is called FPV. */
const flownLook = computed(() => (flown.value ? findAircraft(flown.value)?.flight?.look : undefined));
/** The views the view button goes through for the flown aircraft. */
/** The flown aircraft's views; in VR without Chase and Onboard (motion sickness). */
const flownViews = computed(() => {
  const spec = flown.value ? findAircraft(flown.value) : undefined;
  const views = spec ? viewsOf(spec) : VIEWS;
  return inVr.value ? views.filter((v) => v !== 'onboard' && (v !== 'chase' || vrLessonChase.value)) : views;
});
// However it was chosen (a key, a switch, the outside toggle), Chase and Onboard are not flown in VR.
watch([view, inVr], () => {
  if (inVr.value && (view.value === 'onboard' || (view.value === 'chase' && !vrLessonChase.value))) view.value = flownViews.value[0] ?? 'ground';
});
// However it was chosen (a swap to it mid-flight, a lesson), a full-size aircraft is never seen from an RC
// pilot; only the bench still measures from there (its ground view is the worst case for trees).
watch([view, flown], () => {
  if (benchOn || view.value !== 'ground' || !flown.value || findAircraft(flown.value)?.scale !== 'fullSize') return;
  settingView = true;
  view.value = 'cockpit';
  settingView = false;
});
/** The game sets the view, not the pilot: a flight's first one, or out of one the aircraft has not. */
let settingView = false;
watch(view, (next) => {
  if (settingView || benchOn || previewSlug.value || !flying.value || !flown.value || training.getRunner() || replay.value || inVr.value) return;
  profile.value.views[flown.value] = next;
  save();
}, { flush: 'sync' });
const flownFpv = computed(() => !!flownLook.value?.cockpit.fpv);
/** A full-size aircraft's checklist (core checklists.ts), shown while open. */
const flownChecklist = computed(() => {
  const a = flown.value ? findAircraft(flown.value) : undefined;
  return a && checklistFor(a.category, a.flight?.look.cockpit.cabin, a.floats);
});
const checklistOpen = ref(false);
const startNumber = ref(0);
/** The aircraft was put out cold (Cold start, free flight): a change in Settings counts from the next one, as flight time does. */
const flownCold = ref(false);
const realisticPlane = computed(() => flownCold.value && !!flown.value && findAircraft(flown.value)?.category === 'airplane');
const startEngine = computed(() => realisticPlane.value && controls.aux?.engineStop === 1);
const taxiing = ref(false);
const parked = computed(() => controls.aux?.parkingBrake === 1);
/** The game or a button on the screen moves a switch: the keys and the controllers go on from there. */
function setSwitch(name: KeySwitch, value: number) {
  keyboard.setSwitch(name, value);
  padSource.setSwitch(name, value);
}
/** The flaps a notch up or down from where they are, whatever put them there: one lever for the keys, the
 *  screen's buttons and a controller's. */
function stepFlaps(step: 1 | -1) {
  const notch = Math.max(0, Math.min(FLAP_NOTCHES, Math.round((controls.aux?.flaps ?? 0) * FLAP_NOTCHES) + step));
  keyboard.setFlaps(notch);
  padSource.setSwitch('flaps', notch);
}
/** Short messages of what each press did (showHint); quiet when the game moves a switch itself. */
const controlCalls = createControlCalls();
function callText(call: ControlCall) {
  if (call.control === 'flaps') return t.controlCalls.flaps(call.degrees);
  if (call.control === 'trim') return t.osd.trim(call.percent);
  if (call.control === 'takeoffFlaps') return t.controlCalls.takeoffFlaps;
  return t.controlCalls[call.control][call.on ? 0 : 1];
}
/** What flips a drone back over, by name: the key, where there is a keyboard in reach, and the controller's button. */
const turtleInputs = computed(() => {
  const key = onComputer.value && !inVr.value && profile.value.keys.turtle, button = mapping.value?.turtle;
  return [...(key ? [keyLabel(key)] : []), ...(button && pad.value ? [inputLabel(button, pad.value.axes)] : [])];
});
const flipOver = () => setSwitch('turtle', 1);
/** Flipped back over: the switch goes off by itself, so the next press flips again. */
let turtled = false;
function followTurtle(turtle: AircraftState['turtle'], upright: boolean) {
  if (turtle === 'flipping') turtled = true;
  else if (turtle === 'waiting') {
    if (inVr.value && !turtleInputs.value.length) flipOver(); // the remotes have no button for it
  } else if (turtled && upright) {
    turtled = false;
    if (controls.aux?.turtle !== 1) return;
    setSwitch('turtle', 0);
    controlCalls.rest();
  }
}
/** New free flights and manual restarts only. Resume and airborne swaps keep their state. */
function prepareGroundStart() {
  startNumber.value++;
  const cold = flownCold.value && session.aircraft.state.onGround;
  checklistOpen.value = cold && !!flownChecklist.value;
  if (cold && realisticPlane.value) {
    setSwitch('engineStop', 1);
    setSwitch('parkingBrake', 1);
  } else if (cold && session.aircraft instanceof Helicopter) session.aircraft.startCold(); // spools up
  controlCalls.rest();
}
/** The power keys, and power on a controller's buttons, spring back to the middle now (a drone, with the setting on). */
function powerSprings() { return !!profile.value.keyRates.springThrottle && flownDrone.value; }
const flownDrone = computed(() => !!flown.value && findAircraft(flown.value)?.category === 'drone');
/** Whether the flown aircraft has flaps: without, the flaps keys and channel do nothing and show nothing. */
const flownFlaps = computed(() => { const f = flown.value ? findAircraft(flown.value)?.flight : undefined; return !!f && hasFlaps(f); });
/** Their angle fully down, rad; 0 without. */
const flownFlapMax = computed(() => {
  const f = flown.value ? findAircraft(flown.value)?.flight : undefined;
  return f?.model === 'airplane' ? f.spec.wing.flap?.throw ?? 0 : 0;
});
function changeSetup(id: string, setup: AircraftSetup) {
  const before = profile.value.setups[id];
  profile.value.setups = { ...profile.value.setups, [id]: setup };
  save();
  const spec = findAircraft(id);
  if (id !== flown.value || !spec?.flight) return;
  // Rates take effect at once, mid-flight; a new camera angle or lens redraws the aircraft.
  applySetup(session.aircraft, setup);
  if (before?.cameraTilt !== setup.cameraTilt || before?.cameraFov !== setup.cameraFov) {
    look = withSetup(spec.flight.look, setup);
    renderer?.setAircraft(look);
  }
}
const flyable = (id: string) => [findAircraft(id), ...AIRCRAFT].find((a) => a && isFlyable(a) && isShown('aircraft', a.id))!;
const lookOf = (spec: AircraftSpec) => withSetup(spec.flight!.look, profile.value.setups[spec.id]);
/**
 * Puts the chosen aircraft on the runway, or where the flown one is (keepPlace); falls back to
 * the first flyable one.
 */
function useAircraft(id: string, keepPlace = false) {
  const spec = flyable(id);
  if (spec.floats !== findAircraft(flown.value ?? '')?.floats) keepPlace = false; // from water to wheels, or back
  look = lookOf(spec);
  flown.value = spec.id;
  renderer?.setAircraft(look);
  session.span = spec.span;
  const model = createFlightModel(spec.flight!, profile.value.realBattery);
  flownCold.value = profile.value.flight.mode === 'freeflight' && profile.value.coldStart;
  if (model instanceof ComponentAirplane) model.realistic = realisticPlane.value;
  applySetup(model, profile.value.setups[spec.id]);
  if (keepPlace) session.swapAircraft(model);
  else {
    // Each kind of aircraft starts at its own spot where the map has one (drones among the houses).
    // In free flight, where the player chose to.
    const kind = startKindOf(spec), { mode, start } = profile.value.flight;
    const chosen = mode === 'freeflight' ? chosenStart(session.map, kind, start) : undefined;
    session.startAt = chosen ?? usualStart(session.map, kind);
    session.setAircraft(model);
    settleStart(chosen ?? farStart(session.startAt));
  }
}
/**
 * A start (core starts.ts), chosen or usual, may be far from the map's own ground, on the world's tiles, which load once the camera is
 * there. The flight is held until they are in (START_WAIT seconds at most), and while the aircraft stands there untouched it
 * is put on the ground again whenever that changes: sharper tiles and a city's buildings come later.
 */
const groundLoading = ref(false);
const START_WAIT = 12, START_WATCHED = 60, UNTOUCHED = 1;
let startWatch: { waited: number; ground: number } | undefined;
function settleStart(at: MapAnchor | undefined) {
  startWatch = at && { waited: 0, ground: NaN };
  groundLoading.value = !!at;
}
/** Whether a place is on the map's own ground, there from the first frame. */
const onOwnGround = ({ world, terrain }: FieldMap, x: number, z: number) => !world || (!!terrain && Math.max(Math.abs(x), Math.abs(z)) < terrainReach(terrain));
/** A usual start, if it stands on ground still to load. */
const farStart = (usual: MapAnchor | undefined) => (usual && !usual.spawn && !onOwnGround(session.map, usual.position[0], usual.position[2]) ? usual : undefined);
/**
 * A free flight starts under a loading screen, until the scenery round the start is drawn: built in view, it stutters for
 * seconds. START_WAIT seconds at most (a slow connection or device: the rest comes in flight), and SCENERY_QUIET frames
 * in a row with nothing missing, as one tile in asks for the next. Who goes into VR meanwhile has a board there that says so
 * (createVrLoading); a flight begun in VR has none, as the last picture would stand still before the eyes.
 */
const sceneryLoading = ref(false);
const SCENERY_QUIET = 6;
let sceneryWaited = 0, sceneryQuiet = 0;
let builtAnew = false; // the 3D view, while the menu is up (applyGraphics)
watch(flying, (now) => {
  if (now && builtAnew && !inVr.value) coverScenery(true);
  if (now) builtAnew = false;
});
function coverScenery(on: boolean) {
  sceneryLoading.value = on;
  sceneryWaited = sceneryQuiet = 0;
  renderer?.setCovered(on);
}
function settleScenery(elapsed: number) {
  sceneryWaited += elapsed;
  sceneryQuiet = renderer?.sceneryWaits() ? 0 : sceneryQuiet + 1;
  // Asked at once too, for the shaders of what is out of view to be made meanwhile.
  const ready = (sceneryQuiet === 1 || sceneryQuiet >= SCENERY_QUIET) && renderer?.sceneryReady();
  if ((sceneryQuiet >= SCENERY_QUIET && ready) || sceneryWaited >= START_WAIT) coverScenery(false);
}
function watchStart(elapsed: number) {
  const at = session.startAt;
  if (!startWatch || !at || training.getRunner() || race.getRunner() || mission.getRunner()) return settleStart(undefined);
  startWatch.waited += elapsed;
  const { map } = session, [x, , z] = at.position;
  const loaded = onOwnGround(map, x, z) || map.world?.heightAt(x, z) !== undefined;
  const early = startWatch.waited < START_WAIT;
  if (!loaded && early) return;
  const ground = groundAt(x, z), { position, crashed, onGround } = session.aircraft.state;
  if (!groundLoading.value && (startWatch.waited > START_WATCHED || !(crashed || onGround) || Math.hypot(position[0] - x, position[2] - z) > UNTOUCHED)) {
    startWatch = undefined;
    return;
  }
  if (Math.abs(ground - startWatch.ground) < 0.02) return;
  const kind = startKindOf(findAircraft(flown.value!)!), wet = kind !== 'seaplane' && !at.spawn && session.startWet(), choice = profile.value.flight.start;
  if (wet && early && choice && 'id' in choice) return; // a listed place is dry: the bridge it is on is still to come
  startWatch.ground = ground;
  groundLoading.value = false;
  if (wet) {
    const usual = session.startAt = usualStart(map, kind);
    settleStart(usual && Math.hypot(usual.position[0] - x, usual.position[2] - z) > UNTOUCHED ? farStart(usual) : undefined);
    showHint(t.starts.wasWater, FAILED_MS);
  }
  const air = wet ? undefined : flyingStart(session.aircraft, session.sim.world, kind, at);
  if (air) {
    session.startAt = air;
    showHint(t.starts[air.spawn?.speed ? 'inAir' : 'inAirWaits'], FAILED_MS);
  }
  session.reset();
  prepareGroundStart();
  renderer?.setPilot(!wet && at.pilot ? pilotOnGround(session.start(), at.heading, groundAt) : session.startAt?.pilot ?? map.pilot);
}
// Its HUD: loaded only in preview mode, and left out of the game's own build.
const PoiPreviewHud = defineAsyncComponent(() => (import.meta.env.DEV ? import('./dev/PoiPreviewHud.vue') : Promise.reject(new Error('preview: developers only'))));
const {
  previewSlug, previewFreeCamera, previewTelemetry, previewLayers, previewGraphics, previewPreset, previewStats,
  placeCatalog, getPlaces, findPlaces, useMap, setPreviewFreeCamera, setPreviewTelemetry, setPreviewLayer,
  setPreviewPreset, refreshPreviewTrees, focusPreviewTrees, setPreviewShadows, setPreviewSeason,
  readPreviewMetrics, reloadPreview, focusPreviewPoint, exitPreview,
} = usePoiPreview({
  session, profile, flying,
  getRenderer: () => renderer,
  getTestMap: () => race.getTestMap(),
  setMapLoaded: (loaded) => { mapLoaded = loaded; },
  solidTrees,
});
/** What to say of a map that is not here, with no connection to fetch it. */
const awayText = (slug: string) => t.inGame.placeAway((t.maps as Partial<Record<string, { name: string }>>)[slug]?.name ?? placeNameOf(slug) ?? getBasicAirport(slug)?.name ?? slug);
/** A link to a place (?place=<slug>, the geodata tool's "Fly in the game"): a free flight there, if this build has it. */
async function flyLinkedPlace(slug: string) {
  const known = (await catalogFor(slug, getPlaces()!)).some((p) => p.slug === slug) || findMap(slug).id === slug;
  const url = new URL(location.href);
  url.searchParams.delete('place');
  history.replaceState(null, '', url.toString());
  if (!known) return showHint(placesAway() ? awayText(slug) : t.inGame.placeUnknown(slug), FAILED_MS);
  await fly({ ...profile.value.flight, mode: 'freeflight', map: slug, track: undefined, tutorial: undefined });
}
/**
 * Makes every tree solid, the tree file's too once it has loaded, whatever the scenery
 * detail: the same forest on every device. The scenery draws every tree near the camera
 * and the aircraft (render/field.ts).
 */
async function solidTrees() {
  const map = session.map;
  const fromFile = await loadTreeFile(map).catch(() => []);
  if (session.map !== map) return; // changed meanwhile
  // One list as it is where the other is empty: for the same list, the physics has nothing to sort again (core fieldWorld).
  const allTrees = !fromFile.length ? map.trees : map.trees.length ? [...map.trees, ...fromFile] : fromFile;
  session.setTrees(allTrees);
  if (previewSlug.value) {
    previewStats.trees = allTrees.length;
    previewStats.targets = {};
    const best = { oak: Infinity, pine: Infinity };
    for (const [i, tree] of allTrees.entries()) {
      const distance = (tree.x - map.start[0]) ** 2 + (tree.z - map.start[2]) ** 2;
      if (tree.height <= 4 || distance >= Math.max(best.oak, best.pine)) continue;
      const { species } = treeShape(i, tree);
      const kind = species === 'pine' || species === 'cedar' ? 'pine' : 'oak';
      if (distance >= best[kind]) continue;
      best[kind] = distance;
      previewStats.targets[kind] = [tree.x, groundAt(tree.x, tree.z) + tree.height * 0.5, tree.z];
    }
  }
}
/**
 * The assist level takes effect as soon as it is picked, also mid-flight, and over the flight
 * mode switch; the rest waits for Fly.
 */
/** The flight mode flown: the one a switch picked, else the one chosen in a menu. */
const flownLevel = computed(() => (status.assistBySwitch ? status.assist : profile.value.flight.assist) ?? DEFAULT_ASSIST);
// Bests are kept per flight mode, so a race is flown in one: the menu offers a new race and the
// in-flight button is put away, but a controller's switch can still change it.
watch(flownLevel, (level) => {
  if (!race.getRunner() || raceDone.value || starting.value) return;
  restartRace();
  showHint(t.race.modeRestarts(t.assists[level].name), FAILED_MS);
});
/** A flight mode picked in flight (in-game menu or key): shown in a toast. */
function pickLevel(assist: AssistLevel) {
  pickAssist({ ...profile.value.flight, assist, assistPicked: true });
  showHint(t.inGame.modeToast(t.assists[assist].name));
}
const cycleAssist = () => pickLevel(ASSIST_LEVELS[(ASSIST_LEVELS.indexOf(flownLevel.value) + 1) % ASSIST_LEVELS.length]);
function pickAssist({ assist, assistPicked, realism }: FlightChoice) {
  if (realism) selectRealism(profile.value, realism);
  if (!isAssistLevel(assist)) return;
  profile.value.flight = { ...profile.value.flight, assist };
  chooseAssist(assist, assistPicked);
  save();
}
/** The menu's level. Unchanged and not tapped, it leaves what the controller's flight mode switch picked, while there is one. */
function chooseAssist(assist: AssistLevel, picked = false) {
  if (picked || assist !== session.assist || !mapping.value?.flightMode) session.assist = assist;
}
/** Fly was tapped and the flight is not up yet: the map and the aircraft load. */
const starting = ref(false);
let flightsAsked = 0; // the last Fly pressed wins: an earlier one still loading stops
const { menuShows, flightAsked, flightDropped } = useDownloadReports({
  up: () => flying.value && !starting.value && !raceLoading.value && !groundLoading.value && !sceneryLoading.value,
  map: () => session.map.id,
});
/** How long a message about something that failed stays, ms; and a start this long is reported. */
const FAILED_MS = 8000, SLOW_START_MS = 30_000;
/** Back to the menu, which waits meanwhile. */
function cancelStart() {
  flightsAsked++;
  flightDropped();
  starting.value = false;
  renderer?.setCovered(false);
}
async function fly(choice: FlightChoice) {
  const asked = ++flightsAsked, latest = () => asked === flightsAsked;
  const what = [choice.mode, choice.aircraft, choice.map, choice.track ?? choice.tutorial].filter(Boolean).join(' ');
  const slow = setTimeout(() => {
    reportError({ level: 'warning', code: 'flight_start_slow', message: `${what}: not up after ${SLOW_START_MS / 1000} s`, source: choice.mode });
  }, SLOW_START_MS);
  if (profile.value.graphics.goggles !== 'off') toGoggles();
  const cover = !inVr.value;
  starting.value = true;
  endAhead();
  flightAsked();
  try {
    // Painted before the scenery holds the script, else the menu just stands still: a
    // frame's callback runs before its paint, so the work waits for the task after it. Not in
    // VR: the page is not drawn there, and its frames never come while the headset draws.
    await nextTick();
    if (!inVr.value) await new Promise((painted) => requestAnimationFrame(() => setTimeout(painted)));
    await startFlight(choice, latest, cover);
  } catch (e) {
    const away = e instanceof NoPlace && e.away ? e.slug : undefined;
    if (!away) reportError({ level: 'error', code: 'flight_start', message: `${what}: ${describeError(e)}`, source: choice.mode });
    if (latest()) {
      flightDropped();
      showHint(away ? awayText(away) : t.inGame.startFailed, FAILED_MS);
    }
  } finally {
    clearTimeout(slow);
    if (latest()) {
      starting.value = false;
      renderer?.setCovered(sceneryLoading.value); // it could not start
      resetSettling(START_SECONDS); // and forgets the last flight's rates: they say nothing of this one
    }
  }
}
/** The start menu's Fly: on a headset it also asks whether to fly in VR (VrChoice), the flight waiting
 *  until it is answered, also after a look at the menu. */
const vrAsk = ref(false);
/** The headset can say after Fly was pressed that it does VR: the menu's flight still asks if it began this short a while ago, ms. */
const LATE_ASK_MS = 5000;
let menuFlight = 0, askUntil = 0; // which flight asked for (flightsAsked) came from the menu
async function flyFromMenu(choice: FlightChoice) {
  const asked = menuFlight = flightsAsked + 1;
  askUntil = Infinity; // while it starts
  vrAsk.value = vrReady.value && !inVr.value;
  await fly(choice);
  if (!flying.value && !starting.value) vrAsk.value = false; // it could not start
  if (asked === menuFlight) askUntil = flying.value ? performance.now() + LATE_ASK_MS : 0;
}
watch(vrReady, (ready) => {
  if (ready && !inVr.value && menuFlight === flightsAsked && performance.now() < askUntil) vrAsk.value = true;
});
const vrEntering = ref(false);
async function enterVrAsked() {
  vrEntering.value = true;
  await startVr(); // that fails: it says so, and the flight goes on in the window
  vrEntering.value = vrAsk.value = false;
}
/** cover: under a loading screen (sceneryLoading). */
async function startFlight(choice: FlightChoice, latest: () => boolean, cover: boolean) {
  reportFrames(); // the last flight's, before its aircraft is changed
  const lessonAssist = choice.mode === 'training' ? findTutorial(choice.tutorial)?.assist : undefined;
  const ownAssist = isAssistLevel(choice.assist) ? choice.assist : DEFAULT_ASSIST;
  const { realism, assistPicked, ...flight } = choice;
  if (realism) selectRealism(profile.value, realism);
  profile.value.flight = { ...flight, assist: ownAssist }; // the pilot's own, also in a lesson, which flies its own
  if (lessonAssist) session.assist = lessonAssist;
  else chooseAssist(ownAssist, assistPicked);
  session.wind = windIn(profile.value.wind, choice.mode);
  save();
  await graphicsBack;
  look = lookOf(flyable(choice.aircraft)); // the first flight's view is made now, with this one
  const newPreset = await applyPlanned();
  // The first flight's view is made while a worker has the map's ground.
  await useMap(choice.map, choice.mode === 'race' ? choice.track : undefined, () => {
    if (!renderer) startRendering();
    if (latest()) renderer?.setCovered(cover);
  });
  if (!renderer && (graphicsFailed.value || !startRendering())) return;
  // The renderer takes the new preset's scenery with its next frame: still under the loading screen.
  if (newPreset) await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
  if (!latest()) return;
  // Its place could not be loaded, or it is gone: said, instead of a free flight somewhere else.
  const course = choice.mode === 'race' ? findTrack(choice.track ?? '') : choice.mode === 'mission' ? findMission(choice.track ?? '') : undefined;
  if (choice.mode === 'race' || choice.mode === 'mission') {
    if (course?.map !== session.map.id) throw new Error(`${choice.track} is on ${course?.map ?? 'no map'}, not on ${session.map.id}`);
  } else if (choice.mode === 'training' && !findLesson(choice.tutorial)) throw new Error(`No lesson ${choice.tutorial}`);
  useAircraft(choice.aircraft);
  prepareGroundStart();
  replay.value = undefined;
  controlWatch = new ControlWatch();
  if (startTraining(choice)) {
    stopRace();
    stopMission();
  } else {
    const spec = findAircraft(choice.aircraft);
    settingView = true;
    // VR does not fly the chase: there each aircraft starts in its own first view.
    view.value = !spec ? 'ground' : inVr.value ? startViewOf(spec) : openingViewOf(spec, choice.mode, profile.value.views[spec.id]);
    settingView = false;
    startRace(choice);
    startMission(choice);
  }
  speed.value = 1; // a lesson or race at the last flight's 4× would be over before it is understood
  coverScenery(cover);
  flying.value = true;
  hasFlown.value = true;
  if (profile.value.soundVolume > 0 && sound.needsGesture()) showHint(t.inGame.soundUnlock);
  crashCrumb('flight', [choice.mode, choice.aircraft, choice.map ?? profile.value.flight.map, choice.track ?? choice.tutorial ?? '']
    .filter(Boolean).join(' '));
  crashCrumb('graphics', presetOf(profile.value.graphics));
  track({
    type: 'session_start', aircraft: choice.aircraft, mode: choice.mode,
    assist: session.assist,
    locale: i18n.realCurrentLang, touch: touchable.value && !radioActive.value && prefersTouch(),
  });
}

/**
 * Resume, from the selection screens over a paused run: a changed assist level applies at once
 * (lessons set their own), and another aircraft of the same type takes over where the flight is.
 */
function resumeWith(choice: FlightChoice) {
  if (choice.mode !== 'training') pickAssist(choice);
  if (choice.aircraft !== profile.value.flight.aircraft) {
    reportFrames(); // what was measured belongs to the last aircraft
    profile.value.flight = { ...profile.value.flight, aircraft: choice.aircraft };
    save();
    reportRaceEnd(false);
    useAircraft(choice.aircraft, true);
    if (race.getRunner()) restartRace(); // its laps and times would be kept as this aircraft's
  }
  flying.value = true;
}

const {
  changeLanguage, changeRaceGuide, changeRaceGhost, changeRestartInPlace, changeSoundVolume,
  changeVrPower, changeVibration, changeMouseFlight, changeLessonStickHelp, changeSkipControlsIntro,
  changeRealBattery, changeWind, changeRealism, changeColdStart, changeLookMode, changeShowWelcome, changeTelemetry, changeTouch,
  changeStickMode, changeKeys, changeKeyRates, changeOsd,
  layoutPick, osdAircraft, osdCategory, moveOsdItem, scaleOsdItem, resetOsdLayout,
  leavingLayout, editLayout, finishLayout, exitLayout, discardLayout,
} = useProfileSettings({
  profile, session, flying, flown, settingsOpen, editingLayout, selectedPad, save,
});

/** Keys pressed, for menus and shortcuts; flying keys are read by the keyboard source. */
function onKey(code: string) {
  const keys = profile.value.keys;
  if (calibrating.value) return; // the controller setup is over everything and has its own Esc
  if (settingsOpen.value) {
    if (code === 'Escape') settingsOpen.value = false;
    return;
  }
  if (controlsOpen.value) {
    if (code === 'Escape') controlsOpen.value = false;
    return;
  }
  if (setupFor.value) {
    if (code === 'Escape') setupFor.value = null;
    return;
  }
  if (editingLayout.value) {
    if (code === 'Escape') exitLayout();
    if (code === keys.view) view.value = nextView(view.value, flownViews.value);
    return;
  }
  if (!flying.value) {
    if (code === 'Escape' && starting.value) return cancelStart();
    if (code === 'Escape' && !(menuNavActive() && startMenuRef.value?.escape()) && canReturn.value) flying.value = true;
    return;
  }
  // Menu: the selection screens, over the paused run.
  if (code === 'Escape') {
    flying.value = false;
    return;
  }
  if (vrAsk.value) return;
  if (code === keys.flightMode && !trainingSnapshot.value && !inRace.value) cycleAssist();
  if (code === keys.reset) playerReset();
  if (code === keys.view) view.value = nextView(view.value, flownViews.value);
  if (code === keys.flapsDown) stepFlaps(1);
  if (code === keys.flapsUp) stepFlaps(-1);
  if (code === keys.fastForward) nextSpeed();
  if (code === keys.resetView) playerRecentre();
  if (code === keys.outsideView) toggleOutside();
  if (code === keys.checklist && flownChecklist.value) checklistOpen.value = !checklistOpen.value;
}

const sound = createSound();
// Menus: a soft tick when a button is pressed (touch, mouse, or a controller's A), but not the
// flaps buttons, which are flying.
const onUiClick = (e: MouseEvent) => {
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest('button') && !target.closest('.flaps-lever')) sound.play('tick', profile.value.soundVolume);
};
addEventListener('click', onUiClick, { capture: true });
const speedCheck = FRAME_RATE ? createSpeedCheck() : undefined;
const hitches = import.meta.env.DEV && !benchOn && !navigator.webdriver ? createHitches() : undefined;
/** The hottest the phone got, for the flight's report. */
let hottest: Heat = {}, heatAsked = 0;
const hotter = (a?: number, b?: number) => (a === undefined || b === undefined ? a ?? b : Math.max(a, b));
// Every 2 s where it is shown; else five times less often, in flight.
if (inAndroidApp) setInterval(() => {
  if (document.hidden || !((FRAME_RATE && profile.value.osd.show.performance) || (flying.value && ++heatAsked % 5 === 0))) return;
  readHeat().then((heat) => {
    status.heat = heat;
    if (flying.value) hottest = { battery: hotter(hottest.battery, heat.battery), near: hotter(hottest.near, heat.near) };
  }, reportAsyncError);
}, 2000);
let lastResetSwitch: number | undefined, lastFastSwitch: number | undefined;
let lastMenuSwitch: number | undefined, lastResetViewSwitch: number | undefined, lastOutsideSwitch: number | undefined;
/** The outside view the cockpit or outside toggle goes back to: the last one flown, chase at first. */
let lastOutside: View = 'chase';

/**
 * Cockpit or outside (MSFS's toggle): from the cockpit to the last outside view, and back. An
 * aircraft without a cockpit view (an RC helicopter) goes between its first view and chase.
 */
function toggleOutside() {
  const views = flownViews.value;
  const inside: View = views.includes('cockpit') ? 'cockpit' : views[0];
  if (view.value === inside) view.value = views.includes(lastOutside) && lastOutside !== inside ? lastOutside : 'chase';
  else {
    lastOutside = view.value;
    view.value = inside;
  }
}
/** The note about a controller, over the view or the menu. */
const padNote = ref<HTMLElement>();
const usageBarRef = ref<InstanceType<typeof UsageBar>>();
const menuNote = computed(() => usageBarRef.value?.root ?? padNote.value);
const {
  startMenuRef, menuNavActive, backToFlight, padMenu, cardPad, flownKind, startPauses, padStart,
} = usePadMenuNav({
  pad, padName, padConfig, mapping, startMenuUp, starting, padNote: menuNote,
  controlsOpen, flying, inVr, canReturn, flown, flownDrone, cancelStart,
});
/** The question about usage reports: over the menu and in flight, but not over what the player must read or answer first. */
const usageBarShown = computed(() => usageAsked.value && (startMenuUp.value || flying.value) && buttonsShown.value && !welcomeUp.value
  && !settingsOpen.value && !setupFor.value && !calibrating.value && !editingLayout.value && !inVr.value && !vrAsk.value && !gogglesOn.value && !replay.value
  && !(flying.value && (raceDone.value || trainingComplete.value || missionDone.value)));
/** The "?" button (the controls card) is over the view. */
const helpShown = computed(() => flying.value && !previewSlug.value && !inVr.value && !settingsOpen.value && !editingLayout.value
  && !!(cardPad.value || onComputer.value) && buttonsShown.value);
const home: ScreenPoint = { x: 0, y: 0, ahead: true, bearing: 0, distance: 0 };
let raceArrowGateId: string | null = null;
let raceArrowTarget: Vec3 | null = null;
/** Throttle above which the fly timer runs, as Betaflight's (which counts above its idle). */
const FLY_TIMER_THROTTLE = 0.05;
let lastSimTime = 0;
let nextFpsReadout = 0, nextDevReadout = 0;
/** ms between two changes of the frame rate box: each repaint holds up a phone whose GPU is already late, on Ultra by some 130 ms. */
const READOUT_MS = FRAME_RATE ? 1000 : 250;
const devCost = { ...status.devCost }; // before it is shown
let frameTime = 0; // s, averaged over the last frames
let lastFlap = 0; // rad: the flaps' angle last frame, for the flap motor's sound
let flapSoundAt = 0; // ms (performance.now): a lever moved smoothly sounds once, not every frame

let controlWatch = new ControlWatch(); // a new one each flight
/** Faults that raise no error by themselves: a flight that is no number (its steps stop there, core simulation.ts), controls set up wrong. */
function watchFlight(elapsed: number) {
  const s = session.aircraft.state;
  const about = `${flown.value}, ${pad.value?.key ?? 'no controller'}`;
  if (!finiteState(s)) {
    reportError({ level: 'error', code: 'flight_not_finite', message: `${about}: position ${s.position.join(', ')}, velocity ${s.velocity.join(', ')}, rates ${s.rates.join(', ')}, rpm ${s.power?.rpm ?? s.rotor?.rpm}, controls ${JSON.stringify(controls)}`, source: flown.value });
    useAircraft(flown.value!);
    reset();
    return;
  }
  // Only controllers: a key is held on purpose. A lesson moves and stops the controls itself.
  if (!inputs.isActive(padSource) || training.getRunner() || raceSnapshot.value?.holdControls) return;
  const { roll, pitch, yaw, throttle } = controls;
  const problem = controlWatch.update(Math.min(elapsed, 0.1), { roll, pitch, yaw, throttle, position: s.position, crashed: s.crashed });
  if (problem) reportError({ level: 'warning', code: problem.code, message: `${problem.message} (${about})`, source: pad.value?.key });
}

function frame(elapsed: number) {
  DigitalSticks.whole = !!trainingSnapshot.value?.freeze && !trainingSnapshot.value.held; // the parts all the way, with keys too
  // Sources are read even when their controls are unused: the calibration screen shows them.
  const input = inputs.read(Math.min(elapsed, 0.1));
  controllerActive.value = inputs.isActive(padSource) || inputs.isActive(xrSource);
  notePadFlying();
  // aux: undefined first, so aux controls no longer given (controller unplugged) are cleared.
  Object.assign(controls, { aux: undefined }, calibrating.value || !flying.value ? NEUTRAL : input);
  if (controls.aux?.flaps !== undefined && !flownFlaps.value) controls.aux = { ...controls.aux, flaps: undefined };
  // Paused while a menu or completion overlay covers the screen.
  if (raceLoading.value && flying.value) settleRace(elapsed);
  if (startWatch && flying.value) watchStart(elapsed);
  if (sceneryLoading.value && flying.value) settleScenery(elapsed);
  let running = flying.value && !vrAsk.value && !controlsOpen.value && !vrGuideOpen.value && !settingsOpen.value && !calibrating.value && !editingLayout.value && !setupFor.value && !trainingComplete.value
    && !raceDone.value && !raceLoading.value && !groundLoading.value && !sceneryLoading.value && !missionDone.value && !replay.value && !bugOpen.value && !graphicsStopped.value;
  padMenu(running);
  running &&= flying.value;
  flightRuns = running;
  // Reset and view buttons or switches: once per move to on, never while a menu is open
  // (assigning them).
  const resetSwitch = running ? input.aux?.reset : undefined;
  if (resetSwitch === 1 && lastResetSwitch === 0) playerReset();
  lastResetSwitch = resetSwitch;
  if (running && input.aux?.view === 1) view.value = nextView(view.value, flownViews.value); // 1 only as it steps (flownControls)
  const fastSwitch = running ? input.aux?.fastForward : undefined;
  if (fastSwitch === 1 && lastFastSwitch === 0) nextSpeed();
  lastFastSwitch = fastSwitch;
  // The menu button (a gamepad's Start, a HOTAS's MENU): the menu over the paused flight, and
  // from there back to flying, as Esc. Read also while the menu is up, but not in a setup.
  // Either one held: a headset's remotes, with a Menu of their own, do not mask a gamepad's Start.
  const start = padStart(), menuInput = input.aux?.menu;
  const menuSwitch = !running && !backToFlight() ? undefined : start === undefined ? menuInput : Math.max(menuInput ?? 0, start);
  if (menuSwitch === 1 && lastMenuSwitch === 0) flying.value = !flying.value;
  lastMenuSwitch = menuSwitch;
  const outsideSwitch = running ? input.aux?.outsideView : undefined;
  if (outsideSwitch === 1 && lastOutsideSwitch === 0) toggleOutside();
  lastOutsideSwitch = outsideSwitch;
  const resetViewSwitch = running ? input.aux?.resetView : undefined;
  if (resetViewSwitch === 1 && lastResetViewSwitch === 0) playerRecentre();
  lastResetViewSwitch = resetViewSwitch;
  const side = running ? input.aux?.lookSide ?? 0 : 0, up = running ? input.aux?.lookUp ?? 0 : 0;
  if (running) stepViewLook(side, up, elapsed);
  // A long frame (a hitch, a hidden tab) is cut short, then sped up (MAX_ADVANCE).
  const stepDt = Math.min(elapsed, 0.1) * speed.value;
  const trainingRunner = training.getRunner();
  const raceRunner = race.getRunner();
  const missionRunner = mission.getRunner();
  // A standing start holds the controls at idle through the countdown; an engine-out mission cuts the throttle.
  const flightControls = trainingRunner && running ? trainingRunner.filterControls(controls, session.aircraft.state, stepDt)
    : raceSnapshot.value?.holdControls ? NEUTRAL
    : missionRunner?.engineOut ? withEngineOut(controls)
    : controls;
  // A lesson's step can hold the world still while it shows a control: only the aircraft's parts move then.
  // Faster than life the hands' sticks count for less (core fastForward.ts), but not in a lesson or a race.
  if (trainingRunner || raceRunner) fastSticks.reset();
  const flownWith = trainingRunner || raceRunner ? flightControls : fastSticks.apply(flightControls, speed.value, running ? elapsed : 0);
  session.update(stepDt, flownWith, running && trainingSnapshot.value?.freeze ? 'still' : running);
  if (replay.value && flying.value) stepReplay(stepDt);
  if (running) recordings?.sample(session, flightControls, flown.value);
  if (running) watchFlight(elapsed);
  if (!running) controlCalls.rest();
  else {
    const call = controlCalls.next(controls, { category: findAircraft(flown.value!)?.category ?? 'airplane', flapMax: flownFlapMax.value, trim: session.aircraft.state.trim ?? 0, onGround: session.aircraft.state.onGround });
    if (call) showHint(callText(call));
  }
  if (missionRunner && running) {
    missionRunner.update(session.sim.time, session.aircraft.state);
    missionSnapshot.value = missionRunner.snapshot(session.sim.time);
  }
  drawMission();
  taxiing.value = realisticPlane.value && session.aircraft.state.onGround;
  if (raceRunner) {
    const time = session.sim.time;
    const at = session.aircraft.state.position;
    if (movedByReset) raceRunner.place(RACER, at, time);
    else if (running) raceRunner.update(time, RACER, at);
    movedByReset = false;
    const snap = raceRunner.snapshot(RACER, time);
    if (snap.countdown && snap.countdown !== raceSnapshot.value?.countdown) signal('count');
    raceSnapshot.value = snap;
    const lapRunning = snap.phase === 'racing' && snap.lapClock >= 0;
    if (lapRunning) lapRecorder.sample(snap.lapClock, session.aircraft.state.position, session.aircraft.state.orientation);
    const raceGhost = race.getGhost();
    const ghostShown = lapRunning && profile.value.raceGhost && !!raceGhost && ghostPose(raceGhost, snap.lapClock, ghostAt.position, ghostAt.orientation);
    renderer?.setGhost(ghostShown ? ghostAt : null);
    const guide = profile.value.raceGuide;
    renderer?.setRaceProgress({ next: snap.nextStep, after: snap.afterStep, missed: snap.missed, guide: guide === 'track' ? undefined : guide });
  }
  if (trainingRunner && running) {
    const snap = trainingRunner.update(stepDt, session.aircraft.state, flightControls, session.aircraft.assist, session.aircraft.hoverLever);
    trainingSnapshot.value = snap;
    showTraining(snap);
  }
  placeLessonPilot();
  const activeNextGate = raceRunner && raceSnapshot.value && !raceDone.value ? raceSnapshot.value.nextGate : null;
  if (activeNextGate !== raceArrowGateId) {
    raceArrowGateId = activeNextGate;
    const gate = activeNextGate ? raceRunner?.track.gates.find((g) => g.id === activeNextGate) : undefined;
    raceArrowTarget = gate ? gateMiddle(gate) : null;
  }
  const startSpot = session.start();
  if (renderer && drawing.value && (raceArrowTarget || profile.value.osd.show.homeArrow)) {
    renderer.screenPoint(raceArrowTarget ?? startSpot, home);
    status.homeX = home.x;
    status.homeY = home.y;
    status.homeAhead = home.ahead;
    status.homeBearing = home.bearing;
    status.homeDistance = home.distance;
  }
  drawStart(startSpot);
  if (running) {
    frameStats.add(elapsed, radioScreen.value !== null);
    if (renderer) {
      viewCosts.add(view.value, elapsed, renderer.cost());
      hitches?.(elapsed, renderer, view.value, trainingSnapshot.value?.fade);
    }
    maybeKeepReport();
  }
  const s = session.aircraft.state;
  updateStatus(session.status);
  const { x0, x1, z0, z1 } = session.status.area, [px, , pz] = s.position, half = Math.min(x1 - x0, z1 - z0) / 2;
  status.reach = half && Math.max(0, Math.min(1 - Math.min(px - x0, x1 - px, pz - z0, z1 - pz) / half, status.distance / half));
  // The height is of the aircraft's lowest point: on its wheels, skids or floats it reads 0.
  const kind = flown.value ? startKindOf(findAircraft(flown.value)!) : undefined;
  status.height = kind ? s.position[1] - heightFrom(session.map, kind, session.startGround) - session.aircraft.restHeight(onWater(session.map, kind)) : s.position[1];
  status.speed = Math.hypot(...s.velocity);
  if (s.crashed && !status.crashed && running) feel('crash');
  if (running) followTurtle(s.turtle, rotate(s.orientation, [0, 1, 0])[1] > 0.7);
  status.stall = stallWarning(s, status.stall);
  // The fly timer: sim seconds with the throttle up; a clock that went back is a new flight.
  const simTime = session.sim.time;
  if (simTime < lastSimTime) status.flyTime = 0;
  else if (controls.throttle > FLY_TIMER_THROTTLE && !s.crashed) status.flyTime += simTime - lastSimTime;
  lastSimTime = simTime;
  const pw = s.power, r = s.rotor, flap = s.parts?.flap ?? 0;
  updateStatus({
    assist: session.aircraft.assist, crashed: s.crashed, inWater: s.crashed && !!s.inWater, turtle: s.turtle, trim: s.trim ?? 0, flap, flapMax: flownFlapMax.value,
    power: !!pw, rpm: pw?.rpm ?? 0, volts: pw?.volts ?? 0, amps: pw?.amps ?? 0, charge: pw?.charge ?? 0, fuel: pw?.fuel ?? -1, rotorRpm: r?.rpm ?? 0,
    rotorWarning: !r || s.crashed ? undefined
      : r.lowRpm ? ((controls.aux?.throttleHold ?? 0) >= 0.5 ? 'lowRpmHold' : 'lowRpm') : r.lowG ? 'lowG' : r.vortexRing ? 'vortexRing' : r.highRpm ? 'highRpm' : undefined,
  });
  status.orientation = [...s.orientation] as Quat; // a copy: the model turns its own in place, unseen by Vue
  // Over the average frame time: an average of each frame's rate reads high when they are uneven.
  if (elapsed > 0 && elapsed < 1) { // longer: the tab was hidden
    frameTime = frameTime ? frameTime * 0.95 + elapsed * 0.05 : elapsed;
    // Sample every frame, but keep the counter readable during loading and uneven frames.
    const now = performance.now();
    if (now >= nextFpsReadout) {
      status.fps = 1 / frameTime;
      nextFpsReadout = now + READOUT_MS;
    }
  }
  if (speedCheck) {
    const { real, simRate } = speedCheck.update(s.position, session.sim.time, running);
    if (renderer) {
      const { cpu, sim, scenery, draws, triangles, gpu } = renderer.cost();
      for (const [key, v] of [['cpu', cpu], ['sim', sim], ['scenery', scenery]] as const) devCost[key] += (v - devCost[key]) * 0.05;
      Object.assign(devCost, { gpu: gpu ?? 0, draws, triangles });
    }
    if (performance.now() >= nextDevReadout) { // each frame, they were a blur
      Object.assign(status.devCost, devCost);
      status.devSpeed = real;
      status.devSimRate = simRate;
      const [x, y, z] = s.position;
      status.devAt = { x, y, z, origin: session.map.origin };
      nextDevReadout = nextFpsReadout; // at the same moment, one repaint
    }
  }
  if (running && Math.abs(flap - lastFlap) > 0.01 && performance.now() - flapSoundAt > 500) {
    sound.play('flaps', profile.value.soundVolume);
    flapSoundAt = performance.now();
  }
  lastFlap = flap;
  if (inVr.value) stepVrPanels(input);
  sound.update(running ? soundLevels(s) : null, running && status.stall, s.crashed, profile.value.soundVolume, elapsed, flownDrone.value);
  return session.drawn();
}

// Frame rate: reported once per flight, when another starts, the graphics change, VR starts or
// ends, or the page is hidden (a phone may never show it again). Every KEEP_EVERY seconds of
// flying the report so far is kept (telemetry keepReport), for a page that dies. An
// automatic graphics preset steps down when the last 20 s averaged under SLOW_FPS, or sooner
// when far too slow to fly (a budget phone that started a preset too high): core
// frameRateVerdict, whose checks one slow second (the scenery's build) can't pass. It steps up
// where a minute of flight showed room (core autoPreset.ts), when the next flight loads.
const {
  frameStats, viewCosts, recentFps, reportFrames, onVisibility, resetSettling, applyPlanned, maybeKeepReport,
} = useFrameTelemetry({
  profile, session, previewSlug, previewTelemetry,
  getRenderer: () => renderer,
  fading: () => !!trainingSnapshot.value?.fade,
  getVr,
  takeHottest: (ended) => {
    const out = hottest;
    if (ended) hottest = {};
    return out;
  },
  applyGraphics, showHint,
});

let renderer: Renderer | undefined;
let mapLoaded = false; // the scenery waits for the first map's terrain: built without it, it was all built twice
let look: AirplaneLook | undefined; // what the renderer shows, kept across restarts

let graphicsBack: Promise<void> | undefined; // while the GPU is away (drawAgain)
let drawnMsaa = true; // as the renderer was started: WebGL fixes it

function startRendering(): Renderer | undefined {
  drawnMsaa = (previewSlug.value ? previewGraphics.value : profile.value.graphics).antialias === 'msaa';
  try {
    renderer = startRenderer(
      canvas.value!, frame, shownView, () => session.status.area, graphicsFailure,
      () => (previewSlug.value ? previewGraphics.value : drawnGraphics.value),
      () => radioScreen.value,
      graphicsLost,
      framesFail,
    );
  } catch (e) {
    renderer = undefined;
    graphicsFailed.value = true;
    reportError({ level: 'fatal', code: 'webgl_unavailable', message: describeError(e), source: 'renderer' });
    return undefined;
  }
  // What the scene holds, for pnpm smoke maps (e2e/mapMemory.ts).
  if (import.meta.env.MODE === 'bench') Object.assign(globalThis, { __scene: () => renderer?.scene, __session: session });
  renderer.setDrawing(drawing.value);
  if (look) renderer.setAircraft(look);
  renderer.setSolid(solidAt, (x, z, below) => session.sim.world.heightAt(x, z, below));
  renderer.setWind((point) => session.sim.world.air(point, session.sim.time).wind);
  if (mapLoaded) renderer.setMap(session.map);
  if (previewSlug.value) {
    renderer.setDebugLayers(previewLayers);
    if (previewFreeCamera.value) renderer.setFreeCamera(true, [0, 0, 0]);
  }
  if (trainingSnapshot.value) showTraining(trainingSnapshot.value);
  const activeRace = race.getRunner();
  if (activeRace) renderer.setRace(activeRace.track, raceStartSlot(activeRace));
  return renderer;
}
/** The 3D view stops behind the full-screen start menu, settings and controller setup, but not
 *  in VR: the headset would have no picture. */
const drawing = computed(() => !(startMenuUp.value || settingsOpen.value || calibrating.value) || inVr.value);
watch(startMenuUp, (up) => {
  if (!up) startScene().catch(reportAsyncError);
});
watch(drawing, (on) => renderer?.setDrawing(on));
watch(() => settingsOpen.value || calibrating.value || starting.value, (on) => { menuCovered.value = on; }); // the menu's aircraft, under them; a flight that starts has the computer to itself
/** The 3D view with the last map and aircraft, for what shows it without Fly (a layout's editor, a benchmark): the start menu has none behind it. */
async function startScene() {
  await graphicsBack;
  if (renderer) return;
  if (!startRendering()) return;
  await useMap(previewSlug.value || profile.value.flight.map).catch((e: unknown) => {
    if (!(e instanceof NoPlace)) throw e;
    return useMap(undefined); // Fly says what is wrong
  });
}
/** What the menu is set to fly, and whether its aircraft is in: the map's files come after that. */
let menuChoice: FlightChoice | undefined, menuAircraftIn = false;
const loadMenuMap = () => {
  const places = getPlaces();
  if (places && menuChoice && menuAircraftIn && startMenuUp.value && !starting.value) loadAhead(menuChoice, drawnGraphics.value.scenery, places).catch(() => undefined); // Fly says what is wrong
};
function menuLoading(on: boolean) {
  menuAircraftIn ||= !on;
  if (!on) loadFlightCode().catch(reportAsyncError);
  loadMenuMap();
}
watch(() => drawnGraphics.value.scenery, loadMenuMap);
function menuChose(choice?: FlightChoice) {
  menuChoice = choice;
  if (choice) loadMenuMap(); else endAhead();
}
/** Until the first 3D view is up, whose frames do it then: the menu too goes by the controllers. */
let menuFrame = 0, menuFrameAt = 0;
function menuFrames(now: number) {
  if (renderer) return;
  menuFrame = requestAnimationFrame(menuFrames);
  frame((now - menuFrameAt) / 1000);
  menuFrameAt = now;
}

/** From the settings screen: the player chose, so the game no longer changes the preset. */
const changeGraphics = (graphics: GraphicsSettings) => {
  if (graphics.goggles !== 'off' && profile.value.graphics.goggles === 'off') toGoggles();
  return applyGraphics({ ...graphics, autoPreset: false });
};

async function applyGraphics(graphics: GraphicsSettings) {
  reportFrames(); // what was measured belongs to the old settings
  resetSettling(SETTLE_SECONDS);
  profile.value.graphics = graphics;
  save();
  // Not in VR, where a new renderer would end the headset's picture: MSAA stays as it was.
  if (!renderer || inVr.value || (graphics.antialias === 'msaa') === drawnMsaa) return;
  renderer.stop();
  renderer = undefined; // asked again before the new one is up: that one takes the latest settings
  canvasKey.value++;
  await nextTick(); // the new canvas is in the page
  if (!startRendering()) return;
  // All of the scenery is built again, seen as a blur: under the loading screen, once the flight is back in view.
  if (flying.value) coverScenery(true);
  else builtAnew = true;
}

/** never: "Don't show this again" was ticked. */
function closeWelcome(never: boolean) {
  welcomeUp.value = false;
  if (!never) return;
  profile.value.showWelcome = false;
  save();
}
/** Set up from the welcome: the controller picked there, else the setup waits for one. */
function welcomeSetUp(never: boolean, index?: number) {
  closeWelcome(never);
  if (index === undefined || index === pad.value?.index) calibrating.value = true;
  else setUpController(index).catch(reportAsyncError);
}

/** Nothing can be drawn: often a stale cached copy that served HTML as shader code. */
function graphicsFailure({ shader, errors, gpu }: ShaderFailure) {
  graphicsFailed.value = true;
  reportError({ level: 'fatal', code: 'shader_compile', message: errors, source: shader, gpu });
}

/**
 * Told apart from the failures to start that follow it: a browser gives a page that lost it twice no other.
 * An error is sent at once, as the page may not live on; only a fatal one, once they stay away, asks the player for a bug report.
 */
function graphicsLost(held: string, restored: Promise<void>) {
  const loss = { code: 'webgl_context_lost', message: `${session.map.id}, ${profile.value.flight.aircraft}, ${presetOf(profile.value.graphics)}: ${held}`, source: 'renderer', gpu: renderer?.info().gpu };
  reportError({ level: 'error', ...loss });
  sound.update(null, false, session.aircraft.state.crashed, profile.value.soundVolume, 0); // as paused: no frame comes to say it
  graphicsBack = drawAgain(restored, () => reportError({ level: 'fatal', ...loss })).catch(reportAsyncError).finally(() => { graphicsBack = undefined; });
}
let madeAnew = false;
/**
 * The picture stands still, as every frame fails. The view is made anew, once, as after a lost context (out of VR too, where no words of
 * the page are seen); if that does not help, or it happens again, the player is told to reload.
 */
function framesFail() {
  if (graphicsBack) return; // lost meanwhile
  sound.update(null, false, session.aircraft.state.crashed, profile.value.soundVolume, 0);
  const giveUp = () => {
    graphicsStopped.value = true;
    reportError({ level: 'fatal', code: 'frames_failed', message: `${session.map.id}, ${profile.value.flight.aircraft}, ${presetOf(profile.value.graphics)}`, source: 'renderer', gpu: renderer?.info().gpu });
  };
  if (madeAnew) {
    giveUp();
    dropVr().catch(reportAsyncError);
    return;
  }
  madeAnew = true;
  graphicsBack = drawAgain(Promise.resolve(), () => {}).catch((e: unknown) => { reportAsyncError(e); giveUp(); }).finally(() => { graphicsBack = undefined; });
}
/** The player is told to reload after this long, s. */
const GRAPHICS_AWAY_S = 10;
/**
 * After a lost context (a phone that slept, a driver that restarted) the 3D view is built anew, from files that are cached;
 * the flight stands still meanwhile, and goes on once the scenery is there.
 */
async function drawAgain(restored: Promise<void>, staysAway: () => void) {
  // Watched, not counted while the page is hidden: a phone gives it back only once it is awake.
  let watched = 0;
  const waiting = setInterval(() => {
    if (document.hidden || ++watched !== GRAPHICS_AWAY_S) return;
    graphicsAway.value = true;
    staysAway();
  }, 1000);
  try {
    await dropVr();
    renderer?.stop();
    renderer = undefined;
    await restored;
  } finally {
    clearInterval(waiting);
    graphicsAway.value = false;
  }
  // On a new canvas, the old one's context given up for good: the old view's models and shaders still on their way would go into it.
  canvas.value!.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  canvasKey.value++;
  await nextTick();
  if (!startRendering()) {
    graphicsAway.value = true;
    return;
  }
  if (flying.value) coverScenery(true);
}

// The back button goes back a screen, as Esc does, and never leaves the game.
const stopBackGuard = guardBackButton(pressEscape);
const stopProfileSync = syncingProfileStore.onSynced(applySyncedProfile);
onMounted(async () => {
  profile.value = await store.load();
  setLanguage(profile.value.language);
  if (previewSlug.value) setTelemetryEnabled(false);
  else startUsageReports();
  if (!benchOn && !previewSlug.value) {
    const restored = restoreAccount().catch(reportAsyncError);
    addEventListener('online', onOnline);
    if (ACCOUNTS) hearSignIns(() => restored.then(() => accountUser.value?.id), (outcome) => {
      showAccount();
      if (outcome.ok) setSignedInAccount(outcome.user).catch(reportAsyncError);
    });
  }
  session.restartInPlace = profile.value.restartInPlace;
  const assist = profile.value.flight.assist;
  session.assist = isAssistLevel(assist) ? assist : DEFAULT_ASSIST;
  // First visit: graphics to suit the device, until measured (see checkFrameRate).
  const g = profile.value.graphics;
  firstVisit.value = !profile.value.updatedAt;
  welcomeUp.value = previewSlug.value ? false : profile.value.showWelcome;
  if (['google', 'steam'].includes(new URLSearchParams(location.search).get('authReturn') ?? '')) {
    showAccount();
  }
  if (previewSlug.value) {
    flying.value = true;
    previewGraphics.value = { ...profile.value.graphics, autoPreset: false };
    profile.value.flight = { ...profile.value.flight, map: previewSlug.value };
  }
  const linkedPlace = previewSlug.value ? '' : new URLSearchParams(location.search).get('place')?.trim();
  if (linkedPlace) welcomeUp.value = false;
  if (!profile.value.updatedAt && g.autoPreset) profile.value.graphics = withPreset(g, guessPreset(), true, prefersTouch());
  loaded.value = true;
  if (!benchOn && !previewSlug.value) menuShows();
  attachGestures();
  findPlaces();
  if (linkedPlace) flyLinkedPlace(linkedPlace).catch(reportAsyncError);
  useAircraft(profile.value.flight.aircraft); // shown parked behind the start screen
  const mapReady = benchOn || !startMenuUp.value ? startScene() : undefined;
  if (!mapReady) menuFrame = requestAnimationFrame((now) => { menuFrameAt = now; menuFrames(now); });
  if (benchOn) {
    mapReady!.then(async () => {
      flying.value = true;
      const { startBench } = await import('./dev/bench');
      startBench(() => renderer!, (v) => { view.value = v; }, { start: startVr, drop: dropVr, get: getVr });
    }).catch(reportAsyncError);
  }
  syncAchievements(profile.value.progress, localGameAccount).then(({ progress, pushed, pulled }) => {
    if (pushed.length || pulled.length) {
      profile.value.progress = progress;
      save();
    }
  }).catch(reportAsyncError);
  if (recordings) addEventListener('keydown', recordingKey);
  if (import.meta.env.DEV) {
    addEventListener('hashchange', onHashChange);
    flyTestTrack().catch(reportAsyncError);
  }
});
onBeforeUnmount(() => {
  stopBackGuard();
  stopBackground();
  stopFullscreenLeft();
  keepScreenOn(false);
  removeEventListener('online', onOnline);
  removeEventListener('keydown', recordingKey);
  removeEventListener('click', onUiClick, { capture: true });
  document.removeEventListener('visibilitychange', onVisibility);
  cancelAnimationFrame(menuFrame);
  stopProfileSync();
  removeEventListener('hashchange', onHashChange);
  renderer?.stop();
  sound.dispose();
  inputs.dispose();
});

// A settings screen that fails to render would otherwise stay "open" but blank, and the
// Settings button would do nothing until a reload. Close it so it can be opened again, on
// a tab that worked. Returning true still passes the error on to be reported.
onErrorCaptured((_err, instance) => {
  for (let c = instance?.$ ?? null; c; c = c.parent) {
    if (c.type !== SettingsScreen) continue;
    settingsOpen.value = false;
    settingsTab.value = 'general';
    break;
  }
  return true;
});
</script>

<template>
  <canvas :key="canvasKey" ref="canvas" :class="{ unseen: (starting || sceneryLoading) && !inVr }" />

  <div v-if="graphicsFailed || graphicsAway || graphicsStopped" class="graphics-error" role="alert">
    <p>{{ graphicsAway ? t.graphicsAway : graphicsStopped ? t.graphicsStopped : t.graphicsError }}</p>
    <button @click="reloadPage">{{ t.reload }}</button>
  </div>

  <ControllerStatus
    v-if="loaded && !welcomeUp && !settingsOpen && !editingLayout && (!flying || !!pad && controllerActive) && buttonsShown" :connected="!!pad" :ready="!!mapping" :name="padName"
    :count="pads.length"
    @open="settingsTab = 'controls'; settingsOpen = true"
  />

  <button
    v-if="helpShown" class="controls-help" data-covers
    :class="{ beside: !!pad && controllerActive }" :title="t.controlsCard.open" :aria-label="t.controlsCard.open" @click="controlsOpen = true"
  >?</button>
  <ControlsCard
    v-if="controlsOpen && flying" :pad="cardPad" :keys="onComputer ? profile.keys : undefined" :kind="flownKind" :keys-first="!controllerActive"
    @close="controlsOpen = false" @change="controlsOpen = false; settingsTab = 'controls'; settingsOpen = true"
  />

  <WelcomeScreen
    v-if="welcomeUp" :controllers="pads" :touch="prefersTouch()" :first-visit="firstVisit"
    @done="closeWelcome" @calibrate="welcomeSetUp"
    @setup="closeWelcome($event); settingsTab = 'controls'; settingsOpen = true"
  />
  <!-- Under the welcome screen too: its aircraft loads meanwhile. Not in VR, which has a menu of its own (useVrSession.ts). -->
  <StartMenu v-if="startMenuUp && !inVr" ref="startMenuRef" :inert="welcomeUp || starting" :class="{ starting }" :initial="profile.flight" :realism="realismOf(profile)" :progress="profile.progress"
    :places="placeCatalog"
    :closable="canReturn" :after-run="hasFlown" :first-visit="firstVisit" :switch-bound="!!mapping?.flightMode"
    :switch-level="status.assistBySwitch ? status.assist : undefined" :pad-hints="!!pad?.standard" @fly="flyFromMenu" @resume="resumeWith" @change="pickAssist" @configure="setupFor = $event" @settings="settingsOpen = true" @close="flying = true"
    :recordings="!!recordings" @save-recording="saveRecording" @open-recording="openRecording().catch(reportAsyncError)"
    @loading="menuLoading" @chosen="menuChose"
  />

  <PoiPreviewHud
    v-if="previewSlug"
    :stats="previewStats"
    v-model:view="view"
    :free-camera="previewFreeCamera"
    :telemetry="previewTelemetry"
    :layers="previewLayers"
    :graphics="previewGraphics"
    :preset="previewPreset"
    :read-metrics="readPreviewMetrics"
    @update:free-camera="setPreviewFreeCamera"
    @update:telemetry="setPreviewTelemetry"
    @update:layer="setPreviewLayer"
    @set-preset="setPreviewPreset"
    @set-shadows="setPreviewShadows"
    @set-season="setPreviewSeason"
    @refresh-trees="refreshPreviewTrees"
    @focus-trees="focusPreviewTrees"
    @reset-camera="renderer?.resetFreeCamera([0, 0, 0])"
    @focus-point="focusPreviewPoint"
    @reload="reloadPreview"
    @exit="exitPreview"
  />

  <GogglesBell
    v-if="gogglesNeed && flying && !previewSlug && !settingsOpen" :need="gogglesNeed"
    @full="fullLandscape().catch(reportAsyncError)" @off="changeGraphics({ ...profile.graphics, goggles: 'off' })"
  />

  <InGameMenu
    v-if="flying && !previewSlug && buttonsShown" v-model:view="view" v-model:speed="speed"
    :speeds="SPEEDS" :fpv="flownFpv" :views="flownViews" :training="inLesson" :race="inRace" :mission="inMission"
    :pause-note="pauseNote ? (startPauses() ? t.training.banners.pause(t.training.how.menuStart) : t.training.pauseNote) : undefined" :assist="inRace ? undefined : flownLevel" :assist-by-switch="status.assistBySwitch"
    @menu="flying = false" @reset="playerReset" @cycle-assist="cycleAssist"
  />

  <DebugPanel v-if="debug && flying && !previewSlug" :state="() => session.aircraft.state" :controls="controls" />


  <EyeViews :split="gogglesOn">
    <Osd
      v-if="(flying && !previewSlug) || editingLayout" :osd="osdShown" :aircraft="osdAircraft" :editing="editingLayout" :view="view"
      :hide-crash="inLesson || inMission" :race-crash="raceCrash" :lesson="inLesson"
      :leaving="leavingLayout" :race="inRace && !raceDone ? raceNow : undefined" :race-pb="racePb?.bestLap"
      :stick-mode="profile.stickMode"
      :flaps-lever="touchable && flownFlaps && !lessonMinimal && !gogglesOn" :turtle-inputs="turtleInputs"
      :corner-taken="helpShown ? (pad && controllerActive ? 82 : 42) : 0"
      @flaps="stepFlaps" @turtle="flipOver"
      @move="moveOsdItem" @scale="scaleOsdItem" @reset="resetOsdLayout" @done="finishLayout"
      @category="layoutPick = $event"
      @exit="exitLayout" @discard="discardLayout" @keep="leavingLayout = false"
    >
      <!-- See the layout over every camera view. -->
      <template #actions><ViewButton v-model="view" :fpv="flownFpv" :views="flownViews" /></template>
    </Osd>
    <output v-if="hint" class="hint" :class="{ lesson: inLesson }">{{ hint }}</output>
    <div v-else-if="starting && !flying" class="hint loading">
      <span role="status">{{ t.inGame.starting }}</span>
      <button @click="cancelStart">{{ t.inGame.cancelStart }}</button>
    </div>
    <Live><TrainingHud
      v-if="flying && trainingSnapshot" :snapshot="trainingSnapshot"
      :input-kind="trainingInputKind" :stick-mode="profile.stickMode" :under-note="pauseNote" :asking="vrAsk"
      @retry-step="retryTrainingStep" @restart-lesson="replayLesson" @skip-step="skipTrainingStep"
    /></Live>
    <Live><RaceHud v-if="flying && raceSnapshot && !raceDone && !raceLoading" :snapshot="raceSnapshot" /></Live>
    <Live><MissionHud v-if="flying && missionSnapshot && shownMission && !missionDone" :mission-id="missionId" :mission="shownMission" :snapshot="missionSnapshot" :assist="status.assist" :flaps="flapText" @level="pickLevel" /></Live>
    <Live><OnScreenSticks
      v-if="showSticks && !replay" :mode="profile.stickMode" :touchable="touchable && !gogglesOn"
      :hints="trainingStickHints" :speed-state="trainingSnapshot?.speedState ?? null"
      :steer-cue="steerCue" :keyed="trainingInputKind === 'keyboard'"
      @move="(side, x, y) => (touch.sticks[side] = { x, y })"
    /></Live>
  </EyeViews>

  <Live><FlightReplay
    v-if="replay && flying" v-model:at="replayAt" v-model:from="replayFrom" v-model:to="replayTo" v-model:playing="replaying"
    :recording="replay.recording" @save="saveReplay" @close="closeReplay"
  /></Live>


  <div v-if="flying && !checklistOpen && realisticPlane && buttonsShown" class="start-controls">
    <button v-if="startEngine" @click="setSwitch('engineStop', 0)">{{ t.startEngine }}</button>
    <button v-if="taxiing || parked" @click="setSwitch('parkingBrake', parked ? 0 : 1)">
      {{ parked ? t.releaseBrake : t.osd.parkingBrake }}
    </button>
  </div>

  <Live><TrainingSummary
    v-if="flying && trainingSnapshot?.resultShown"
    :snapshot="trainingSnapshot" :unlocked="trainingUnlocked"
    :best="profile.progress.tutorials[trainingSnapshot.tutorialId]"
    @replay="replayLesson" @next="startNextLesson" @menu="flying = false"
  /></Live>

  <Checklist
    v-if="flownChecklist" :key="startNumber" v-show="flying && checklistOpen" :kind="flownChecklist" :keys="onComputer ? profile.keys : undefined"
    @close="checklistOpen = false"
  />
  <BuildTag v-if="!gogglesOn" />
  <div v-if="flying && (raceLoading || groundLoading || sceneryLoading)" class="race-loading" role="status">{{ raceLoading ? t.race.loading : t.starts.loading }}</div>
  <RaceSummary
    v-if="flying && race.getRunner() && raceDone" :track="raceName"
    :laps="race.getRunner()!.laps(RACER)" :result="race.getRunner()!.result(RACER)" :best="race.getRunner()!.bestLap(RACER)"
    :pb="racePb" :new-best="raceNewBest"
    @again="restartRace" @menu="flying = false"
  />
  <Live><MissionSummary
    v-if="flying && missionSnapshot && missionDone" :mission-id="missionId" :snapshot="missionSnapshot"
    @again="restartMission" @menu="flying = false"
  /></Live>

  <AircraftSetupScreen
    v-if="setupAircraft" :aircraft="setupAircraft" :setup="profile.setups[setupAircraft.id] ?? {}"
    @change="changeSetup(setupAircraft.id, $event)" @close="setupFor = null"
  />
  <SettingsScreen
    v-if="settingsOpen" v-model:tab="settingsTab" :profile="profile" :usage-on="usageOn" :device-id="pad?.id ?? ''" :device-name="padName"
    :device-key="pad?.calibration ?? ''" :show-keyboard="onComputer" :account-user="accountUser" :in-use="canReturn ? profile.flight : undefined"
    :devices="pads" :device-index="pad?.index" @select-controller="selectPad"
    @account-change="setSignedInAccount" @sync-account="syncingProfileStore.syncNow(profile)"
    @use-controller="useController" @delete-controller="deleteController" @import-controller="importController"
    @close="settingsOpen = false" @language="changeLanguage" @telemetry="changeTelemetry" @restart-in-place="changeRestartInPlace" @vr-power="changeVrPower" @race-guide="changeRaceGuide" @race-ghost="changeRaceGhost" @show-welcome="changeShowWelcome" @look-mode="changeLookMode" @real-battery="changeRealBattery" @wind="changeWind" @realism="changeRealism" @cold-start="changeColdStart" @skip-controls-intro="changeSkipControlsIntro" @lesson-stick-help="changeLessonStickHelp" @vibration="changeVibration" @mouse-flight="changeMouseFlight" @sound-volume="changeSoundVolume"
    @touch="changeTouch" @calibrate="calibrating = true" @graphics="changeGraphics" @osd="changeOsd" @edit-layout="editLayout"
    @keys="changeKeys" @key-rates="changeKeyRates" @stick-mode="changeStickMode"
  />

  <VrChoice v-if="vrAsk && flying && !settingsOpen" :entering="vrEntering" @enter="enterVrAsked" @flat="vrAsk = false" />
  <button v-else-if="vrReady && flying && !inVr" class="vr-enter" @click="startVr">{{ t.enterVr }}</button>

  <!-- Not over the settings, where it would cover the controller's own buttons. -->
  <!-- One at a time. A controller that must be set up comes first; the question before a mere check of its controls, as a
       controller can answer only the question. -->
  <UsageBar
    v-if="usageBarShown && !(suggestCalibration && !padKnown)" ref="usageBarRef" :class="{ 'over-menu': startMenuUp, 'by-sticks': showSticks }"
    @choose="changeTelemetry"
  />
  <aside v-else-if="suggestCalibration && !settingsOpen" ref="padNote" class="calibrate-prompt" :class="{ 'over-menu': startMenuUp }" role="alert">
    <span>{{ knownPrompt }}</span>
    <button @click="calibrating = true">{{ padKnown ? t.knownController.check : t.calibrate }}</button>
    <button v-if="padKnown?.flies" @click="keepKnown">{{ t.knownController.keep }}</button>
    <button @click="laterFor.add(pad!.key)">{{ t.later }}</button>
  </aside>
  <aside v-else-if="padAdvice && !settingsOpen" ref="padNote" class="calibrate-prompt" :class="{ 'over-menu': startMenuUp }" role="status">
    <span>{{ padAdvice.text }}</span>
    <button @click="adviceSeen.add(pad!.key)">{{ t.knownController.gotIt }}</button>
  </aside>
  <aside v-else-if="headsetTip && !vrAsk" class="calibrate-prompt top small" role="status">
    <span>{{ t.inGame.headsetFly(vrReady) }}</span>
    <button @click="headsetTipSeen = true">{{ t.knownController.gotIt }}</button>
  </aside>

  <ControllerDialog
    v-if="calibrating && pad" :device-id="pad.id" :device-key="pad.key" :index="pad.index" :info="pad.info" :axes="pad.axes"
    :saved="padConfig ?? padKnown?.profile" :from-database="!!padKnown" :others="otherControllers" :stick-mode="profile.stickMode" @stick-mode="changeStickMode"
    :category="findAircraft(profile.flight.aircraft)?.category ?? 'airplane'"
    :devices="pads" @save="saveCalibration" @close="calibrating = false" @pick="setUpController"
  />

  <ControllerConnect v-if="calibrating && !pad" @exit="calibrating = false" />

</template>

<style>
html, body, #app { height: 100%; margin: 0; overflow: hidden; overscroll-behavior: none; }
canvas { width: 100%; height: 100%; display: block; touch-action: none; }
.no-buttons body > div:not(#app) .tab { display: none; }
.calibrate-prompt {
  position: fixed; left: 50%; bottom: max(16px, env(safe-area-inset-bottom)); transform: translateX(-50%);
  z-index: 9; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 12px;
  width: max-content; max-width: calc(100% - 32px); box-sizing: border-box; padding: 10px 14px;
  border-radius: 8px; background: #000d; color: #fff; font: 14px/1.4 system-ui, sans-serif;
}
.calibrate-prompt button {
  min-height: 32px; padding: 0 14px; font: inherit; color: #eef3f7; background: #17222e;
  border: 1px solid #6fd0ff; border-radius: 8px; cursor: pointer;
}
/* In flight with the on-screen sticks: at the top, clear of them. */
.calibrate-prompt.top { bottom: auto; top: max(calc(64px + env(safe-area-inset-top)), calc(var(--card-bottom, 0px) + 8px)); }
/* A hint, not a question: smaller. */
.calibrate-prompt.small { padding: 6px 10px; font-size: 13px; gap: 6px 10px; }
.calibrate-prompt.small button { min-height: 28px; padding: 0 10px; font-size: 13px; }
/* Over the start menu: above its bar, so it never covers Fly (StartMenu.vue, .bar). */
.calibrate-prompt.over-menu { bottom: calc(92px + env(safe-area-inset-bottom)); }
@media ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  .calibrate-prompt.over-menu { bottom: calc(64px + env(safe-area-inset-bottom)); }
}
/* A window takes the focus itself as it opens (ui/windows.ts). */
[aria-modal="true"]:focus { outline: none; }
/* Worked with a controller: always shown where it is, also after a mouse was used. */
[data-pad-nav] [aria-modal="true"] :focus, [data-pad-nav] .calibrate-prompt :focus { outline: 3px solid #6fd0ff; outline-offset: 2px; }
/* Beside the controller icon (ControllerStatus) while a controller flies, else in its place. */
.controls-help {
  position: fixed; z-index: 4; width: 34px; min-height: 34px; height: 34px; padding: 0; border: 0; border-radius: 8px;
  top: max(8px, env(safe-area-inset-top)); right: max(8px, env(safe-area-inset-right));
  background: #0006; color: #eef3f7; font: 700 18px/1 system-ui, sans-serif; cursor: pointer;
}
.controls-help.beside { right: calc(max(8px, env(safe-area-inset-right)) + 40px); }
@media (max-width: 500px) { /* the quick buttons reach that far */
  .controls-help.beside { right: max(8px, env(safe-area-inset-right)); top: calc(max(8px, env(safe-area-inset-top)) + 40px); }
}
.vr-enter { position: fixed; right: 16px; top: 50%; z-index: 9; min-height: 44px; padding: 0 18px; }
kbd {
  display: inline-block; min-width: 1.4em; margin-left: 0.5em; padding: 0 0.3em; box-sizing: border-box;
  border: 1px solid currentColor; border-radius: 4px; opacity: 0.7;
  font: 600 0.8em/1.4 system-ui, sans-serif; text-align: center;
}
/* Under a loading screen: Firefox hands over each frame of a canvas it might have to show, and the page waits for it. */
canvas.unseen { visibility: hidden; }
.race-loading {
  position: fixed; inset: 0; z-index: 7; display: flex; align-items: center; justify-content: center;
  background: #0b1016; color: #fff; font: 600 20px/1.4 system-ui, sans-serif;
}
.start-controls {
  position: fixed; top: 13%; left: 50%; transform: translateX(-50%); z-index: 6;
  display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; width: max-content; max-width: 95vw;
}
.start-controls button {
  background: #101923ed; color: white; border: 1px solid #ffffff70; border-radius: 10px;
  padding: 12px 16px; font: 600 15px system-ui; white-space: nowrap;
}
.hint {
  position: fixed; left: 50%; top: max(22%, calc(var(--card-bottom, 0px) + 8px)); transform: translateX(-50%); z-index: 7; pointer-events: none;
  padding: 8px 14px; border-radius: 8px; background: #000a; color: #fff;
  font: 600 15px/1.4 system-ui, sans-serif; font-variant-numeric: tabular-nums;
}
/* Upright, under a mission's card and the flight data below it. */
@media (orientation: portrait) { .hint { top: max(22%, calc(var(--card-bottom, -170px) + 170px)); } }
/* The menu waits while the flight loads. */
.starting::after { content: ''; position: fixed; inset: 0; z-index: 6; background: #0008; }
.hint.loading { background: #0d141c; display: flex; align-items: center; gap: 14px; pointer-events: auto; }
.hint.loading button {
  min-height: 40px; padding: 0 14px; font: inherit; color: inherit; background: #17222e; border: 1px solid #2c3d4e; border-radius: 8px; cursor: pointer;
  animation: late 0s 1.5s both; /* most flights are up before anybody would */
}
@keyframes late { from { visibility: hidden; } }
/* Clear of the lesson's card at the top. */
.hint.lesson { top: max(34%, calc(var(--card-bottom, 0px) + 8px)); }
@media (orientation: landscape) and (max-height: 500px) { .hint.lesson { top: 52%; } }
.graphics-error {
  position: fixed; inset: 0; z-index: 100; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 12px; padding: 24px;
  background: #000c; color: #fff; font: 15px/1.5 system-ui, sans-serif; text-align: center;
}
.graphics-error p { max-width: 420px; margin: 0; }
.graphics-error button { min-height: 40px; padding: 0 20px; font-size: 15px; }
</style>
