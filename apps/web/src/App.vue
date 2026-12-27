<script setup lang="ts">
import { bugOpen, bugSources } from './platform/bugReport';
import { FLIGHT_LOG, FRAME_RATE } from './platform/devFeatures';
import { inAndroidApp, readHeat, type Heat } from './platform/androidApp';
import { reportAsyncError } from './platform/errors';

import {
  computed, defineAsyncComponent, nextTick, onBeforeUnmount, onErrorCaptured, onMounted, reactive, ref, shallowRef, watch, watchEffect,
} from 'vue';
import { checklistFor } from '@f-light/core/checklists';
import { selectRealism } from '@f-light/core/profile';
import { ComponentAirplane } from '@f-light/core/airplane';
import { Helicopter } from '@f-light/core/helicopter';
import { windIn, type WindSetting } from '@f-light/core/wind';
import { touch as newTouch } from '@f-light/core/world';
import { inUnits, osdClock } from '@f-light/core/instruments';
import { AUX_CONTROLS, CONTROL_NAMES, controlsByChannel, defaultMenuChannel, NEUTRAL, STANDARD_START, sticksFor, toStick, type AuxName, type ControlName, type Controls, type InputName, type StickMode } from '@f-light/core/input';
import { isAhead, lookAhead, stepLook, turnLook, type LookMode } from '@f-light/core/look';
import { rotate, setVec, type Quat, type Vec3 } from '@f-light/core/math';
import type { KeyBindings, KeyRates, KeySwitch } from '@f-light/core/keys';
import { layoutOf } from '@f-light/core/telemetry';
import {
  AIRCRAFT, createFlightModel, findAircraft, hasFlaps, isFlyable, type AircraftCategory, type AircraftSpec, type AirplaneLook,
  raceViewOf, startViewOf, viewsOf,
} from '@f-light/core/aircraft';
import { pilotBeside, pilotOnGround, type MapAnchor } from '@f-light/core/map';
import { heightFrom, chosenStart, startKindOf, usualStart } from '@f-light/core/starts';
import { terrainReach } from '@f-light/core/terrain';
import { findMap } from '@f-light/core/maps';
import { isShown } from '@f-light/core/release';
import { CRASH_RESET, FlightSession } from '@f-light/core/session';
import { AIRPLANE_RESPAWN_SPEED, RaceRunner, type RaceSnapshot } from '@f-light/core/race/runner';
import { parseMapObjects, type MapObjects } from '@f-light/core/props';
import { raceMap } from '@f-light/core/race/scenery';
import { findTrack, isTestTrack, loadModels, raceAircraft, setTestTrack } from './platform/courseContent';
import { parseTrack } from '@f-light/core/race/track';
import { readTestTrackHash } from '@f-light/core/editor/testRun';
import { findMission, missionFor } from '@f-light/core/mission/missions';
import { MissionRunner, withEngineOut, type MissionSnapshot } from '@f-light/core/mission/runner';
import { ghostPose, LapRecorder, type Ghost } from '@f-light/core/race/recording';
import { gateMiddle, gateSolids } from '@f-light/core/gates';
import { stallWarning, type AircraftState } from '@f-light/core/flightModel';
import { ASSIST_LEVELS, DEFAULT_ASSIST, isAssistLevel, type AssistLevel } from '@f-light/core/assist';
import { defaultProfile, type ControllerProfile, type Profile, type RaceGuide, type TouchMode, type VrPower } from '@f-light/core/profile';
import type { PowerNow } from '@f-light/core/power';
import type { AchievementSpec } from '@f-light/core/achievements';
import { syncAchievements } from '@f-light/core/gameAccount';
import { findLesson, nextLessonInTrack } from '@f-light/core/lessons';
import {
  raceKey, recordRaceResult, recordTutorialCompletion, recordTutorialScore, recordTutorialStep,
} from '@f-light/core/progress';
import { TrainingRunner, type ResolvedSpawn, type TrainingSnapshot } from '@f-light/core/training';
import { findTutorial } from '@f-light/core/tutorials';
import { applySetup, withSetup, type AircraftSetup } from '@f-light/core/setup';
import {
  FOV_RANGE, FRAME_RATE_SECONDS, emptyOsdLayout, frameRateVerdict, groundZoom, heldAt30, lowerPreset, presetOf, withPreset, type GraphicsPreset, type GraphicsSettings,
  type Orientation, type OsdPlacement, type OsdSettings, type PlacedOsdItem, type Season,
} from '@f-light/core/settings';
import { syncingProfileStore } from './platform/syncProfileStore';
import { fetchSession, linkTelemetryInstall, type AccountUser } from './platform/account';
import { loadGhost, saveGhost } from './platform/ghostStore';
import { localGameAccount } from './platform/gameAccount';
import { useGamepad } from './input/gamepad';
import { createControlCalls, type ControlCall } from './input/controlCalls';
import { buzz, type Buzz } from './input/haptics';
import { createKeyboard, FLAP_NOTCHES, typing } from './input/keyboard';
import { createMouse } from './input/mouse';
import Checklist from './ui/Checklist.vue';
import { createInputs } from './input/sources';
import { createXrRemotes, xrRemotes } from './input/xrRemotes';
import { canEnterVr, enterVr } from './render/xr';
import { createDroneFrames } from './ui/osd/droneFrame';
import type { VrCard, VrLine, VrRemoteCue } from './render/xrPanels';
import type { RemoteHand, RemotePart } from './render/xrRemotesDrawing';
import type { VrRadio } from './render/xrRadio';
import { raceDelta, raceTime } from './ui/raceTime';
import { flightRows } from './ui/osd/flightRows';
import { createTouchSticks } from './input/touch';
import { deviceMemory, guessPreset, isHeadset, prefersTouch } from './platform/device';
import { createFrameStats } from './platform/frameStats';
import { createViewCosts } from './platform/viewCosts';
import { browserSummary, keepReport, reportError, setTelemetryEnabled, telemetryInstallId, track } from './platform/telemetry';
import { crashCrumb, describeError } from './platform/errors';
import { debug, errorLog } from './platform/debug';
import { ControlWatch } from '@f-light/core/controlWatch';
import { nextView, startRenderer, VIEWS, type DebugLayers, type Renderer, type ScreenPoint, type ShaderFailure, type View } from './render/scene';
import { treeShape } from '@f-light/core/trees';
import { loadTerrain, loadTreeFile } from './render/field';
import { createStartPillar, type StartPillar } from './render/lightPillar';
import { createMissionMarkers, type MissionMarkers } from './render/missionMarkers';
import { catalogFor, clearPlaceCache, loadPlaceCatalog, resolveMap, type PlaceCatalog, type ResolvedPlaceEntry } from './platform/places';
import type { PreviewStats } from './dev/PoiPreviewHud.vue';
import { i18n, setLanguage, signedDegrees, t } from './i18n';
import ControllerDialog from './ui/ControllerDialog.vue';
import { achievementLabel } from './ui/achievementLabel';
import { browserAdvice } from './ui/browserAdvice';
import { correctedSticks } from '@f-light/core/controllers/defaults';
import { mappingInMode } from '@f-light/core/profile';
import { knownFor } from './input/knownControllers';
import ControllerConnect from './ui/ControllerConnect.vue';
import ControllerStatus from './ui/ControllerStatus.vue';
import ControlsCard from './ui/ControlsCard.vue';
import { hotasPartsOf, joyconPartsOf, switchProPartsOf, xboxPartsOf } from './ui/xboxParts';
import Live from './ui/Live.vue';
import Osd from './ui/osd/Osd.vue';
import DebugPanel from './ui/DebugPanel.vue';
import SettingsScreen, { type SettingsTab } from './ui/SettingsScreen.vue';
import { tapWhileHolding } from './platform/tapWhileHolding';
import { createViewGestures } from './platform/zoom';
import StartMenu, { type FlightChoice } from './ui/StartMenu.vue';
import WelcomeScreen from './ui/WelcomeScreen.vue';
import AircraftSetupScreen from './ui/AircraftSetup.vue';
import { FastForwardSticks } from '@f-light/core/fastForward';
import { controls, radioScreen, raw, status } from './ui/live';
import { inputLabel } from './ui/inputLabel';
import { flapsInput, keyHints, keyLabel } from './ui/keyHints';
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
import { tagCopy, trainingCopy, type TrainingInputKind } from './ui/trainingCopy';
import TrainingSummary from './ui/TrainingSummary.vue';
import RaceHud from './ui/RaceHud.vue';
import { createFlightRecordings, downloadRecording } from './dev/flightRecordings';
import { cutRecording, recordedAt, recordingGhost, recordingSpan, type FlightRecording } from '@f-light/core/flightRecording';
import BuildTag from './ui/BuildTag.vue';
import RaceSummary from './ui/RaceSummary.vue';
import MissionHud from './ui/MissionHud.vue';
import MissionSummary from './ui/MissionSummary.vue';
import { knownModelName, savedControllerLabel } from './ui/controllerName';
import { guardBackButton, pressEscape } from './platform/backButton';
import { onBackground } from './platform/background';
import { keepSaves } from './platform/storage';
import { keepScreenOn } from './platform/wakeLock';
import { canFullscreen, fullLandscape, fullscreen, onFullscreenLeft } from './ui/fullscreen';
import EyeViews from './ui/EyeViews.vue';
import GogglesBell, { type GogglesNeed } from './ui/GogglesBell.vue';
import { useMedia } from './ui/osd/layout';
import { coverTurntable } from './ui/turntable';

/** The aircraft was put somewhere (any reset): a race must not count gates across the jump. */
let movedByReset = false;
// The game rules live in core (session.ts); this file only shows them and feeds them input.
const session = new FlightSession(findMap(undefined), createFlightModel(findAircraft('cadet')!.flight!), () => {
  inputs.reset();
  movedByReset = true;
});

const canvas = ref<HTMLCanvasElement>();
const canvasKey = ref(0); // a new canvas for a new renderer: WebGL fixes antialias per canvas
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
const shownView = (): View => (session.aircraft.state.crashed && view.value === 'cockpit' ? 'chase' : view.value);
// From the ground view the aircraft must stay in sight: a smaller flying area.
watch(view, (v) => { session.standing = v === 'ground'; }, { immediate: true });
// Looking around (core look.ts): the look controls turn the view; left alone it goes back to
// straight ahead after a moment, and at once with Reset view, another view or a reset.
let viewLook = lookAhead();
let lookHeld = false; // by a finger on the view: it stays where that puts it
function recentreView() {
  viewLook = lookAhead();
  renderer?.setLook(viewLook);
  if (inVr.value) renderer?.recentreVr(); // in the headset: back to the seat, straight ahead
}
watch(view, recentreView);
const profile = ref<Profile>(defaultProfile());
const settingsOpen = ref(false); // pauses the simulation while open
const controlsOpen = ref(false); // what each control does, looked up in flight: it pauses too
const settingsTab = ref<SettingsTab>('general');
const editingLayout = ref(false); // dragging OSD elements around; also paused
const calibrating = ref(false);
const laterFor = reactive(new Set<string>()); // controllers whose calibration prompt was put off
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
/** The welcome message, before the start menu: at each start till the player turns it off. */
const welcomeUp = ref(false);
/** The start menu covers the whole screen: the 3D view is not drawn under it. */
const startMenuUp = computed(() => loaded.value && !flying.value && !editingLayout.value);

/** The flight ran last frame: not paused, no menu over it. */
let flightRuns = false;
const {
  pad, pads, select: selectPad, active: padActive, config: padConfig, mapping, name: padName, source: padSource,
  known: padKnown, flown: flownPad, selectedPad,
} = useGamepad(profile, powerNow);
/** What power on a controller that does not hold it depends on (KeptPower). */
function powerNow(): PowerNow {
  const a = flown.value ? findAircraft(flown.value) : undefined;
  return {
    airplane: a?.category === 'airplane' ? a.scale : null, running: flightRuns,
    rate: profile.value.keyRates.throttle, sprung: powerSprings(),
  };
}
// That controller went away: its setup closes. One connecting while the setup waits for it opens it.
watch(() => pad.value?.id, (id, was) => { if (was && id !== was) calibrating.value = false; });
const radioActive = computed(() => padActive.value);
// On a computer the keys are shown on screen and can be changed in the settings; on phones
// and headsets too, once one of them is pressed (a keyboard is connected): a phone's volume
// buttons and its own keyboard, in a text field, press keys as well.
const onComputer = ref(!prefersTouch() && !isHeadset());
// Only a real key: the back button presses Esc for the game (platform/backButton.ts).
const keyPressed = (e: KeyboardEvent) => {
  if (!e.isTrusted || typing(e) || !Object.values(profile.value.keys).includes(e.code)) return;
  onComputer.value = true;
  removeEventListener('keydown', keyPressed);
};
if (!onComputer.value) addEventListener('keydown', keyPressed);
watchEffect(() => { keyHints.value = onComputer.value ? profile.value.keys : null; });
watchEffect(() => {
  const lever = radioActive.value ? mapping.value?.flaps : undefined, key = profile.value.keys.flapsDown;
  flapsInput.value = lever && pad.value ? inputLabel(lever, pad.value.axes) : onComputer.value && key ? keyLabel(key) : '';
});
// A controller with no calibration yet: new, or the first time the game is opened with it.
const suggestCalibration = computed(() =>
  loaded.value && !welcomeUp.value && !!pad.value && (!mapping.value || !!padKnown.value) && !calibrating.value
  && !editingLayout.value && !laterFor.has(pad.value.key));
// A controller the database knows (docs/CONTROLLER_DB.md, "At runtime"): it flies with the
// known setup at once and the prompt asks to check it; a guess opens the setup from it.
const knownPrompt = computed(() => {
  const k = padKnown.value;
  if (!k) return t.newController(padName.value);
  if (k.template) return t.knownController.standard(padName.value);
  const name = knownModelName(k.match);
  return k.flies ? (k.match.reasons.some((r) => r.startsWith('-')) ? t.knownController.close : t.knownController.exact)(name)
    : t.knownController.guess(name);
});
// A controller with known problems in this browser that another browser or the desktop app
// avoids (the database's issues): said once per controller and visit, after the setup prompt.
const adviceSeen = reactive(new Set<string>());
/** A headset's flat browser with no controller: how to fly, once a visit (the remotes fly only in VR). */
const headsetTipSeen = ref(false);
const headsetTip = computed(() => isHeadset() && flying.value && !inVr.value && !pad.value && !headsetTipSeen.value);
/** Seconds the headset notice stays before it closes by itself. */
const HEADSET_TIP_SECONDS = 10;
let headsetTipTimer: ReturnType<typeof setTimeout> | undefined;
watch(headsetTip, (shown) => {
  clearTimeout(headsetTipTimer);
  if (shown) headsetTipTimer = setTimeout(() => { headsetTipSeen.value = true; }, HEADSET_TIP_SECONDS * 1000);
});
const padAdvice = computed(() => {
  const p = pad.value;
  if (!loaded.value || welcomeUp.value || !p || adviceSeen.has(p.key) || suggestCalibration.value || calibrating.value) return null;
  return browserAdvice(knownFor(p, profile.value.stickMode)?.match.model.id ?? null, p.key);
});
/** Keeps the known setup as the player's own, without opening the setup. */
function keepKnown() {
  const p = pad.value;
  const c = padConfig.value;
  if (!p || !c?.mapping) return;
  profile.value.controllers[p.calibration] = withProduct(c);
  save();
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
// The VR test (dev only, ?xr=1): immersive VR in the Ground, Cockpit or Onboard view (no
// Chase, for motion sickness), flying with the Quest's hand remotes or any controller
// (input/xrRemotes.ts, render/xr.ts).
const xrTest = new URLSearchParams(location.search).get('xr') === '1' && (import.meta.env.DEV || debug);
const xrSource = createXrRemotes(() => profile.value, () => xrTest, powerNow);
const vrReady = ref(false);
const inVr = ref(false);
let vr: Awaited<ReturnType<typeof enterVr>> | null = null;
/**
 * The flat screen's graphics while in VR, put back when VR ends; and VR's own, as lowered for
 * the headset's frame rate (checkFrameRate), for the next time in this visit.
 */
let flatGraphics: GraphicsSettings | null = null;
let vrGraphics: GraphicsSettings | null = null;
// On a computer with no headset, an emulated Quest 3 in the window (render/xrEmulator.ts).
const xrEmulated = () => import.meta.env.DEV ? import('./render/xrEmulator').then((m) => m.installXrEmulator()) : Promise.resolve();
if (xrTest) xrEmulated().then(canEnterVr).then((ok) => { vrReady.value = ok; }).catch(reportAsyncError);
let enteringVr = false; // a second press while the headset asks
async function startVr() {
  if (!renderer || inVr.value || enteringVr) return;
  enteringVr = true;
  reportFrames(); // what was measured belongs to the flat screen
  try {
    vr = await enterVr(renderer.scene, null, () => {
      reportFrames(); // while vr is still set: the report is VR's
      xrSource.detach();
      if (flatGraphics && flatGraphics !== profile.value.graphics) {
        vrGraphics = profile.value.graphics;
        applyGraphics(flatGraphics).catch(reportAsyncError);
      }
      flatGraphics = null;
      renderer?.setVr(null);
      inVr.value = false;
      vrGuideOpen.value = false;
      vr = null;
    }, undefined, 'local');
    xrSource.attach(vr.session);
    renderer.setVr(vr);
    inVr.value = true;
    showVrPadTip();
    vrStickWasPad = null;
    vrCarried = null;
    vrWithPad.value = false; // the first frame says (stepVrPanels)
    // With a gamepad or a radio set up the remotes may be asleep: their guide waits for a visit without.
    // "How to fly" shows the remotes itself, one control at a time: the guide waits for another flight.
    if (!profile.value.vrGuideSeen && !padActive.value && trainingSnapshot.value?.hud !== 'minimal') openVrGuide();
    flatGraphics = profile.value.graphics;
    if (vrGraphics) applyGraphics(vrGraphics).catch(reportAsyncError);
  } catch (e) {
    reportError({ level: 'error', code: 'vr_start', message: describeError(e) });
    showHint(t.inGame.vrFailed, FAILED_MS);
  } finally {
    enteringVr = false;
  }
}
// In VR (render/xrPanels.ts) the page is not seen: the flight readouts and an alert on a board
// below the view, a lesson's step or a race's clock on a card beside them, and a menu over the
// paused flight (the Menu control opens and closes it, as on the flat screen) or a finished
// lesson or race. Either stick up and down picks; a remote's trigger, or the stick pushed
// right, chooses. The first time in VR (and from the pause menu) the remotes' guide shows,
// the flight held, till a trigger is pulled.
type VrItem = 'resume' | 'reset' | 'retryStep' | 'skipStep' | 'stickHelp' | 'view' | 'resetView' | 'boards' | 'guide' | 'leave' | 'next' | 'replay' | 'again';
const vrGuideOpen = ref(false);
/**
 * In VR, flying with a gamepad or a radio and not the remotes: the one last moved, or the only
 * one there (the remotes asleep). The lesson's words and drawings then name its sticks.
 */
const vrWithPad = ref(false);
function noteVrController() {
  if (!padActive.value) vrWithPad.value = false;
  else if (!xrRemotes.value.length || padButtonHeld()) vrWithPad.value = true;
  else if (xrRemotes.value.some((r) => (r.values[r.axes] ?? 0) > 0.7)) vrWithPad.value = false; // a trigger pulled
  else if (inputs.isActive(padSource) !== inputs.isActive(xrSource)) {
    // Whose stick moved last, once: a button since then stands.
    const padMoved = inputs.isActive(padSource);
    if (padMoved !== vrStickWasPad) vrWithPad.value = vrStickWasPad = padMoved;
  }
}
let vrStickWasPad: boolean | null = null;
/** A standard gamepad's button held, the triggers left out (they may rest a little pulled). */
function padButtonHeld() {
  const p = pad.value;
  return !!p?.standard && !!navigator.getGamepads()[p.index]?.buttons.some((b, i) => b.pressed && i !== 6 && i !== 7);
}
/** A controller connected with no setup is silent in VR, its prompt on the page unseen: said on the readouts this long, s. */
const VR_PAD_TIP_SECONDS = 12;
let vrPadTipUntil = 0;
const showVrPadTip = () => { vrPadTipUntil = performance.now() + VR_PAD_TIP_SECONDS * 1000; };
watch(() => pad.value?.id, showVrPadTip);
/** Choosing in VR: a remote's trigger, a standard gamepad's A, or the bank stick to the right. */
function vrChoosePressed(input: Controls) {
  const p = pad.value;
  return input.roll > 0.6 || xrRemotes.value.some((r) => (r.values[r.axes] ?? 0) > 0.7)
    || (!!p?.standard && !!navigator.getGamepads()[p.index]?.buttons[0]?.pressed);
}
/** A trigger held as the guide opened does not close it. */
let vrGuideHeld = true;
function openVrGuide() {
  vrGuideOpen.value = true;
  vrGuideHeld = true;
}
/** What the guide names on the remotes: the flying controls, then every other action the setup binds. */
const XR_GUIDE_INPUTS: InputName[] = [...CONTROL_NAMES, ...(Object.keys(AUX_CONTROLS) as AuxName[])];
const guidePart = (name: InputName) => (t.vrGuide.parts as Partial<Record<InputName, string>>)[name] ?? t.auxControls[name as AuxName] ?? name;
/** Each part of a remote by its xr-standard channel (axes 2 and 3 the stick; buttons from 4: trigger, grip, -, stick press, X/A, Y/B; the Quest's Menu 16). */
const XR_PARTS: Record<number, RemotePart> = { 2: 'stick', 3: 'stick', 4: 'trigger', 5: 'grip', 7: 'stick', 8: 'low', 9: 'high', 16: 'system' };
/** The guide: both remotes drawn, each part named from the player's setup and the game's own uses. */
function vrGuide(): VrCard {
  const labels: Record<RemoteHand, Partial<Record<RemotePart, string[]>>> = { left: {}, right: {} };
  const add = (hand: string, part: RemotePart | undefined, text: string) => {
    if ((hand !== 'left' && hand !== 'right') || !part) return;
    const list = (labels[hand][part] ??= []);
    if (!list.includes(text)) list.push(text);
  };
  for (const name of XR_GUIDE_INPUTS) {
    for (const { hand, binding } of xrSource.bindings(name)) add(hand, XR_PARTS[binding.channel], guidePart(name));
  }
  for (const hand of ['left', 'right'] as const) {
    add(hand, 'trigger', t.vrGuide.parts.choose);
    add(hand, 'grip', t.vrGuide.parts.move);
  }
  const joined = (hand: RemoteHand) => Object.fromEntries(Object.entries(labels[hand]).map(([part, list]) => [part, list!.join(' · ')]));
  return {
    title: t.vrGuide.title, sub: '', head: { text: vrWithPad.value ? t.vrGuide.startPad : t.vrGuide.start, tone: 'ok' }, lines: [],
    sheet: {
      labels: { left: joined('left'), right: joined('right') },
      titles: { left: { top: t.vrGuide.leftTop, side: t.vrGuide.leftSide }, right: { top: t.vrGuide.rightTop, side: t.vrGuide.rightSide } },
    },
  };
}
/** The stick held up or down moves the pick once, then again this often, ms. */
const VR_REPEAT = 350;
let vrIndex = 0, vrMenuShown = '', vrMovedAt = 0, vrMoving = 0, vrChoosing = true;
/**
 * The menu's items: paused, or a lesson or race finished (TrainingSummary.vue's and
 * RaceSummary.vue's choices); none in flight.
 */
function vrItems(): VrItem[] {
  const lesson = trainingSnapshot.value;
  if (flying.value || raceDone.value || trainingComplete.value) {
    if (raceRunner && raceDone.value) return ['again', 'leave'];
    if (lesson?.phase !== 'lesson_complete') return [];
    return [...(lesson.grade.passed && lesson.nextTutorialId ? ['next' as const] : []), 'replay', 'leave'];
  }
  const steps = lesson && lesson.phase !== 'lesson_complete' ? ['retryStep', 'skipStep', 'stickHelp'] as const : [];
  return ['resume', 'reset', ...steps, 'view', 'resetView', ...(renderer?.vrBoardsMoved() ? ['boards' as const] : []), 'guide', 'leave'];
}
function vrItemLabel(item: VrItem) {
  if (item === 'resume') return t.inGame.resume;
  if (item === 'retryStep') return t.training.retryStep;
  if (item === 'skipStep') return t.training.skipStep;
  if (item === 'replay') return t.training.replay;
  if (item === 'again') return t.race.again;
  if (item === 'guide') return t.vrMenu.guide;
  if (item === 'boards') return t.vrMenu.boards;
  if (item === 'stickHelp') return t.vrMenu.stickHelp(profile.value.lessonStickHelp);
  if (item === 'next') {
    const id = trainingSnapshot.value?.nextTutorialId;
    const name = id && t.tutorials[id as keyof typeof t.tutorials]?.name;
    return name ? `${t.training.nextLesson} · ${name}` : t.training.nextLesson;
  }
  if (item === 'reset') return trainingSnapshot.value ? t.inGame.restartLesson : raceSnapshot.value ? t.inGame.restartRace : t.inGame.resetFlight;
  if (item === 'view') {
    const next = nextView(view.value, flownViews.value);
    return t.vrMenu.view(t.views[flownFpv.value && next === 'cockpit' ? 'fpv' : next]);
  }
  return item === 'resetView' ? t.auxControls.resetView : t.vrMenu.leave;
}
function vrAlert(): string | undefined {
  if (status.crashed && !trainingSnapshot.value) {
    return raceCrash.value ? t.crashedRace[raceCrash.value](status.resetIn, status.inWater) : t.crashed(status.resetIn, status.inWater);
  }
  if (status.turtle === 'flipping') return t.turtleMode;
  if (status.turtle === 'waiting') return t.upsideDown(turtleInputs.value);
  if (status.returnIn) return t.returnToField(status.returnIn);
  if (status.stall) return t.stall;
  if (status.rotorWarning) return t.rotorWarnings[status.rotorWarning];
  if (hint.value) return hint.value;
  return pad.value && !mapping.value && performance.now() < vrPadTipUntil ? t.vrMenu.padNotSetUp(padName.value) : undefined;
}
/** The OSD of a drone's or an RC helicopter's FPV view, as goggles show it, when the player has it on. */
const vrDroneFrames = createDroneFrames();
function vrDroneOsd() {
  if (view.value !== 'cockpit' || !flownFpv.value || !profile.value.osd.show.droneOsd) return undefined;
  return vrDroneFrames(osdAircraft.value, profile.value.osd.units);
}
/** A lesson's card on its board: its step as TrainingHud.vue shows it, or its result. */
/** What the lesson just finished unlocked, shown for a moment over its result. */
const VR_NEWS_MS = 7000;
let unlockedAt = 0;
function vrNews(): VrLine | undefined {
  if (!trainingUnlocked.value.length || performance.now() - unlockedAt > VR_NEWS_MS) return undefined;
  return { text: `${t.training.achievementUnlocked}: ${trainingUnlocked.value.map(achievementLabel).join(' · ')}`, tone: 'ok' };
}
function vrLesson(): VrCard | undefined {
  const s = trainingSnapshot.value;
  if (!s) return undefined;
  const withPad = vrWithPad.value;
  const copy = trainingCopy(
    s, trainingInputKind.value, profile.value.stickMode, withPad ? undefined : remoteCuesFor,
    !withPad ? undefined : startPauses() ? t.training.how.menuStart : t.training.how.menuRemote, // a radio has no Start
  );
  if (s.phase === 'lesson_complete') {
    const { grade } = s;
    const secs = Math.max(0, Math.round(s.elapsed));
    return {
      title: copy.lesson,
      sub: `${t.training.elapsed(`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`)} · ${t.training.attempts(s.attempts)}`,
      head: { text: `${grade.passed ? t.training.lessonComplete : t.training.lessonNotPassed} · ${grade.score}%`, tone: grade.passed ? 'ok' : 'bad' },
      lines: [
        { text: grade.passed ? t.training.passMark(grade.passScore) : t.training.passNeeded(grade.passScore), tone: 'dim' },
        ...grade.breakdown.map((item): VrLine => ({
          text: `${t.training.scoreLabels[item.labelKey as keyof typeof t.training.scoreLabels] ?? item.labelKey}: ${t.training.pointsOf(item.earned, item.possible)}`,
          tone: item.earned >= item.possible ? 'ok' : 'plain',
        })),
      ],
    };
  }
  const running = s.phase === 'running';
  if (s.hud === 'minimal') {
    // "Your controller": the action's name, the big message, the remote.
    const cues = running ? vrRemoteCues() : [];
    const banner = s.phase === 'failed' ? copy.fail : copy.banner;
    return {
      title: copy.prompt, sub: '', head: { text: '', tone: 'plain' }, banner: { text: banner, tone: s.phase === 'failed' ? 'bad' : 'plain' },
      lines: [],
      remotes: cues.length ? { cues, left: t.vrMenu.leftRemote, right: t.vrMenu.rightRemote, sticks: withPad && !showingPause.value } : undefined,
    };
  }
  const head: VrLine = s.phase === 'step_complete' ? { text: t.training.stepComplete, tone: 'ok' }
    : s.phase === 'failed' ? { text: s.failResetIn > 0 ? `${copy.fail} ${t.training.restartingIn(s.failResetIn)}` : copy.fail, tone: 'bad' }
      : { text: copy.prompt, tone: 'plain' };
  const cues = running ? vrRemoteCues() : [];
  // On the remotes, said as the drawing shows it (the throttle is on a trigger there).
  const cue = cues.length && !copy.cueOk && !withPad ? cues.map(remoteCueText).join(' · ') : copy.cue;
  const lines: VrLine[] = running ? [
    { text: cue, tone: copy.cueOk ? 'ok' : 'plain' },
    { text: copy.hint, tone: 'dim' },
    { text: copy.warning, tone: 'warn' },
    { text: copy.detail, tone: 'dim' },
  ].filter((line): line is VrLine => !!line.text) : [];
  return {
    title: copy.lesson, sub: `${copy.step} · ${copy.timer}`, head, lines, progress: running ? s.stepProgress : undefined,
    remotes: cues.length ? { cues, left: t.vrMenu.leftRemote, right: t.vrMenu.rightRemote, sticks: withPad } : undefined,
  };
}
/** A race's card: the clock, lap and gate as osd/OsdRace.vue shows them, or the results. */
function vrRace(): VrCard | undefined {
  const s = raceSnapshot.value;
  if (!s || !raceRunner) return undefined;
  if (raceLoading.value) return { title: raceName.value, sub: '', head: { text: t.race.loading, tone: 'dim' }, lines: [] };
  if (raceDone.value) {
    const result = raceRunner.result(RACER), laps = raceRunner.laps(RACER), best = raceRunner.bestLap(RACER);
    const pb = racePb.value;
    const lines: VrLine[] = [];
    if (raceNewBest.time || raceNewBest.lap) lines.push({ text: raceNewBest.time ? t.race.newBest : t.race.newBestLap, tone: 'ok' });
    if (pb?.bestTime !== undefined || pb?.bestLap !== undefined) {
      const parts = [pb.bestTime !== undefined ? raceTime(pb.bestTime) : '', pb.bestLap !== undefined ? `${t.race.bestLap} ${raceTime(pb.bestLap)}` : ''];
      lines.push({ text: `${t.race.personalBest}: ${parts.filter(Boolean).join(' · ')}`, tone: 'dim' });
    }
    if (laps.length > 1) {
      laps.forEach((lap, i) => lines.push({
        text: `${t.race.lapRow(i + 1)}: ${raceTime(lap.time)}${lap.void ? ` · ${t.race.voidLap}` : lap === best ? ` · ${t.race.bestLap}` : ''}`,
        tone: lap.void ? 'warn' : lap === best ? 'ok' : 'plain',
      }));
    }
    return {
      title: raceName.value,
      sub: result === undefined ? '' : t.race.total,
      head: result === undefined ? { text: t.race.notCounted, tone: 'bad' } : { text: `${t.race.finished} · ${raceTime(result)}`, tone: 'ok' },
      lines,
    };
  }
  const where = [t.race.lap(s.lap, s.laps), t.race.gate(s.gate, s.gates)];
  if (s.pilots > 1) where.push(t.race.position(s.position, s.pilots));
  const times: VrLine[] = [];
  if (s.lastLap !== null) times.push({ text: `${t.race.last} ${raceTime(s.lastLap)}`, tone: 'plain' });
  if (s.bestLap !== null) times.push({ text: `${t.race.best} ${raceTime(s.bestLap)}`, tone: 'plain' });
  if (s.delta !== null) times.push({ text: raceDelta(s.delta), tone: s.delta <= 0 ? 'ok' : 'warn' });
  if (racePb.value?.bestLap !== undefined) times.push({ text: `${t.race.pb} ${raceTime(racePb.value.bestLap)}`, tone: 'dim' });
  if (s.penalties > 0) times.push({ text: t.race.penalties(String(s.penalties)), tone: 'warn' });
  return { title: raceName.value, sub: where.join(' · '), head: { text: raceTime(s.time), tone: 'plain' }, lines: times };
}
/**
 * The lesson's control hint on the remotes: which hand's stick or trigger flies that control
 * and which way, from the player's setup (xr-standard: the thumbstick is axes 3 and 4, x then
 * y; the trigger the first button).
 */
const XR_STICK_X = 2, XR_STICK_Y = 3, XR_TRIGGER = 4;
function vrRemoteCues(): VrRemoteCue[] {
  // A gamepad's Start is only named: its two sticks are all that is drawn of it.
  if (showingPause.value) return vrWithPad.value && startPauses() ? [] : [{ hand: 'left', input: 'menu', way: 0 }];
  return trainingStickHints.value.flatMap((hint) => {
    const control = hint.control === 'collective' ? 'throttle' : hint.control;
    if (control !== 'roll' && control !== 'pitch' && control !== 'yaw' && control !== 'throttle') return [];
    return vrWithPad.value ? stickCuesFor(control, hint.direction) : remoteCuesFor(control, hint.direction);
  });
}
/** Where control is on a gamepad's or a radio's two sticks, in the pilot's mode; a yoke or a wheel has none. */
function stickCuesFor(control: ControlName, direction: number): VrRemoteCue[] {
  if (['flightstick', 'yoke', 'wheel'].includes(trainingInputKind.value)) return [];
  const [left] = sticksFor(profile.value.stickMode);
  const input = control === 'roll' || control === 'yaw' ? 'x' : 'y';
  // y as the remotes report it, pulled back +: nose up is +, more throttle is -.
  const way = Math.sign(control === 'throttle' ? -direction : direction) as VrRemoteCue['way'];
  return [{ hand: left.x === control || left.y === control ? 'left' : 'right', input, way }];
}
/** Where control is on the remotes, moved direction's way (0: either way). */
function remoteCuesFor(control: 'roll' | 'pitch' | 'yaw' | 'throttle', direction: number): VrRemoteCue[] {
  const hint = { direction };
  return xrSource.bindings(control).flatMap(({ hand, binding }): VrRemoteCue[] => {
    const input = binding.channel === XR_STICK_X ? 'x' : binding.channel === XR_STICK_Y ? 'y'
      : binding.channel === XR_TRIGGER ? 'trigger' : null;
    if (!input) return [];
    const way = hint.direction === 0 ? 0 : binding.sign * Math.sign(hint.direction) > 0 ? 1 : -1;
    return [{ hand, input, way }];
  });
}
function remoteCueText(cue: VrRemoteCue): string {
  const left = cue.hand === 'left';
  if (cue.input === 'trigger') return t.vrMenu.remoteTrigger(left);
  const dir = cue.input === 'x' ? (cue.way === 0 ? '◄ ►' : cue.way > 0 ? '►' : '◄') : (cue.way === 0 ? '▲ ▼' : cue.way > 0 ? '▼' : '▲');
  return t.vrMenu.remoteStick(left, dir);
}
/** GO stays up this long after a race's countdown, s of race clock (RaceHud.vue's moment). */
const VR_GO = 0.9;
/**
 * A lesson's coaching cue (TrainingHud.vue's centre cue), or a race's countdown, GO or missed
 * gate (RaceHud.vue): under the readouts' alert.
 */
function vrCue(): VrLine | undefined {
  const race = raceSnapshot.value;
  if (race && !raceLoading.value) {
    if (race.phase === 'countdown') return { text: String(race.countdown), tone: 'plain' };
    if (race.phase === 'racing' && race.time < VR_GO) return { text: t.race.go, tone: 'ok' };
    return race.missed ? { text: t.race.missed, tone: 'warn' } : undefined;
  }
  const s = trainingSnapshot.value;
  const cue = s?.phase === 'running' ? s.liveCue : null;
  const text = cue && trainingCopy(s!, trainingInputKind.value, profile.value.stickMode).live;
  if (!cue || !text) return undefined;
  return { text: cue.dir ? `${text} ${cue.dir}` : text, tone: cue.tone === 'ok' ? 'ok' : cue.tone === 'warn' ? 'bad' : 'plain' };
}
/** The hand carrying a board, and the lesson's step whose remote was last pointed out by a buzz. */
let vrCarried: XRHandedness | null = null, vrShownStep = '';
/** In VR a remote is felt as it takes or lets go of a board, and once as a lesson's step asks for it. */
function buzzVrRemotes(cues: readonly VrRemoteCue[] | undefined) {
  if (!profile.value.vibration) return;
  const carrying = renderer!.vrCarrying();
  if (carrying !== vrCarried) xrSource.buzz('touch', carrying ?? vrCarried!);
  vrCarried = carrying;
  const s = trainingSnapshot.value;
  if (!s) vrShownStep = '';
  // Not the rings' steering help: it changes hands all the time.
  if (!s || !cues?.length || vrWithPad.value || !(s.controlHint || showingPause.value)) return;
  const hands = [...new Set(cues.map((cue) => cue.hand))];
  const step = `${s.stepIndex} ${hands}`;
  if (step === vrShownStep) return;
  vrShownStep = step;
  for (const hand of hands) xrSource.buzz('show', hand);
}
function chooseVr(item: VrItem) {
  if (item === 'leave') { (vr?.exit())?.catch(reportAsyncError); return; }
  if (item === 'next') { startNextLesson(trainingSnapshot.value!.nextTutorialId!); return; }
  if (item === 'replay') { replayLesson(); return; }
  if (item === 'again') { restartRace(); flying.value = true; return; }
  if (item === 'guide') openVrGuide();
  else if (item === 'stickHelp') changeLessonStickHelp(!profile.value.lessonStickHelp);
  if (item === 'retryStep') retryTrainingStep();
  else if (item === 'skipStep') skipTrainingStep();
  else if (item === 'reset') playerReset();
  else if (item === 'view') view.value = nextView(view.value, flownViews.value);
  else if (item === 'resetView') recentreView();
  else if (item === 'boards') renderer?.putVrBoardsBack();
  flying.value = true;
}
/**
 * The RC pilot's transmitter in VR's Ground view, when the OSD's radio is on: its gimbals and
 * the telemetry the flat radio shows (ui/osd/OsdRadioScreen.vue), without the video.
 */
function vrRadio(): VrRadio | undefined {
  const osd = profile.value.osd;
  if (view.value !== 'ground' || !osdShown.value.show.radioScreen) return undefined;
  const [left, right] = sticksFor(profile.value.stickMode).map((axes) => {
    const p = toStick(axes, controls);
    return { x: Math.round(p.x * 50) / 50, y: Math.round(p.y * 50) / 50 };
  });
  const u = inUnits(osd.units), alt = u.height(status.height), spd = u.speed(status.speed);
  const lines = osdCategory.value === 'airplane' ? [
    ...(status.volts > 0 ? [`${t.osd.telemetry.volts} ${status.volts.toFixed(1)}V`, `${t.osd.telemetry.current} ${status.amps.toFixed(1)}A`] : []),
    `${t.osd.telemetry.alt} ${alt.value.toFixed(0)}${alt.unit}`,
    `${t.osd.telemetry.speed} ${spd.value.toFixed(0)}${spd.unit}`,
    osdClock(status.flyTime),
  ] : [osdClock(status.flyTime)];
  return { gimbals: [left, right], lines };
}
/** Each frame in VR: what the boards show, and the menu's picking. input: the controls as read. */
function stepVrPanels(input: Controls) {
  if (!renderer) return;
  noteVrController();
  // On Low the remotes are not drawn in flight, for a few draws less (docs/PERFORMANCE.md, "VR remotes");
  // a lesson always shows them, and so does a menu or the guide, which they point at.
  renderer.setVrRemotes(presetOf(profile.value.graphics) !== 'low' || !!trainingSnapshot.value || vrGuideOpen.value || vrItems().length > 0);
  if (vrGuideOpen.value) {
    const pulled = vrChoosePressed(input);
    showVrPadTip(); // counted from when the guide closes
    if (pulled && !vrGuideHeld) {
      vrGuideOpen.value = false;
      vrChoosing = true; // the same pull does not choose in a menu
      if (!profile.value.vrGuideSeen) { profile.value.vrGuideSeen = true; save(); }
    }
    vrGuideHeld = pulled;
    renderer.setVrPanels({ rows: [], guide: vrGuide() });
    return;
  }
  const items = vrItems();
  const open = items.length > 0;
  const shown = items.join();
  if (shown !== vrMenuShown) {
    vrIndex = 0;
    vrChoosing = true; // a trigger already held does not choose
  }
  vrMenuShown = shown;
  if (open) {
    const now = performance.now();
    const pointed = vrWithPad.value ? null : renderer.vrPointed(); // a remote at an item picks it, not one put down
    if (pointed !== null && pointed < items.length) vrIndex = pointed;
    const way = input.pitch < -0.6 ? -1 : input.pitch > 0.6 ? 1 : 0; // pushed up: the item above
    if (way && (way !== vrMoving || now - vrMovedAt > VR_REPEAT)) {
      vrIndex = (vrIndex + way + items.length) % items.length;
      vrMovedAt = now;
    }
    vrMoving = way;
    const choose = vrChoosePressed(input);
    if (choose && !vrChoosing) chooseVr(items[vrIndex]);
    vrChoosing = choose;
  }
  const paused = !flying.value;
  const card = vrLesson() ?? vrRace();
  buzzVrRemotes(paused ? undefined : card?.remotes?.cues);
  const drone = open ? undefined : vrDroneOsd();
  renderer.setVrPanels({
    rows: drone || lessonMinimal.value ? [] : flightRows(profile.value.osd, status, controls),
    drone,
    alert: open ? undefined : vrAlert(),
    cue: open || lessonMinimal.value ? undefined : vrCue(), // a minimal lesson's banner says it
    // Paused, the menu is what is read: the lesson's card, following the head, would cross it.
    card: paused ? undefined : card,
    fade: trainingSnapshot.value?.fade,
    news: paused ? undefined : vrNews(),
    radio: open ? undefined : vrRadio(),
    menu: open ? {
      title: paused ? t.vrMenu.title : card!.head.text,
      items: items.map(vrItemLabel),
      index: vrIndex,
      hint: vrWithPad.value ? (paused ? t.vrMenu.hintPad : t.vrMenu.choosePad) : paused ? t.vrMenu.hint : t.vrMenu.choose,
    } : undefined,
  });
}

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

function applySyncedProfile(merged: Profile) {
  profile.value = merged;
  setLanguage(merged.language);
  setTelemetryEnabled(previewSlug.value ? false : merged.telemetry);
  session.restartInPlace = merged.restartInPlace;
  if (!merged.showWelcome) welcomeUp.value = false;
}

let accountRevision = 0;
async function setSignedInAccount(user: AccountUser | null) {
  const revision = ++accountRevision;
  accountUser.value = user;
  if (benchOn) return;
  const synced = await syncingProfileStore.setAccount(user?.id ?? null, profile.value);
  if (user && synced?.telemetry && revision === accountRevision) {
    const installId = telemetryInstallId();
    if (installId) linkTelemetryInstall(installId).catch(reportAsyncError);
  }
}

function onOnline() { restoreAccount().catch(reportAsyncError); }
async function restoreAccount() {
  const revision = accountRevision;
  const user = await fetchSession();
  if (user !== undefined && revision === accountRevision) await setSignedInAccount(user);
}

let trainingRunner: TrainingRunner | null = null;
// The lesson's, the race's and the mission's snapshots are new every frame: in the template read
// them only inside <Live>, else the whole page renders every frame; what seldom changes is below.
const trainingSnapshot = ref<TrainingSnapshot | null>(null);
const inLesson = computed(() => !!trainingSnapshot.value);
const steerCue = steady(() => trainingSnapshot.value?.steerCue ?? null);
// The pause menu opened: a lesson's step teaching it passes ("Your controller").
watch(flying, (now) => { if (!now) trainingRunner?.notePause(); });
// Platform hooks (docs/PLATFORMS.md). The screen stays on while flown with a controller or a
// headset's remotes, which touch nothing. Sent to the background or out of full screen (Esc
// there, where the browser keeps the key), the flight pauses under the menu. After a flight,
// the browser is asked to keep the saves.
watchEffect(() => keepScreenOn(flying.value && controllerActive.value && !benchOn));
// Not on the way into VR or in it: the headset's session takes the page out of full screen, and may hide it.
const pauseFlight = () => { if (flying.value && !benchOn && !previewSlug.value && !enteringVr && !inVr.value) flying.value = false; };
const stopBackground = onBackground(pauseFlight);
const stopFullscreenLeft = onFullscreenLeft(pauseFlight);
watch(flying, (now) => { if (!now && hasFlown.value) keepSaves(); });
/** A lesson's step is showing where pause is ("Your controller"): the Menu button and its key light up. */
const showingPause = computed(() => trainingSnapshot.value?.phase === 'running' && trainingSnapshot.value.banner === 'pause');
/** The lesson shows no flight readouts (the player watches the aircraft). */
const lessonMinimal = computed(() => trainingSnapshot.value?.hud === 'minimal');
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
const trainingUnlocked = ref<AchievementSpec[]>([]);
const trainingComplete = computed(() => trainingSnapshot.value?.phase === 'lesson_complete');
let trainingUserChangedView = false;
let lastLessonStepView: View | null = null;
let applyingTrainingView = false;
/** The lesson holds its steps' view (LessonDefinition.lockView: the controller lesson). */
let trainingViewLocked = false;
/** A lesson holding its view (the controller lesson) may fly the chase in VR: the comfort chase (render/cameras.ts). */
const vrLessonChase = ref(false);

watch(view, (next) => {
  if (!trainingRunner || applyingTrainingView) return;
  if (trainingViewLocked && lastLessonStepView && next !== lastLessonStepView) {
    setTrainingView(lastLessonStepView);
    showHint(t.training.viewLocked);
    return;
  }
  trainingUserChangedView = true;
}, { flush: 'sync' });

function setTrainingView(next: View) {
  if (!flownViews.value.includes(next)) next = flownViews.value[0] ?? next; // a full-size aircraft has no ground view
  applyingTrainingView = true;
  view.value = next;
  applyingTrainingView = false;
  lastLessonStepView = next;
}

/**
 * The lesson's usual RC pilot spot (its spawn's). A step may stand the pilot elsewhere
 * (TrainingSnapshot.pilot): each frame of a lesson puts the pilot where its step says.
 */
let lessonPilot: Vec3 | null = null;
function placeLessonPilot() {
  if (trainingSnapshot.value) renderer?.setPilot(trainingSnapshot.value.pilot ?? lessonPilot ?? session.map.pilot);
}

function applySpawn(spawn: ResolvedSpawn) {
  session.resetTo(spawn.at, spawn.heading, spawn.options);
  lessonPilot = spawn.pilot ?? session.map.pilot;
  renderer?.setPilot(lessonPilot);
}

/** This lesson's telemetry: the choice that started it; reported: its end was sent. */
const lessonRun: { choice: FlightChoice | null; lesson: { id: string; track: string }; reported: boolean } = {
  choice: null, lesson: { id: '', track: '' }, reported: true,
};
function reportLessonStart(choice: FlightChoice, lesson: { id: string; track: string }) {
  Object.assign(lessonRun, { choice, lesson, reported: false });
  track({
    type: 'tutorial_start', tutorial: lesson.id, track: lesson.track, aircraft: choice.aircraft,
    map: session.map.id, assist: session.assist, xr: false,
  });
}
/**
 * The lesson ends: all its steps done (with the runner's last facts), or left, replayed or
 * replaced before the end.
 */
function reportLessonEnd(done?: { steps: number; attempts: number; elapsed: number }) {
  if (!trainingRunner || lessonRun.reported || !lessonRun.choice) return;
  lessonRun.reported = true;
  const snap = done ? undefined : trainingRunner.snapshot();
  const elapsed = done?.elapsed ?? snap!.elapsed;
  track({
    type: 'tutorial_finish', tutorial: lessonRun.lesson.id, aircraft: lessonRun.choice.aircraft, completed: !!done,
    stepReached: done?.steps ?? snap!.stepIndex + 1, attempts: done?.attempts ?? snap!.attempts,
    seconds: Math.round(elapsed * 10) / 10, xr: false,
  });
}

function stopTraining() {
  reportLessonEnd();
  trainingRunner = null;
  trainingSnapshot.value = null;
  trainingViewLocked = false;
  vrLessonChase.value = false;
  lessonPilot = null;
  trainingUnlocked.value = [];
  trainingUserChangedView = false;
  lastLessonStepView = null;
  renderer?.setTraining([], null);
  renderer?.setPilot(session.startAt?.pilot ?? session.map.pilot);
}

/** The step's markers, and its glowing part with the words on it. */
function showTraining(s: TrainingSnapshot) {
  const labelled = s.tag?.part === 'propeller' ? 'throttle' : s.tag?.part;
  renderer?.setTraining(s.markers, s.partCallout ?? labelled ?? null, tagCopy(s));
}

function startTraining(choice: FlightChoice): boolean {
  const lesson = choice.mode === 'training' ? findLesson(choice.tutorial) : undefined;
  if (!lesson) {
    stopTraining();
    return false;
  }
  reportLessonEnd(); // another lesson picked during this one
  session.startAt = undefined; // lessons place the aircraft themselves
  trainingViewLocked = !!lesson.lockView;
  vrLessonChase.value = !!lesson.lockView;
  const runner = new TrainingRunner(
    lesson,
    session.map,
    (x, z) => session.sim.world.heightAt(x, z),
    nextLessonInTrack(lesson.id),
  );
  runner.skipIntro = profile.value.skipControlsIntro;
  trainingUnlocked.value = [];
  trainingUserChangedView = false;
  lastLessonStepView = null;
  runner.on((e) => {
    if (e.type === 'spawn_requested') {
      applySpawn(e.spawn);
      if (inVr.value) renderer?.recentreVr(); // put elsewhere: in front of the eyes, not behind them
    } else if (e.type === 'step_started') {
      const stepView = lesson.steps[e.stepIndex]?.view ?? lesson.recommendedView;
      if (!trainingUserChangedView && stepView !== lastLessonStepView) {
        setTrainingView(stepView);
      }
    } else if (e.type === 'gate_passed') {
      feel('gate');
    } else if (e.type === 'step_completed') {
      feel('step');
      profile.value.progress = recordTutorialStep(profile.value.progress, lesson.id, e.stepIndex + 1);
      save();
    } else if (e.type === 'lesson_completed') {
      feel(e.grade.passed ? 'finish' : 'missed');
      reportLessonEnd({ steps: lesson.steps.length, attempts: e.attempts, elapsed: e.elapsed });
      if (e.grade.passed) {
        const res = recordTutorialCompletion(profile.value.progress, lesson.id, {
          aircraft: choice.aircraft,
          score: e.grade.score,
          elapsed: e.elapsed,
        });
        profile.value.progress = res.progress;
        trainingUnlocked.value = res.unlocked;
        unlockedAt = performance.now();
        save();
        syncAchievements(profile.value.progress, localGameAccount).then(({ progress, pushed, pulled }) => {
          if (pushed.length || pulled.length) {
            profile.value.progress = progress;
            save();
          }
        }).catch(reportAsyncError);
      } else {
        profile.value.progress = recordTutorialScore(profile.value.progress, lesson.id, e.grade.score);
        save();
      }
    }
  });
  trainingRunner = runner;
  runner.start();
  reportLessonStart(choice, lesson);
  trainingSnapshot.value = runner.snapshot();
  showTraining(trainingSnapshot.value);
  setTrainingView(trainingSnapshot.value.view);
  return true;
}

function replayLesson() {
  if (!trainingRunner) return;
  reportLessonEnd();
  trainingUnlocked.value = [];
  trainingRunner.start();
  if (lessonRun.choice) reportLessonStart(lessonRun.choice, lessonRun.lesson);
  trainingSnapshot.value = trainingRunner.snapshot();
  showTraining(trainingSnapshot.value);
}

function retryTrainingStep() {
  if (!trainingRunner) return;
  trainingRunner.restartStep();
  trainingSnapshot.value = trainingRunner.snapshot();
  showTraining(trainingSnapshot.value);
}

function skipTrainingStep() {
  if (!trainingRunner) return;
  trainingRunner.skipStep();
  trainingSnapshot.value = trainingRunner.snapshot();
  showTraining(trainingSnapshot.value);
}

// Race mode (docs/RACING.md): core's RaceRunner keeps the rules; this shows it and feeds it.
const RACER = 'local';
/** Seconds after a crash in a race before the aircraft is put back past the last gate. */
const RACE_CRASH_DELAY = 2;
let raceRunner: RaceRunner | null = null;
const raceSnapshot = ref<RaceSnapshot | null>(null);
const raceDone = computed(() => raceSnapshot.value?.phase === 'finished');
const inRace = computed(() => !!raceSnapshot.value);
const raceNow = () => raceSnapshot.value;
/**
 * A race just started: held (the countdown too) behind a loading screen until the scene is
 * built around the start and the frame rate has settled there: RACE_SETTLED smooth frames in a
 * row, or RACE_LOAD_MAX seconds at most.
 */
const raceLoading = ref(false);
// Smooth: no stutter (a 30 fps phone settles too); 30 frames is about a second there.
const RACE_SMOOTH_FRAME = 1 / 20, RACE_SETTLED = 30, RACE_LOAD_MAX = 8;
let raceSmooth = 0, raceLoadTime = 0;
function settleRace(elapsed: number) {
  raceLoadTime += elapsed;
  raceSmooth = elapsed < RACE_SMOOTH_FRAME ? raceSmooth + 1 : 0;
  if (raceSmooth >= RACE_SETTLED || raceLoadTime >= RACE_LOAD_MAX) raceLoading.value = false;
}
/** In a race, where a crash puts the aircraft back (for the crash message). */
const raceCrash = computed(() => (raceSnapshot.value ? raceRunner?.track.crash : undefined));
const raceName = computed(() => {
  const id = raceRunner?.track.id ?? '';
  return t.raceTracks[id as keyof typeof t.raceTracks]?.name ?? id;
});
const groundAt = (x: number, z: number) => session.sim.world.heightAt(x, z);
const touched = newTouch(), touchedPoint: [number, number, number] = [0, 0, 0];
const solidAt = (x: number, y: number, z: number) => {
  setVec(touchedPoint, x, y, z);
  return session.sim.world.touchAt(touchedPoint, touched).depth > 0;
};
/** The flight mode this race is flown in, from its start: changing it starts the race again. */
const raceLevel = ref<AssistLevel>(DEFAULT_ASSIST);
/** This race's bests are kept per track, aircraft and flight mode (progress raceKey). */
const raceRecordKey = () => raceKey(raceRunner?.track.id ?? '', flown.value ?? '', raceLevel.value);
/** The stored personal bests for what is flown now (the HUD's PB). */
const racePb = computed(() => {
  void raceSnapshot.value; // again as the race goes on (a new best, another flight mode)
  return raceRunner ? profile.value.progress.races?.[raceRecordKey()] : undefined;
});
/** What this run beat, for the results. */
const raceNewBest = reactive({ lap: false, time: false });

/** The lap being flown, recorded; the personal best lap's ghost, flown against. */
const lapRecorder = new LapRecorder();
let raceGhost: Ghost | undefined;
const ghostAt = { position: [0, 0, 0] as Vec3, orientation: [0, 0, 0, 1] as Quat };

/** Keeps a counted lap or a finished race in the personal bests (not in practice): whether the lap is a new best. */
function recordRace(result: { lap?: number; time?: number }): boolean {
  if (!raceRunner || raceRunner.track.format === 'practice' || !flown.value) return false;
  if (isTestTrack(raceRunner.track.id)) return false; // tried from the track builder: not a result
  const res = recordRaceResult(profile.value.progress, raceRecordKey(), result);
  if (!res.newLap && !res.newTime) return false;
  raceNewBest.lap ||= res.newLap;
  raceNewBest.time ||= res.newTime;
  profile.value.progress = res.progress;
  save();
  return res.newLap;
}

/** A lap ended: its recording becomes the ghost when it is a new personal best. */
function endLap(lapTime: number) {
  const lap = raceRunner!.laps(RACER).at(-1)!;
  const { position, orientation } = session.aircraft.state;
  const ghost = lapRecorder.finishLap(lap.time - lap.penalty, lap.time, position, orientation);
  if (!lap.void && recordRace({ lap: lapTime }) && ghost) {
    raceGhost = ghost;
    saveGhost(raceRecordKey(), ghost);
  }
}

/**
 * The race's gates are solid when its track says so, except on Easy (soft gates: an open
 * question in RACING.md).
 */
function raceSolids() {
  const track = raceRunner?.track;
  const solid = !!track?.solidGates && flownLevel.value !== 'easy';
  session.setSolids(solid ? track!.gates.flatMap((g) => gateSolids(g, groundAt(g.position[0], g.position[2]))) : []);
}

/** This run's misses and crashes, for telemetry; reported: its end was sent. */
const raceRun = { missed: 0, crashes: 0, reported: true };
const raceFacts = (runner: RaceRunner) => ({
  track: runner.track.id, aircraft: flown.value ?? '', assist: raceLevel.value, format: runner.track.format,
});
function reportRaceStart(runner: RaceRunner) {
  raceRun.missed = raceRun.crashes = 0;
  raceRun.reported = false;
  track({ type: 'race_start', ...raceFacts(runner) });
}
/** The run ends: finished, or left or restarted while racing (not on the grid or in the countdown). */
function reportRaceEnd(finished: boolean) {
  const runner = raceRunner;
  if (!runner || raceRun.reported) return;
  raceRun.reported = true;
  if (!finished && runner.snapshot(RACER, session.sim.time).phase !== 'racing') return;
  track({
    type: 'race_finish', ...raceFacts(runner), finished, laps: runner.laps(RACER).length,
    seconds: finished ? runner.result(RACER) : undefined, bestLap: runner.bestLap(RACER)?.time,
    missed: raceRun.missed, crashes: raceRun.crashes,
  });
}

function stopRace() {
  reportRaceEnd(false);
  raceRunner = null;
  session.setSolids([]);
  raceGhost = undefined;
  renderer?.setGhost(null);
  raceSnapshot.value = null;
  raceLoading.value = false;
  session.respawn = undefined;
  session.crashDelay = CRASH_RESET;
  renderer?.setRace(null);
}

/** The pilot's start slot, by its place in the track's list: the guide starts there. */
const raceStartSlot = (runner: RaceRunner) => runner.track.slots.indexOf(runner.slotOf(RACER));

/** Puts the aircraft on its slot, with the race's clock where it is. */
function toGrid(runner: RaceRunner) {
  raceLevel.value = flownLevel.value;
  raceSolids();
  const slot = runner.slotOf(RACER);
  const pilot = slot.pilot ?? pilotBeside(slot.position, slot.heading);
  session.startAt = { position: slot.position, heading: slot.heading, pilot };
  const { at, heading, spawn } = runner.respawnPose(RACER, groundAt);
  session.resetTo(at, heading, spawn);
  renderer?.setPilot(pilot);
  runner.place(RACER, session.aircraft.state.position, session.sim.time);
  movedByReset = false;
  raceNewBest.lap = raceNewBest.time = false;
  lapRecorder.clear();
  raceGhost = loadGhost(raceRecordKey());
  raceSnapshot.value = runner.snapshot(RACER, session.sim.time);
  if (raceSnapshot.value.countdown) signal('count');
}

/** Starts the chosen race on the loaded map; false (and no race) when the choice is not one. */
function startRace(choice: FlightChoice): boolean {
  const track = choice.mode === 'race' ? findTrack(choice.track ?? '') : undefined;
  if (!track || track.map !== session.map.id) {
    stopRace();
    return false;
  }
  reportRaceEnd(false); // a race flown before this one
  const runner = new RaceRunner(track);
  runner.addPilot(RACER);
  runner.on((e) => {
    if (e.id !== RACER) return;
    const cue = e.type === 'gate' ? 'gate' : e.type === 'missed' ? 'missed' : e.type === 'go' ? 'go'
      : e.type === 'finish' ? 'finish' : e.type === 'lap' ? (e.best && e.lap! > 1 ? 'best' : 'lap') : undefined;
    if (cue) signal(cue);
    if (e.type === 'lap') endLap(e.lapTime!);
    if (e.type === 'finish') {
      recordRace({ time: runner.result(RACER) });
      reportRaceEnd(true);
    }
    if (e.type === 'missed') raceRun.missed++;
  });
  raceRunner = runner;
  session.crashDelay = RACE_CRASH_DELAY;
  session.respawn = () => {
    raceRun.crashes++;
    if (track.crash === 'restart') runner.restart(RACER, session.sim.time);
    const airplane = findAircraft(flown.value ?? '')?.category === 'airplane';
    return runner.respawnPose(RACER, groundAt, airplane ? AIRPLANE_RESPAWN_SPEED : undefined);
  };
  renderer?.setRace(track, raceStartSlot(runner));
  raceLoading.value = true;
  raceSmooth = raceLoadTime = 0;
  runner.start(session.sim.time);
  toGrid(runner);
  reportRaceStart(runner);
  return true;
}

/**
 * Dev only: a track sent by the track builder in the URL (#test-track=…, editor/testRun.ts),
 * flown at once, and again each time the builder sends it. Nothing from it is kept or
 * reported. false: there is none, or no aircraft may race it.
 */
let testMap: MapObjects | undefined;
async function flyTestTrack(): Promise<boolean> {
  const json = import.meta.env.DEV ? readTestTrackHash(location.hash) : null;
  if (!json) return false;
  let test;
  try {
    const { scenery, testMap: layer } = json as Partial<Record<'scenery' | 'testMap', { objects?: { kind: string }[] }>>;
    await loadModels([scenery, layer].flatMap((l) => l?.objects?.map((o) => o.kind) ?? []));
    test = parseTrack(json);
    testMap = layer ? parseMapObjects(layer) : undefined;
    if (testMap && testMap.map !== test.map) return false;
  } catch (e) {
    errorLog('test track', e);
    return false;
  }
  const flight = profile.value.flight;
  const allowed = raceAircraft(test);
  const aircraft = allowed.some((a) => a.id === flight.aircraft) ? flight.aircraft : allowed[0]?.id;
  if (!aircraft) return false;
  // An airplane starting in the air needs flying speed.
  if (findAircraft(aircraft)?.category === 'airplane') {
    test = { ...test, slots: test.slots.map((s) => (s.agl && !s.speed ? { ...s, speed: AIRPLANE_RESPAWN_SPEED } : s)) };
  }
  setTestTrack(test);
  setTelemetryEnabled(false);
  welcomeUp.value = false;
  await fly({ ...flight, mode: 'race', track: test.id, map: test.map, aircraft });
  return true;
}
const onHashChange = () => { flyTestTrack().catch(reportAsyncError); };

/** Restart race (Reset, the menu, Race again): back to the slot, the countdown again. */
function restartRace() {
  if (!raceRunner) return;
  reportRaceEnd(false);
  raceRunner.restart(RACER, session.sim.time);
  toGrid(raceRunner);
  reportRaceStart(raceRunner);
}

let missionRunner: MissionRunner | null = null;
let detachMission: (() => void) | null = null;
const missionSnapshot = ref<MissionSnapshot | null>(null);
const inMission = computed(() => !!missionSnapshot.value);
// Read through the snapshot, so a new mission's run is seen (missionRunner is not reactive).
const shownMission = computed(() => (missionSnapshot.value ? missionRunner?.mission : undefined));
const missionId = computed(() => shownMission.value?.id ?? '');
const missionDone = computed(() => !!missionSnapshot.value && missionSnapshot.value.phase !== 'flying');
/** The run is over, its results seen: the menu has nothing to resume. */
const runOver = computed(() => raceDone.value || missionDone.value || trainingComplete.value);
const canReturn = computed(() => hasFlown.value && !runOver.value);

/** The next objective drawn in the 3D view (render/missionMarkers.ts), in the current renderer's scene. */
let missionMarkers: MissionMarkers | null = null;
function drawMission() {
  const scene = missionRunner ? renderer?.scene : undefined;
  if (missionMarkers && missionMarkers.scene !== scene) {
    missionMarkers.dispose();
    missionMarkers = null;
  }
  if (scene) (missionMarkers ??= createMissionMarkers(scene)).update(missionSnapshot.value, session.aircraft.state.position);
}

/** A pillar of light at the start in free flight, where the arrow at the screen's edge points
 *  while it is out of sight (ui/osd/OsdHomeArrow.vue); not in the way of one who is there. */
let startPillar: StartPillar | null = null;
const START_NEAR = 30; // m
function drawStart(start: Vec3) {
  const scene = renderer?.scene;
  if (startPillar && startPillar.scene !== scene) {
    startPillar.dispose();
    startPillar = null;
  }
  const shown = flying.value && !previewSlug.value && !raceRunner && !missionRunner && !trainingRunner
    && profile.value.osd.show.homeArrow && view.value !== 'ground' && home.distance >= START_NEAR;
  if (scene && (shown || startPillar)) (startPillar ??= createStartPillar(scene)).update(shown ? start : null, findAircraft(flown.value!)?.scale === 'fullSize');
}

function stopMission() {
  detachMission?.();
  detachMission = null;
  missionRunner = null;
  missionSnapshot.value = null;
}

/** Starts the chosen mission on the loaded map; false (and no mission) when the choice is not one. */
function startMission(choice: FlightChoice): boolean {
  const chosen = choice.mode === 'mission' ? findMission(choice.track ?? '') : undefined;
  const aircraft = findAircraft(choice.aircraft), mission = chosen && aircraft ? missionFor(chosen, aircraft) : chosen;
  if (!mission || mission.map !== session.map.id) {
    stopMission();
    return false;
  }
  stopMission();
  const { position, heading, agl, speed } = mission.start;
  const ground = groundAt(position[0], position[2]);
  const at: Vec3 = [position[0], ground, position[2]];
  session.startAt = { position: at, heading };
  session.resetTo(at, heading, agl !== undefined || speed !== undefined ? { agl, speed } : undefined);
  const runner = new MissionRunner(mission, session.sim.time);
  detachMission = runner.attach(session.sim, RACER);
  runner.on((e) => {
    const cue = e.type === 'objective' ? 'gate' : e.type === 'complete' ? 'finish'
      : e.type === 'engineFailure' || e.type === 'failed' ? 'missed' : undefined;
    if (cue) signal(cue);
  });
  missionRunner = runner;
  missionSnapshot.value = runner.snapshot(session.sim.time);
  return true;
}

function restartMission() {
  if (!missionRunner) return;
  startMission({ ...profile.value.flight, mode: 'mission', track: missionRunner.mission.id });
}

function startNextLesson(tutorialId: string) {
  const spec = findTutorial(tutorialId);
  fly({
    ...profile.value.flight,
    mode: 'training',
    tutorial: tutorialId,
    assist: spec?.assist ?? profile.value.flight.assist,
  }).catch(reportAsyncError);
}

/** Reset (R, the quick button or a controller's reset): restarts the run, a lesson, race or mission too. */
const reset = () => {
  recentreView();
  if (raceRunner) restartRace();
  else if (missionRunner) restartMission();
  else if (trainingRunner) replayLesson();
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
  showHint(t.inGame.restarted[raceRunner ? 'race' : missionRunner ? 'mission' : trainingRunner ? 'lesson' : 'flight']);
}
function playerRecentre() {
  recentreView();
  showHint(t.inGame.viewCentred);
}
/** The last minutes flown, kept for bug reports: only where the build has the flight log (devFeatures.ts). */
const recordings = FLIGHT_LOG && !benchOn ? createFlightRecordings() : undefined;
/** A saved flight being played: the aircraft goes where it went, seen from any view, and nothing is flown. */
const replay = shallowRef<{ recording: FlightRecording; path: Ghost }>();
/** The moment shown and the piece chosen, on the recording's clock (ui/FlightReplay.vue). */
const replayAt = ref(0), replayFrom = ref(0), replayTo = ref(0), replaying = ref(false);
function recordingMeta(): FlightRecording['meta'] {
  const { graphics, wind, flight } = profile.value;
  return {
    build: __APP_VERSION__, stage: import.meta.env.MODE, system: browserSummary(), saved: new Date().toISOString(),
    map: session.map.id, aircraft: flown.value ?? '', mode: flight.mode, course: flight.track ?? flight.tutorial ?? '', view: view.value,
    controller: pad.value?.key ?? '', assist: session.assist, wind, restartInPlace: session.restartInPlace,
    graphics: presetOf(graphics), scenery: graphics.scenery, shadows: graphics.shadows,
  };
}
async function saveRecording() {
  const saved = await recordings!.save(recordingMeta()).catch(notSaved);
  if (saved !== undefined) showHint(saved ? t.recording.saved : t.recording.none, 2500);
}
/** The app could not write the file: said, as the flight is lost otherwise. */
function notSaved(e: unknown): undefined {
  showHint(t.fileNotSaved, FAILED_MS);
  reportAsyncError(e);
}
/** How the game is doing, for a bug report. */
bugSources({
  info() {
    const { position, orientation, velocity, onGround, crashed } = session.aircraft.state, p = pad.value, { flight, graphics } = profile.value;
    const round = (v: readonly number[]) => v.map((n) => Math.round(n * 1000) / 1000);
    return {
      screen: inVr.value ? 'vr' : settingsOpen.value ? `settings, ${settingsTab.value}` : calibrating.value ? 'controller setup' : editingLayout.value ? 'layout' : startMenuUp.value ? 'menu' : 'flight',
      map: session.map.id, aircraft: flown.value, view: view.value, speed: speed.value, choice: flight,
      position: round(position), orientation: round(orientation), velocity: round(velocity), onGround, crashed, flightTime: Math.round(session.sim.time),
      status: { ...status }, controls: { ...controls }, lesson: trainingSnapshot.value && { id: trainingSnapshot.value.tutorialId, phase: trainingSnapshot.value.phase, step: trainingSnapshot.value.stepIndex },
      race: raceSnapshot.value, mission: missionSnapshot.value,
      controller: p && { id: p.id, key: p.key, axes: p.axes, raw: round(raw.value), mapping: mapping.value }, controllers: pads.value.map(({ id }) => id),
      preset: presetOf(graphics), fps: recentFps.slice(-20).map(Math.round), drawn: renderer?.info(), graphicsFailed: graphicsFailed.value,
      account: !!accountUser.value,
    };
  },
  settings: () => ({ ...profile.value, progress: undefined, controllers: Object.keys(profile.value.controllers) }),
  flight: recordings && { meta: recordingMeta, piece: recordings.piece },
});
/** Plays a saved flight where it was made, with its aircraft. */
async function openRecording() {
  const recording = await recordings!.pick();
  const map = String(recording?.meta.map), aircraft = String(recording?.meta.aircraft);
  const known = findMap(map).id === map || (await places?.all)?.some((p) => p.slug === map);
  if (!recording || !known || !findAircraft(aircraft)?.flight) return showHint(t.recording.unreadable, FAILED_MS);
  hint.value = '';
  await fly({ ...profile.value.flight, mode: 'freeflight', map, aircraft, track: undefined, tutorial: undefined });
  const path = recordingGhost(recording);
  if (!flying.value || !path) return;
  [replayFrom.value, replayTo.value] = recordingSpan(recording);
  replayAt.value = replayFrom.value;
  replay.value = { recording, path };
  replaying.value = true;
}
/** Moves the aircraft to the moment shown, and on by dt seconds while playing. */
function stepReplay(dt: number) {
  const { recording, path } = replay.value!, s = session.aircraft.state;
  if (replaying.value) {
    replayAt.value = Math.min(replayTo.value, replayAt.value + dt);
    if (replayAt.value >= replayTo.value) replaying.value = false;
  }
  ghostPose(path, replayAt.value - recordingSpan(recording)[0], s.position, s.orientation);
  const { velocity, sticks } = recordedAt(recording, replayAt.value);
  s.velocity = velocity;
  s.onGround = s.crashed = false;
  Object.assign(controls, sticks);
}
function saveReplay() {
  const { recording } = replay.value!, [start, end] = recordingSpan(recording), from = replayFrom.value;
  downloadRecording(cutRecording(recording, from, replayTo.value), from > start || replayTo.value < end ? from - start : undefined)
    .then(() => showHint(t.recording.saved, 2500), notSaved);
}
function closeReplay() {
  replay.value = undefined;
  reset();
}
const recordingKey = (e: KeyboardEvent) => {
  if (e.code !== 'F8' || e.repeat) return;
  e.preventDefault();
  saveRecording().catch(reportAsyncError);
};
/** Reload bypassing the cache: Firefox honours the non-standard flag, others ignore it. */
const reloadPage = () => (location as Location & { reload(force?: boolean): void }).reload(true);

/** Opens the setup of that connected controller (from the welcome or another's setup). */
async function setUpController(index: number) {
  calibrating.value = false; // closed first, so the setup opens anew with that one's draft
  selectPad(index);
  await nextTick();
  calibrating.value = true;
}

function saveCalibration(controller: ControllerProfile, stay: boolean) {
  const p = pad.value!; // the dialog is only open while the controller is connected
  const key = p.calibration;
  // Sticks the player had to put right in a setup the game knew: that known setup is likely wrong.
  const usual = knownFor(p, profile.value.stickMode), saved = mappingInMode(controller, profile.value.stickMode);
  const corrected = usual?.flies && saved ? correctedSticks(usual.profile.mapping!, saved) : [];
  if (corrected.length) {
    reportError({ level: 'warning', code: 'known_setup_corrected', message: `${usual!.match.mapping.id}: ${corrected.join(', ')}`, source: p.key });
  }
  profile.value.controllers[key] = withProduct(controller);
  selectPad(p.index);
  if (!stay) calibrating.value = false;
  track({
    type: 'controller_saved', key: p.key, controllerType: controller.type,
    name: controller.name, layout: controller.mapping && layoutOf(controller.mapping),
    stickMode: controller.mode,
    // What the same controller's channels depend on, for guessing them for other players.
    id: p.id, browser: browserSummary(), standard: p.standard, axes: p.axes, buttons: p.buttons,
  });
  save(); // the flight goes on where it was
}

/** Settings > Controls: another saved (or pasted) calibration for the connected controller. Its own name stays. */
function useController(c: ControllerProfile) {
  const key = pad.value!.calibration; // the button is only enabled while a controller is connected
  const name = profile.value.controllers[key]?.name;
  const { name: _, product: __, ...rest } = c;
  profile.value.controllers[key] = withProduct(name ? { ...rest, name } : rest);
  save();
}
/** With the connected controller's own name, to list it by while it is unplugged. */
function withProduct(c: ControllerProfile): ControllerProfile {
  const product = pad.value?.info.name;
  return product ? { ...c, product } : c;
}
// Adopt a model-only setup on first connection, including after a legacy cloud download.
watch([pad, loaded, () => profile.value.controllers], ([p, ready, controllers]) => {
  if (!ready || !p) return;
  const saved = controllers[p.calibration];
  const legacy = controllers[p.key];
  if (!saved && legacy) {
    controllers[p.calibration] = withProduct(legacy);
    delete controllers[p.key];
    save();
  } else if (saved && !saved.product && p.info.name) {
    controllers[p.calibration] = withProduct(saved);
    save();
  }
});
/** The other saved, calibrated controllers, to copy a setup from in the controller dialog. */
const otherControllers = computed(() => Object.entries(profile.value.controllers)
  .filter(([key, c]) => key !== pad.value?.calibration && c.mapping)
  .map(([key, c]) => ({ key, label: savedControllerLabel(key, c).title, profile: c }))
  .sort((a, b) => a.label.localeCompare(b.label)));
/** Settings > Controls: a controller file read in, saved under its model. */
function importController(key: string, controller: ControllerProfile) {
  profile.value.controllers[key] = controller;
  save();
}
function deleteController(key: string) {
  delete profile.value.controllers[key];
  save();
}

/** The aircraft being flown (its id); the one whose setup screen is open; a setup changed there. */
const flown = ref<string>();
const setupFor = ref<string | null>(null);
const setupAircraft = computed(() => (setupFor.value ? findAircraft(setupFor.value) : undefined));
/** Whether the flown aircraft has an FPV camera: its cockpit view is called FPV. */
const flownLook = computed(() => (flown.value ? findAircraft(flown.value)?.flight?.look : undefined));
/** The views the view button goes through for the flown aircraft. */
/** The flown aircraft's views; in VR without Chase (motion sickness). */
const flownViews = computed(() => {
  const spec = flown.value ? findAircraft(flown.value) : undefined;
  const views = spec ? viewsOf(spec) : VIEWS;
  return inVr.value && !vrLessonChase.value ? views.filter((v) => v !== 'chase') : views;
});
// However it was chosen (a key, a switch, the outside toggle), Chase is not flown in VR.
watch([view, inVr], () => {
  if (inVr.value && view.value === 'chase' && !vrLessonChase.value) view.value = flownViews.value[0] ?? 'ground';
});
// However it was chosen (a swap to it mid-flight, a lesson), a full-size aircraft is never seen from an RC
// pilot; only the bench still measures from there (its ground view is the worst case for trees).
watch([view, flown], () => {
  if (!benchOn && view.value === 'ground' && flown.value && findAircraft(flown.value)?.scale === 'fullSize') view.value = 'cockpit';
});
/** A flight's own first view is being set, not one the pilot chose. */
let startingView = false;
watch(view, (next) => {
  if (startingView || benchOn || !flying.value || !flown.value || trainingRunner || inVr.value) return;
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
const realisticPlane = computed(() => profile.value.flight.mode === 'freeflight'
  && profile.value.flight.realistic === true && !!flown.value && findAircraft(flown.value)?.category === 'airplane');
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
  const flight = profile.value.flight;
  const realistic = flight.mode === 'freeflight' && flight.realistic === true && session.aircraft.state.onGround;
  checklistOpen.value = realistic && !!flownChecklist.value;
  if (realistic && realisticPlane.value) {
    setSwitch('engineStop', 1);
    setSwitch('parkingBrake', 1);
  } else if (realistic && session.aircraft instanceof Helicopter) session.aircraft.startCold(); // spools up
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
/**
 * Puts the chosen aircraft on the runway, or where the flown one is (keepPlace); falls back to
 * the first flyable one.
 */
function useAircraft(id: string, keepPlace = false) {
  const spec = [findAircraft(id), ...AIRCRAFT].find((a) => a && isFlyable(a) && isShown('aircraft', a.id))!;
  if (spec.floats !== findAircraft(flown.value ?? '')?.floats) keepPlace = false; // from water to wheels, or back
  look = withSetup(spec.flight!.look, profile.value.setups[spec.id]);
  flown.value = spec.id;
  renderer?.setAircraft(look);
  session.span = spec.span;
  const model = createFlightModel(spec.flight!, profile.value.realBattery);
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
    settleStart(chosen);
  }
}
/**
 * A chosen start (core starts.ts) may be far from the map's own ground, on the world's tiles, which load once the camera is
 * there. The flight is held until they are in (START_WAIT seconds at most), and while the aircraft stands there untouched it
 * is put on the ground again whenever that changes: sharper tiles and a city's buildings come later.
 */
const groundLoading = ref(false);
const START_WAIT = 12, START_WATCHED = 60, UNTOUCHED = 1;
let startWatch: { waited: number; ground: number } | undefined;
function settleStart(chosen: MapAnchor | undefined) {
  startWatch = chosen && { waited: 0, ground: NaN };
  groundLoading.value = !!chosen;
}
function watchStart(elapsed: number) {
  const at = session.startAt;
  if (!startWatch || !at || trainingRunner || raceRunner || missionRunner) return settleStart(undefined);
  startWatch.waited += elapsed;
  const { map } = session, [x, , z] = at.position, away = Math.max(Math.abs(x), Math.abs(z));
  const loaded = !map.world || (map.terrain && away < terrainReach(map.terrain)) || map.world.heightAt(x, z) !== undefined;
  if (!loaded && startWatch.waited < START_WAIT) return;
  const ground = groundAt(x, z), { position, crashed, onGround } = session.aircraft.state;
  if (!groundLoading.value && (startWatch.waited > START_WATCHED || !(crashed || onGround) || Math.hypot(position[0] - x, position[2] - z) > UNTOUCHED)) {
    startWatch = undefined;
    return;
  }
  if (Math.abs(ground - startWatch.ground) < 0.02) return;
  startWatch.ground = ground;
  groundLoading.value = false;
  const kind = startKindOf(findAircraft(flown.value!)!);
  if (kind !== 'seaplane' && session.startWet()) {
    session.startAt = usualStart(session.map, kind);
    settleStart(undefined);
    showHint(t.starts.wasWater, FAILED_MS);
  }
  session.reset();
  prepareGroundStart();
  renderer?.setPilot(session.startAt === at && at.pilot ? pilotOnGround(session.start(), at.heading, groundAt) : session.startAt?.pilot ?? map.pilot);
}
/** Dev-only 3D POI Preview mode (?preview=<slug>): opens straight into the 3D scene with dev HUD; &fly starts flying, not on the free camera. */
const previewSlug = ref(import.meta.env.DEV ? (new URLSearchParams(location.search).get('preview')?.trim() || '') : '');
// Its HUD: loaded only in preview mode, and left out of the game's own build.
const PoiPreviewHud = defineAsyncComponent(() => (import.meta.env.DEV ? import('./dev/PoiPreviewHud.vue') : Promise.reject(new Error('preview: developers only'))));
const previewFreeCamera = ref(!new URLSearchParams(location.search).has('fly'));
const previewTelemetry = ref(false);
const previewLayers = reactive<DebugLayers>({
  trees: true, streets: true, buildings: true, runways: true, worldTerrain: true, markers: true, wireframe: false, fog: true,
});
const previewGraphics = ref<GraphicsSettings>(defaultProfile().graphics);
const previewPreset = computed(() => presetOf(previewGraphics.value));
const previewStats = reactive<PreviewStats>({
  slug: previewSlug.value,
  name: previewSlug.value,
  targets: {},
  manifestMs: 0,
  terrainMs: 0,
  totalMs: 0,
  runways: 0,
  buildings: 0,
  trees: 0,
  imageryRings: 0,
  worldReachKm: 0,
  loading: !!previewSlug.value,
});
/** Built places discovered from bundled (and later remote) places/index.json. */
const placeCatalog = ref<ResolvedPlaceEntry[]>([]);
let places: PlaceCatalog | undefined;
function findPlaces() {
  const asked = places = loadPlaceCatalog();
  const show = (list: ResolvedPlaceEntry[]) => { if (places === asked) placeCatalog.value = list; };
  // Those that are here show without waiting for the server.
  asked.here.then(async (list) => { if (!placeCatalog.value.length) show(list); show(await asked.all); }).catch(reportAsyncError);
}
/** Puts the session and the scenery on this map (the default one if unknown), on its terrain. */
async function useMap(id: string | undefined, courseId?: string) {
  const t0 = performance.now();
  if (previewSlug.value) {
    previewStats.loading = true;
    previewStats.error = undefined;
  }
  const catalog = places ? await catalogFor(id, places) : placeCatalog.value;
  const resolved = await resolveMap(id, catalog);
  const tManifest = performance.now();
  const terrain = await loadTerrain(resolved);
  const base = import.meta.env.DEV && courseId && isTestTrack(courseId) && testMap?.map === terrain.id
    ? { ...terrain, objects: testMap } : terrain;
  const map = raceMap(base, courseId ? findTrack(courseId) : undefined);
  const tDone = performance.now();
  const want = previewSlug.value || (profile.value.flight.map ?? findMap(undefined).id);
  if (map.id !== want && map.id !== findMap(want).id) return; // another was chosen meanwhile
  mapLoaded = true;
  renderer?.setMap(map);
  if (session.map !== map) session.setMap(map);
  if (previewSlug.value) {
    const entry = catalog.find((p) => p.slug === map.id);
    previewStats.slug = map.id;
    previewStats.name = entry?.name ?? map.id;
    previewStats.version = entry?.version;
    previewStats.origin = entry?.origin;
    previewStats.shippable = entry?.shippable;
    previewStats.manifestMs = Math.round(tManifest - t0);
    previewStats.terrainMs = Math.round(tDone - tManifest);
    previewStats.totalMs = Math.round(tDone - t0);
    previewStats.runways = map.structures.filter((s) => s.kind === 'runway').length;
    previewStats.buildings = map.structures.filter((s) => s.kind !== 'runway' && s.kind !== 'taxiway' && s.kind !== 'apron').length;
    previewStats.trees = map.trees.length;
    previewStats.imageryRings = map.imagery?.length ?? 0;
    previewStats.worldReachKm = Math.round(((map.worldReach ?? 0) / 1000) * 10) / 10;
    previewStats.startPos = [...map.start];
    previewStats.startHeadingDeg = ((Math.round((map.startHeading * 180) / Math.PI) % 360) + 360) % 360;
    previewStats.pilotPos = [...map.pilot];
    previewStats.loading = false;
    renderer?.setDebugLayers(previewLayers);
    if (previewFreeCamera.value) renderer?.setFreeCamera(true, [0, 0, 0]);
  }
  solidTrees().catch(reportAsyncError);
}
function setPreviewFreeCamera(on: boolean) {
  previewFreeCamera.value = on;
  renderer?.setFreeCamera(on, on ? [0, 0, 0] : undefined);
}
function setPreviewTelemetry(on: boolean) {
  previewTelemetry.value = on;
  setTelemetryEnabled(on);
}
function setPreviewLayer(key: keyof DebugLayers, value: boolean) {
  previewLayers[key] = value;
  renderer?.setDebugLayers({ [key]: value });
}
function setPreviewPreset(p: GraphicsPreset) {
  previewGraphics.value = withPreset(previewGraphics.value, p, false);
}
function refreshPreviewTrees() {
  renderer?.setMap(session.map, true);
}
function focusPreviewTrees(kind: 'oak' | 'pine') {
  const target = previewStats.targets[kind];
  if (!target) return;
  previewFreeCamera.value = true;
  renderer?.setFreeCamera(true);
  renderer?.resetFreeCamera(target, 24);
}
function setPreviewShadows(on: boolean) {
  previewGraphics.value = { ...previewGraphics.value, shadows: on ? 'aircraft' : 'off' };
}
function setPreviewSeason(season: Season) {
  previewGraphics.value = { ...previewGraphics.value, season };
}
function readPreviewMetrics() {
  if (!renderer) return undefined;
  return { cost: renderer.cost(), cam: renderer.cameraPosition() };
}
async function reloadPreview() {
  if (!previewSlug.value) return;
  clearPlaceCache(previewSlug.value);
  findPlaces();
  await useMap(previewSlug.value);
}
function focusPreviewPoint(target: [number, number, number]) {
  previewFreeCamera.value = true;
  renderer?.setFreeCamera(true, target);
}
/** A link to a place (?place=<slug>, the geodata tool's "Fly in the game"): a free flight there, if this build has it. */
async function flyLinkedPlace(slug: string) {
  const known = (await catalogFor(slug, places!)).some((p) => p.slug === slug) || findMap(slug).id === slug;
  const url = new URL(location.href);
  url.searchParams.delete('place');
  history.replaceState(null, '', url.toString());
  if (!known) return showHint(t.inGame.placeUnknown(slug), FAILED_MS);
  await fly({ ...profile.value.flight, mode: 'freeflight', map: slug, track: undefined, tutorial: undefined });
}
function exitPreview() {
  previewSlug.value = '';
  previewFreeCamera.value = false;
  renderer?.setFreeCamera(false);
  renderer?.setDebugLayers({ trees: true, streets: true, buildings: true, runways: true, worldTerrain: true, markers: false, wireframe: false, fog: true });
  setTelemetryEnabled(profile.value.telemetry);
  const url = new URL(location.href);
  url.searchParams.delete('preview');
  history.replaceState(null, '', url.toString());
  flying.value = false;
}
/**
 * Makes every tree solid, the tree file's too once it has loaded, whatever the scenery
 * detail: the same forest on every device. The scenery draws every tree near the camera
 * and the aircraft (render/field.ts).
 */
async function solidTrees() {
  const map = session.map;
  const fromFile = map.treeFile ? await loadTreeFile(map.treeFile).catch(() => []) : [];
  if (session.map !== map) return; // changed meanwhile
  const allTrees = [...map.trees, ...fromFile];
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
  if (!raceRunner || raceDone.value || starting.value) return;
  restartRace();
  showHint(t.race.modeRestarts(t.assists[level].name), FAILED_MS);
});
/** A flight mode picked in flight (in-game menu or key): shown in a toast. */
function pickLevel(assist: AssistLevel) {
  pickAssist({ ...profile.value.flight, assist });
  showHint(t.inGame.modeToast(t.assists[assist].name));
}
const cycleAssist = () => pickLevel(ASSIST_LEVELS[(ASSIST_LEVELS.indexOf(flownLevel.value) + 1) % ASSIST_LEVELS.length]);
function pickAssist({ assist, realistic }: FlightChoice) {
  if (realistic !== undefined) selectRealism(profile.value, realistic);
  if (!isAssistLevel(assist)) return;
  profile.value.flight = { ...profile.value.flight, assist };
  session.assist = assist;
  save();
}
/** Fly was tapped and the flight is not up yet: the map and the aircraft load. */
const starting = ref(false);
let flightsAsked = 0; // the last Fly pressed wins: an earlier one still loading stops
/** How long a message about something that failed stays, ms; and a start this long is reported. */
const FAILED_MS = 8000, SLOW_START_MS = 30_000;
/** Back to the menu, which waits meanwhile. */
function cancelStart() {
  flightsAsked++;
  starting.value = false;
}
async function fly(choice: FlightChoice) {
  const asked = ++flightsAsked, latest = () => asked === flightsAsked;
  const what = [choice.mode, choice.aircraft, choice.map, choice.track ?? choice.tutorial].filter(Boolean).join(' ');
  const slow = setTimeout(() => {
    reportError({ level: 'warning', code: 'flight_start_slow', message: `${what}: not up after ${SLOW_START_MS / 1000} s`, source: choice.mode });
  }, SLOW_START_MS);
  if (profile.value.graphics.goggles !== 'off') toGoggles();
  starting.value = true;
  try {
    // Painted before the scenery holds the script, else the menu just stands still: a
    // frame's callback runs before its paint, so the work waits for the task after it. Not in
    // VR: the page is not drawn there, and its frames never come while the headset draws.
    await nextTick();
    if (!inVr.value) await new Promise((painted) => requestAnimationFrame(() => setTimeout(painted)));
    await startFlight(choice, latest);
  } catch (e) {
    reportError({ level: 'error', code: 'flight_start', message: `${what}: ${describeError(e)}`, source: choice.mode });
    if (latest()) showHint(t.inGame.startFailed, FAILED_MS);
  } finally {
    clearTimeout(slow);
    if (latest()) {
      starting.value = false;
      recentFps.length = 0; // the last flight's say nothing of this one
      settling = START_SECONDS;
    }
  }
}
async function startFlight(choice: FlightChoice, latest: () => boolean) {
  reportFrames(); // the last flight's, before its aircraft is changed
  const lessonAssist = choice.mode === 'training' ? findTutorial(choice.tutorial)?.assist : undefined;
  const effectiveAssist = lessonAssist ?? (isAssistLevel(choice.assist) ? choice.assist : DEFAULT_ASSIST);
  if (choice.realistic !== undefined) selectRealism(profile.value, choice.realistic);
  profile.value.flight = { ...choice, assist: effectiveAssist, realistic: profile.value.flight.realistic };
  session.assist = effectiveAssist;
  session.wind = windIn(profile.value.wind, choice.mode);
  save();
  if (!renderer && !startRendering()) return; // tapped before the menu's aircraft was in
  await useMap(choice.map, choice.mode === 'race' ? choice.track : undefined);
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
    startingView = true;
    // VR does not fly the chase: its races start as its flights do.
    view.value = !spec ? 'ground' : choice.mode === 'race' && !inVr.value ? raceViewOf(spec, profile.value.views[spec.id]) : startViewOf(spec);
    startingView = false;
    startRace(choice);
    startMission(choice);
  }
  speed.value = 1; // a lesson or race at the last flight's 4× would be over before it is understood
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
    if (raceRunner) restartRace(); // its laps and times would be kept as this aircraft's
  }
  flying.value = true;
}

function changeLanguage(lang: string | null) {
  profile.value.language = lang;
  setLanguage(lang);
  save();
}
function changeRaceGuide(guide: RaceGuide) {
  profile.value.raceGuide = guide;
  save();
}
function changeRaceGhost(on: boolean) {
  profile.value.raceGhost = on;
  save();
}
function changeRestartInPlace(on: boolean) {
  profile.value.restartInPlace = session.restartInPlace = on;
  save();
}
function changeSoundVolume(volume: number) {
  profile.value.soundVolume = volume;
  save();
}
function changeVrPower(at: VrPower) {
  profile.value.vrPower = at;
  save();
}
function changeVibration(on: boolean) {
  profile.value.vibration = on;
  save();
  if (on) buzz(selectedPad(), 'gate'); // a try, in the hand
}
function changeMouseFlight(on: boolean) {
  profile.value.mouseFlight = on;
  save();
}
function changeLessonStickHelp(on: boolean) {
  profile.value.lessonStickHelp = on;
  save();
}
function changeSkipControlsIntro(on: boolean) {
  profile.value.skipControlsIntro = on; // from the next lesson started
  save();
}
function changeRealBattery(on: boolean) {
  profile.value.realBattery = on; // from the next flight or reset of the aircraft
  save();
}
function changeWind(setting: WindSetting) {
  profile.value.wind = setting;
  session.wind = windIn(setting, profile.value.flight.mode); // at once, mid-flight
  save();
}
function changeLookMode(mode: LookMode) {
  profile.value.lookMode = mode;
  save();
}
function changeShowWelcome(on: boolean) {
  profile.value.showWelcome = on;
  save();
}
function changeTelemetry(on: boolean) {
  profile.value.telemetry = on;
  setTelemetryEnabled(on);
  if (on && accountUser.value) {
    const installId = telemetryInstallId();
    if (installId) linkTelemetryInstall(installId).catch(reportAsyncError);
  }
  save();
}
function changeTouch(mode: TouchMode) {
  profile.value.touch = mode;
  save();
}
/** The pilot's stick mode: from Settings > Controls or the controller dialog. */
function changeStickMode(mode: StickMode) {
  profile.value.stickMode = mode;
  save();
}
function changeKeys(keys: KeyBindings) {
  profile.value.keys = keys;
  save();
}
function changeKeyRates(rates: KeyRates) {
  profile.value.keyRates = rates;
  save();
}
function changeOsd(osd: OsdSettings) {
  profile.value.osd = osd;
  save();
}
/**
 * The aircraft the OSD is drawn for; its kind's layout is shown (each kind has its own). In
 * flight, the one flown, else the last one chosen on the start screen; in the editor, a kind
 * picked there stands in with its first flyable aircraft.
 */
const layoutPick = ref<AircraftCategory>();
const osdAircraft = computed(() => {
  const base = (flying.value && flown.value) || profile.value.flight.aircraft;
  const pick = editingLayout.value && layoutPick.value;
  if (!pick || findAircraft(base)?.category === pick) return base;
  return AIRCRAFT.find((a) => a.category === pick && isFlyable(a))?.id ?? base;
});
const osdCategory = computed(() => findAircraft(osdAircraft.value)?.category ?? 'airplane');
/** The shown kind's own layout, made when it has none yet. */
function ownLayout() {
  const layouts = profile.value.osd.layouts;
  return (layouts[osdCategory.value] ??= emptyOsdLayout());
}
function moveOsdItem(orientation: Orientation, item: PlacedOsdItem, placement: OsdPlacement) {
  const l = ownLayout();
  l.places[orientation] = { ...l.places[orientation], [item]: placement };
  save();
}
/** An element's size; back at 100 % it leaves the list, so it follows any later default. */
function scaleOsdItem(item: PlacedOsdItem, scale: number) {
  const l = ownLayout();
  const { [item]: _, ...rest } = l.itemScale;
  l.itemScale = scale === 1 ? rest : { ...rest, [item]: scale };
  save();
}
function resetOsdLayout(orientation: Orientation) {
  ownLayout().places[orientation] = {};
  save();
}
/** The layouts as the editor opened, to leave without saving; and whether it asks. */
let layoutBefore = '';
const leavingLayout = ref(false);
const layoutNow = () => JSON.stringify(profile.value.osd.layouts);
function editLayout() {
  settingsOpen.value = false;
  layoutBefore = layoutNow();
  layoutPick.value = undefined;
  leavingLayout.value = false;
  editingLayout.value = true;
}
function finishLayout() {
  editingLayout.value = false;
  leavingLayout.value = false;
  settingsOpen.value = true; // back where the player started
}
/** Exit (or Esc): leave without saving, asking first when something changed. */
function exitLayout() {
  if (leavingLayout.value) leavingLayout.value = false; // Esc while asked: keep editing
  else if (layoutNow() !== layoutBefore) leavingLayout.value = true;
  else finishLayout();
}
function discardLayout() {
  profile.value.osd.layouts = JSON.parse(layoutBefore) as OsdSettings['layouts'];
  save();
  finishLayout();
}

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
const startMenuRef = ref<InstanceType<typeof StartMenu>>();
let lastPadBack = false;
let lastPadConfirm = false;
let padNavDir = '';
let padNavNext = 0;
const NAV_DEADZONE = 0.55;
/** Selection screens are active and no modal covers them: controller sticks and A/B navigate them. */
const menuNavActive = () => startMenuUp.value && !welcomeUp.value && !starting.value && !settingsOpen.value
  && !calibrating.value && !setupFor.value;
/**
 * Standard gamepad A/B and calibrated stick/D-pad navigation on the selection screens, plus B
 * to open the menu in flight when unassigned and A to confirm Race/Training summary dialogs.
 */
function padMenu(running: boolean, input: Controls) {
  const p = pad.value;
  const gp = p?.standard ? navigator.getGamepads()[p.index] : null;
  // In VR the page's screens are not seen: its own menu reads the controller (stepVrPanels).
  const nav = menuNavActive() && !inVr.value;
  const backDown = !!gp?.buttons[1]?.pressed;
  if (backDown && !lastPadBack) {
    if (nav) {
      if (!startMenuRef.value?.goBack() && canReturn.value) flying.value = true;
    } else if (starting.value && !running) {
      cancelStart();
    } else if (inVr.value && backToFlight()) {
      flying.value = true;
    } else if (running && !calibrating.value && p && defaultMenuChannel(mapping.value, p, 1) !== null) {
      flying.value = false;
    }
  }
  lastPadBack = backDown;

  const confirmDown = !!gp?.buttons[0]?.pressed;
  if (confirmDown && !lastPadConfirm) {
    if (nav) startMenuRef.value?.confirm();
    else if (!inVr.value && flying.value && (raceDone.value || trainingComplete.value || missionDone.value) && !settingsOpen.value && !calibrating.value) {
      (document.activeElement as HTMLElement | null)?.click();
    }
  }
  lastPadConfirm = confirmDown;

  if (!nav || !p) {
    padNavDir = '';
    return;
  }
  let dx = 0, dy = 0;
  if (gp) {
    if (gp.buttons[14]?.pressed) dx = -1;
    else if (gp.buttons[15]?.pressed) dx = 1;
    if (gp.buttons[12]?.pressed) dy = -1;
    else if (gp.buttons[13]?.pressed) dy = 1;
    if (!dx && !dy) {
      const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
      if (Math.abs(ax) > NAV_DEADZONE || Math.abs(ay) > NAV_DEADZONE) {
        if (Math.abs(ax) >= Math.abs(ay)) dx = ax > 0 ? 1 : -1;
        else dy = ay > 0 ? 1 : -1;
      }
    }
  } else if (Math.abs(input.roll) > NAV_DEADZONE || Math.abs(input.pitch) > NAV_DEADZONE) {
    if (Math.abs(input.roll) >= Math.abs(input.pitch)) dx = input.roll > 0 ? 1 : -1;
    else dy = input.pitch > 0 ? 1 : -1;
  }
  const key = dx || dy ? `${dx},${dy}` : '';
  if (!key) {
    padNavDir = '';
    return;
  }
  const now = performance.now();
  if (key !== padNavDir) {
    padNavDir = key;
    padNavNext = now + 380;
    startMenuRef.value?.navigate(dx, dy);
  } else if (now >= padNavNext) {
    padNavNext = now + 160;
    startMenuRef.value?.navigate(dx, dy);
  }
}
/** Start's raw channel when it opens the menu by default (defaultMenuChannel). In VR, where the
 *  page's pause button is not seen, also when it only arms (the known setups) and no drone is flown. */
function startChannel() {
  const p = pad.value;
  if (!p) return null;
  const channel = defaultMenuChannel(mapping.value, p);
  if (channel !== null || !inVr.value || !p.standard || !mapping.value || mapping.value.menu || flownDrone.value) return channel;
  const start = p.axes + STANDARD_START;
  return controlsByChannel(mapping.value).get(start)?.every((name) => name === 'arm') ? start : null;
}
watch(flying, () => { controlsOpen.value = false; });
/** The controller for the card of what each part does: its Start with the menu it opens by default. */
const cardPad = computed(() => {
  const p = pad.value, m = mapping.value;
  if (!p || !m) return undefined;
  const start = defaultMenuChannel(m, p);
  return {
    name: padName.value, axes: p.axes, parts: xboxPartsOf(p, padConfig.value?.type ?? p.info.type), hotas: hotasPartsOf(), joycon: joyconPartsOf(p, padConfig.value?.type ?? p.info.type), switchPro: switchProPartsOf(p, padConfig.value?.type ?? p.info.type),
    mapping: start === null ? m : { ...m, menu: { channel: start, rest: 0, min: 0, max: 1, sign: 1 as const } },
  };
});
const flownKind = computed(() => {
  const category = flown.value ? findAircraft(flown.value)?.category : undefined;
  return category === 'drone' ? 'drones' : category === 'helicopter' ? 'helicopter' : 'airplanes';
});
/** Whether a gamepad's Start pauses, by default or as the player set it. */
function startPauses() {
  const p = pad.value;
  return !!p?.standard && (startChannel() !== null || mapping.value?.menu?.channel === p.axes + STANDARD_START);
}
/** Start on a standard gamepad, 1 while held, when it opens the menu (startChannel); undefined otherwise. */
function padStart() {
  const p = pad.value;
  const channel = startChannel();
  if (!p || channel === null) return undefined;
  return navigator.getGamepads()[p.index]?.buttons[channel - p.axes]?.pressed ? 1 : 0;
}
/** On the selection screens over a paused run, with no setup or settings open: a button can
 *  go back to the flight. */
const backToFlight = () => startMenuUp.value && !welcomeUp.value && !starting.value && canReturn.value && !settingsOpen.value
  && !calibrating.value && !setupFor.value;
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
/** Faults that raise no error by themselves: a position that is no number, controls set up wrong. */
function watchFlight(elapsed: number) {
  const s = session.aircraft.state;
  const about = `${flown.value}, ${pad.value?.key ?? 'no controller'}`;
  const sum = [...s.position, ...s.velocity, ...s.orientation].reduce((a, b) => a + b, 0);
  if (!Number.isFinite(sum)) {
    reportError({ level: 'error', code: 'flight_not_finite', message: `${about}: position ${s.position.join(', ')}, controls ${JSON.stringify(controls)}`, source: flown.value });
    useAircraft(flown.value!);
    reset();
    return;
  }
  // Only controllers: a key is held on purpose. A lesson moves and stops the controls itself.
  if (!inputs.isActive(padSource) || trainingRunner || raceSnapshot.value?.holdControls) return;
  const { roll, pitch, yaw, throttle } = controls;
  const problem = controlWatch.update(Math.min(elapsed, 0.1), { roll, pitch, yaw, throttle, position: s.position, crashed: s.crashed });
  if (problem) reportError({ level: 'warning', code: problem.code, message: `${problem.message} (${about})`, source: pad.value?.key });
}

function frame(elapsed: number) {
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
  let running = flying.value && !controlsOpen.value && !vrGuideOpen.value && !settingsOpen.value && !calibrating.value && !editingLayout.value && !setupFor.value && !trainingComplete.value
    && !raceDone.value && !raceLoading.value && !groundLoading.value && !missionDone.value && !replay.value && !bugOpen.value;
  padMenu(running, input);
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
  if (running && !lookHeld && (side || up || !isAhead(viewLook))) {
    // At real speed, not the sim's: fast forward does not spin the head.
    viewLook = stepLook(viewLook, side, up, Math.min(elapsed, 0.1), profile.value.lookMode);
    renderer?.setLook(viewLook);
  }
  // A long frame (a hitch, a hidden tab) is cut short, then sped up (MAX_ADVANCE).
  const stepDt = Math.min(elapsed, 0.1) * speed.value;
  // A standing start holds the controls at idle through the countdown; an engine-out mission cuts the throttle.
  const flightControls = trainingRunner && running ? trainingRunner.filterControls(controls, session.aircraft.state, stepDt)
    : raceSnapshot.value?.holdControls ? NEUTRAL
    : missionRunner?.engineOut ? withEngineOut(controls)
    : controls;
  // A lesson's step can hold the world still while it shows a control (the controls still read).
  // Faster than life the hands' sticks count for less (core fastForward.ts), but not in a lesson or a race.
  if (trainingRunner || raceRunner) fastSticks.reset();
  const flownWith = trainingRunner || raceRunner ? flightControls : fastSticks.apply(flightControls, speed.value, running ? elapsed : 0);
  session.update(stepDt, flownWith, running && !trainingSnapshot.value?.freeze);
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
    const ghostShown = lapRunning && profile.value.raceGhost && !!raceGhost && ghostPose(raceGhost, snap.lapClock, ghostAt.position, ghostAt.orientation);
    renderer?.setGhost(ghostShown ? ghostAt : null);
    const guide = profile.value.raceGuide;
    renderer?.setRaceProgress({ next: snap.nextStep, after: snap.afterStep, missed: snap.missed, guide: guide === 'track' ? undefined : guide });
  }
  if (trainingRunner && running) {
    const snap = trainingRunner.update(stepDt, session.aircraft.state, flightControls, session.aircraft.assist);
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
  if (renderer && (raceArrowTarget || profile.value.osd.show.homeArrow)) {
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
      hitches?.(elapsed, renderer, view.value);
    }
    if (frameStats.seconds - keptAt >= KEEP_EVERY) reportFrames(false);
  }
  const s = session.aircraft.state;
  Object.assign(status, session.status);
  const { x0, x1, z0, z1 } = session.status.area, [px, , pz] = s.position, half = Math.min(x1 - x0, z1 - z0) / 2;
  status.reach = half && Math.max(0, Math.min(1 - Math.min(px - x0, x1 - px, pz - z0, z1 - pz) / half, status.distance / half));
  status.height = s.position[1] - (flown.value ? heightFrom(session.map, startKindOf(findAircraft(flown.value)!)) : 0);
  status.assist = session.aircraft.assist;
  status.assistBySwitch = session.status.assistBySwitch;
  status.speed = Math.hypot(...s.velocity);
  if (s.crashed && !status.crashed && running) feel('crash');
  status.crashed = s.crashed;
  status.inWater = s.crashed && !!s.inWater;
  status.turtle = s.turtle;
  if (running) followTurtle(s.turtle, rotate(s.orientation, [0, 1, 0])[1] > 0.7);
  status.trim = s.trim ?? 0;
  status.stall = stallWarning(s, status.stall);
  // The fly timer: sim seconds with the throttle up; a clock that went back is a new flight.
  const simTime = session.sim.time;
  if (simTime < lastSimTime) status.flyTime = 0;
  else if (controls.throttle > FLY_TIMER_THROTTLE && !s.crashed) status.flyTime += simTime - lastSimTime;
  lastSimTime = simTime;
  const pw = s.power;
  status.power = !!pw;
  status.rpm = pw?.rpm ?? 0;
  status.volts = pw?.volts ?? 0;
  status.amps = pw?.amps ?? 0;
  status.charge = pw?.charge ?? 0;
  status.fuel = pw?.fuel ?? -1;
  const r = s.rotor;
  status.rotorRpm = r?.rpm ?? 0;
  status.rotorWarning = !r || s.crashed ? undefined
    : r.lowRpm ? ((controls.aux?.throttleHold ?? 0) >= 0.5 ? 'lowRpmHold' : 'lowRpm') : r.lowG ? 'lowG' : r.vortexRing ? 'vortexRing' : r.highRpm ? 'highRpm' : undefined;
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
      nextDevReadout = nextFpsReadout; // at the same moment, one repaint
    }
  }
  const flap = s.parts?.flap ?? 0;
  status.flap = flap;
  status.flapMax = flownFlapMax.value;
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
// frameRateVerdict, whose checks one slow second (the scenery's build) can't pass.
const KEEP_EVERY = import.meta.env.DEV ? 10 : 120;
let keptAt = 0; // seconds of the flight in the report last kept
const MIN_REPORT = 10; // shorter stretches say little
const SLOW_FPS = 40;
/** In VR the rate to keep is the headset's: lowered under this share of it (65 at 72 Hz), not below Medium. */
const VR_SLOW_SHARE = 0.9;
const recentFps: number[] = [];
/** Seconds not counted after the settings change: building the scenery again stutters. */
const SETTLE_SECONDS = 5;
/** Nor these after a flight starts: its scenery, shaders and aircraft still come in. */
const START_SECONDS = 15;
let settling = 0;
/** The settings and frame rate before the preset was last lowered, till its effect is known. */
let lowered: { from: GraphicsSettings; fps: number } | undefined;
let held = false; // the device holds the frame rate at 30: no lower preset helps
const frameStats = createFrameStats(checkFrameRate);
const viewCosts = createViewCosts();

/** The flight's report: ended with it, or only kept while it goes on. */
function reportFrames(ended = true) {
  if (previewSlug.value && !previewTelemetry.value) return;
  const totals = ended ? frameStats.take() : frameStats.totals(), views = ended ? viewCosts.take() : viewCosts.totals();
  keptAt = ended ? 0 : frameStats.seconds;
  const { battery, near } = hottest, heat = battery === undefined && near === undefined ? undefined : { battery, near: near && Number(near.toFixed(2)) };
  if (ended) {
    keepReport(null);
    hottest = {};
  }
  if (!totals || totals.seconds < MIN_REPORT || !renderer) return;
  const g = profile.value.graphics;
  // In VR: the headset's frames, both eyes' pixels.
  const layer = vr?.session.renderState.baseLayer;
  const drawn = layer ? { width: layer.framebufferWidth, height: layer.framebufferHeight, xr: true } : {};
  (ended ? track : keepReport)({
    type: 'performance', ...totals, ...renderer.info(), ...drawn, preset: presetOf(g), autoPreset: g.autoPreset,
    browser: browserSummary(), cores: navigator.hardwareConcurrency || undefined, memory: deviceMemory(),
    aircraft: profile.value.flight.aircraft, map: session.map.id, shadows: g.shadows, scenery: g.scenery, views,
    page: Math.round(performance.now() / 1000), heat,
  });
}
// Registered before telemetry's own listener (setTelemetryEnabled, after the profile loads),
// so the report is queued before the queue is sent.
const onVisibility = () => { if (document.hidden) reportFrames(); };
document.addEventListener('visibilitychange', onVisibility);

function checkFrameRate(fps: number) {
  if (previewSlug.value) return;
  if (settling > 0) {
    settling--;
    return;
  }
  recentFps.push(fps);
  if (recentFps.length > FRAME_RATE_SECONDS) recentFps.shift();
  const g = profile.value.graphics;
  // With a frame-rate limit, slow is what the player asked for.
  if (!g.autoPreset || g.fpsLimit) return;
  const verdict = frameRateVerdict(recentFps, vr ? VR_SLOW_SHARE * (vr.session.frameRate ?? 72) : SLOW_FPS);
  if (!verdict) return;
  const { average } = verdict;
  const before = lowered;
  lowered = undefined;
  if (before && heldAt30(before.fps, average)) {
    held = true;
    applyGraphics(before.from).catch(reportAsyncError);
    showHint(t.graphics.heldAt30(t.graphics.presets[presetOf(before.from) as GraphicsPreset]), 4000);
    return;
  }
  if (!verdict.slow || (held && average >= 28)) return;
  const lower = lowerPreset(g);
  // In VR, Low looks too poor to fly (Frank, 2026-12-18): Medium is the floor there.
  if (!lower || (vr && lower === 'low')) return;
  lowered = { from: g, fps: average };
  applyGraphics(withPreset(g, lower, true)).catch(reportAsyncError);
  showHint(t.graphics.lowered(t.graphics.presets[lower]), 4000);
}

let renderer: Renderer | undefined;
let mapLoaded = false; // the scenery waits for the first map's terrain: built without it, it was all built twice
let look: AirplaneLook | undefined; // what the renderer shows, kept across restarts

let drawnAntialias = true; // as the renderer was started: WebGL fixes it

function startRendering(): Renderer | undefined {
  drawnAntialias = (previewSlug.value ? previewGraphics.value : profile.value.graphics).antialias;
  try {
    renderer = startRenderer(
      canvas.value!, frame, shownView, () => session.status.area, graphicsFailure,
      () => (previewSlug.value ? previewGraphics.value : drawnGraphics.value),
      () => radioScreen.value,
      graphicsLost,
    );
  } catch (e) {
    renderer = undefined;
    graphicsFailed.value = true;
    reportError({ level: 'fatal', code: 'webgl_unavailable', message: describeError(e), source: 'renderer' });
    return undefined;
  }
  if (look) renderer.setAircraft(look);
  renderer.setSolid(solidAt);
  if (mapLoaded) renderer.setMap(session.map);
  if (previewSlug.value) {
    renderer.setDebugLayers(previewLayers);
    if (previewFreeCamera.value) renderer.setFreeCamera(true, [0, 0, 0]);
  }
  if (trainingSnapshot.value) showTraining(trainingSnapshot.value);
  if (raceRunner) renderer.setRace(raceRunner.track, raceStartSlot(raceRunner));
  renderer.setDrawing(drawing.value);
  return renderer;
}
/** The 3D view stops behind the full-screen start menu, settings and controller setup, but not
 *  in VR: the headset would have no picture. */
const drawing = computed(() => !(startMenuUp.value || settingsOpen.value || calibrating.value) || inVr.value);
watch(startMenuUp, (up) => {
  if (!up) startScene().catch(reportAsyncError);
});
watch(drawing, (on) => renderer?.setDrawing(on));
watch(() => settingsOpen.value || calibrating.value, coverTurntable); // the menu's aircraft, under them
/**
 * The 3D view with the last map and aircraft, parked behind the start menu. It waits till the
 * player has the menu's aircraft in view and picks no other for a moment: built on the same
 * thread, the scenery holds back every aircraft until it is done.
 */
async function startScene() {
  if (renderer) return;
  const active = startRendering();
  if (!active) return;
  if (menuModel) active.prepareModel(menuModel);
  await useMap(previewSlug.value || profile.value.flight.map);
}
const BROWSING_MS = 2000;
let browsing: ReturnType<typeof setTimeout> | undefined;
let menuModel: string | undefined; // of the aircraft the menu shows
/** The menu's aircraft is on its way, or in: its flight model next, while the player looks at it. */
function menuLoading(on: boolean, aircraft?: AircraftSpec) {
  clearTimeout(browsing);
  if (on) return;
  menuModel = aircraft?.flight?.look.model;
  if (renderer) {
    if (menuModel) renderer.prepareModel(menuModel);
  } else browsing = setTimeout(() => { if (startMenuUp.value && canvas.value) startScene().catch(reportAsyncError); }, BROWSING_MS);
}

/** From the settings screen: the player chose, so the game no longer changes the preset. */
const changeGraphics = (graphics: GraphicsSettings) => {
  if (graphics.goggles !== 'off' && profile.value.graphics.goggles === 'off') toGoggles();
  return applyGraphics({ ...graphics, autoPreset: false });
};

// FPV goggles, or a headset with the phone in it (render/goggles.ts): the view twice, side by side. On a phone nobody can touch
// the screen then, so it wants a controller, and the whole screen on its side; until it has them the flight looks as ever,
// and a bell says what is missing. What needs a tap (menus, results, a checklist) shows as ever too.
const upright = useMedia('(orientation: portrait)');
const gogglesNeed = computed<GogglesNeed | undefined>(() => {
  if (profile.value.graphics.goggles === 'off' || inVr.value || onComputer.value) return undefined;
  if (!pad.value) return 'controller';
  if (upright.value) return 'landscape';
  return canFullscreen && !fullscreen.value ? 'fullscreen' : undefined;
});
const gogglesOn = computed(() => profile.value.graphics.goggles !== 'off' && !gogglesNeed.value && !inVr.value && flying.value && !previewSlug.value
  && !settingsOpen.value && !calibrating.value && !suggestCalibration.value && !padAdvice.value && !controlsOpen.value && !checklistOpen.value && !replay.value && !raceDone.value && !missionDone.value && !trainingComplete.value);
/** The settings as drawn now: without the goggles while they wait. */
const drawnGraphics = computed<GraphicsSettings>(() => (gogglesOn.value ? profile.value.graphics : { ...profile.value.graphics, goggles: 'off' }));
/** Full screen and on its side, if it can fly in the goggles' view: a tap or a key asked for it. */
function toGoggles() {
  if (pad.value || onComputer.value) fullLandscape().catch(reportAsyncError);
}
/** In the goggles' view the buttons show for a while after a tap. */
const BUTTONS_MS = 5000;
const buttonsUp = ref(false);
let hideButtons: ReturnType<typeof setTimeout> | undefined;
function showButtons() {
  if (!gogglesOn.value) return;
  buttonsUp.value = true;
  clearTimeout(hideButtons);
  hideButtons = setTimeout(() => { buttonsUp.value = false; }, BUTTONS_MS);
}
onBeforeUnmount(tapWhileHolding());
addEventListener('pointerdown', showButtons);
onBeforeUnmount(() => { removeEventListener('pointerdown', showButtons); clearTimeout(hideButtons); });
const buttonsShown = computed(() => !gogglesOn.value || buttonsUp.value);
watch(buttonsShown, (shown) => { document.documentElement.classList.toggle('no-buttons', !shown); }); // the bug report's tab is no part of this app

async function applyGraphics(graphics: GraphicsSettings) {
  reportFrames(); // what was measured belongs to the old settings
  recentFps.length = 0;
  settling = SETTLE_SECONDS;
  profile.value.graphics = graphics;
  save();
  // Not in VR, where a new renderer would end the headset's picture: antialiasing stays as it was.
  if (!renderer || inVr.value || graphics.antialias === drawnAntialias) return;
  renderer.stop();
  renderer = undefined; // asked again before the new one is up: that one takes the latest settings
  canvasKey.value++;
  await nextTick(); // the new canvas is in the page
  startRendering();
}

// Zooming with a pinch or Ctrl + wheel changes the current view's field-of-view setting.
const hint = ref(''); // a short message over the view
let zoomRaw: number | undefined; // unrounded value during a gesture, so small steps add up
let hideHint: ReturnType<typeof setTimeout> | undefined;
let gestures: ReturnType<typeof createViewGestures> | undefined;

function showHint(text: string, ms = 1200) {
  hint.value = text;
  clearTimeout(hideHint);
  hideHint = setTimeout(() => { hint.value = ''; }, ms);
}
// In flight, a short toast names the view or time speed just picked (the quick buttons show icons only).
watch(view, (v) => { if (flying.value) showHint(t.inGame.viewToast(t.views[flownFpv.value && v === 'cockpit' ? 'fpv' : v])); });
// The flight mode switch, as a radio announces it, so it never changes how the aircraft flies unseen.
watch(() => [status.assist, status.assistBySwitch] as const, ([level, bySwitch]) => {
  if (flying.value && bySwitch && level) showHint(t.osd.switchCall(t.assists[level].name), 2500);
});
watch(speed, (x) => { if (flying.value) showHint(t.inGame.speedToast(`${x}×`)); });
function zoomBy(degrees: number) {
  const current = view.value;
  const fov = profile.value.graphics.fov;
  zoomRaw = Math.max(-FOV_RANGE, Math.min(FOV_RANGE, (zoomRaw ?? fov[current]) + degrees));
  fov[current] = Math.round(zoomRaw);
  if (current === 'ground') { // its angle follows the aircraft's distance: the player's part only
    showHint(t.zoomTimes(t.views.ground, groundZoom(fov.ground).toFixed(1)));
    return;
  }
  // The angle itself, not only the change: zooming out always makes it larger.
  const angle = Math.round(renderer?.fieldOfView(current, fov[current]) ?? 0);
  const name = t.views[flownFpv.value && current === 'cockpit' ? 'fpv' : current];
  showHint(t.zoomHint(name, t.graphics.degrees(String(angle)), signedDegrees(fov[current])));
}
/** A finger dragged across the short side of the screen turns the view this far, rad. */
const DRAG_TURN = 2.2;
/** The picture goes along with the finger: dragged left, the view turns right. The ground view follows the aircraft. */
function dragLook(x: number, y: number) {
  if (!flying.value || view.value === 'ground') return;
  lookHeld = true;
  const turn = DRAG_TURN / Math.min(innerWidth, innerHeight);
  viewLook = turnLook(viewLook, -x * turn, y * turn);
  renderer?.setLook(viewLook);
}
function zoomDone() {
  zoomRaw = undefined;
  save();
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

/** Told apart from the failures to start that follow it: a browser gives a page that lost it twice no other. */
function graphicsLost(held: string) {
  reportError({ level: 'fatal', code: 'webgl_context_lost', message: `${session.map.id}, ${profile.value.flight.aircraft}, ${presetOf(profile.value.graphics)}: ${held}`, source: 'renderer', gpu: renderer?.info().gpu });
}

// The back button goes back a screen, as Esc does, and never leaves the game.
const stopBackGuard = guardBackButton(pressEscape);
const stopProfileSync = syncingProfileStore.onSynced(applySyncedProfile);
onMounted(async () => {
  profile.value = await store.load();
  setLanguage(profile.value.language);
  setTelemetryEnabled(previewSlug.value ? false : profile.value.telemetry);
  if (!benchOn && !previewSlug.value) {
    restoreAccount().catch(reportAsyncError);
    addEventListener('online', onOnline);
  }
  session.restartInPlace = profile.value.restartInPlace;
  const assist = profile.value.flight.assist;
  session.assist = isAssistLevel(assist) ? assist : DEFAULT_ASSIST;
  // First visit: graphics to suit the device, until measured (see checkFrameRate).
  const g = profile.value.graphics;
  firstVisit.value = !profile.value.updatedAt;
  welcomeUp.value = previewSlug.value ? false : profile.value.showWelcome;
  if (['google', 'steam'].includes(new URLSearchParams(location.search).get('authReturn') ?? '')) {
    welcomeUp.value = false;
    settingsTab.value = 'account';
    settingsOpen.value = true;
  }
  if (previewSlug.value) {
    flying.value = true;
    previewGraphics.value = { ...profile.value.graphics, autoPreset: false };
    profile.value.flight = { ...profile.value.flight, map: previewSlug.value };
  }
  const linkedPlace = previewSlug.value ? '' : new URLSearchParams(location.search).get('place')?.trim();
  if (linkedPlace) welcomeUp.value = false;
  if (!profile.value.updatedAt && g.autoPreset) profile.value.graphics = withPreset(g, guessPreset(), true);
  loaded.value = true;
  gestures = createViewGestures(() => (flying.value || editingLayout.value) && !settingsOpen.value && !(previewSlug.value && previewFreeCamera.value), zoomBy, zoomDone, dragLook, () => { lookHeld = false; });
  findPlaces();
  if (linkedPlace) flyLinkedPlace(linkedPlace).catch(reportAsyncError);
  useAircraft(profile.value.flight.aircraft); // shown parked behind the start screen
  // Else once the menu's aircraft shows (menuLoading), also under the welcome screen.
  const mapReady = benchOn || !startMenuUp.value ? startScene() : undefined;
  if (benchOn) {
    mapReady!.then(async () => {
      flying.value = true;
      const { startBench } = await import('./dev/bench');
      startBench(() => renderer!, (v) => { view.value = v; });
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
  removeEventListener('keydown', keyPressed);
  removeEventListener('keydown', recordingKey);
  removeEventListener('click', onUiClick, { capture: true });
  document.removeEventListener('visibilitychange', onVisibility);
  clearTimeout(headsetTipTimer);
  clearTimeout(browsing);
  clearTimeout(hideHint);
  stopProfileSync();
  removeEventListener('hashchange', onHashChange);
  renderer?.stop();
  sound.dispose();
  inputs.dispose();
  gestures?.dispose();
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
  <canvas :key="canvasKey" ref="canvas" />

  <div v-if="graphicsFailed" class="graphics-error" role="alert">
    <p>{{ t.graphicsError }}</p>
    <button @click="reloadPage">{{ t.reload }}</button>
  </div>

  <ControllerStatus
    v-if="loaded && !welcomeUp && !settingsOpen && !editingLayout && (!flying || !!pad && controllerActive) && buttonsShown" :connected="!!pad" :ready="!!mapping" :name="padName"
    :count="pads.length"
    @open="settingsTab = 'controls'; settingsOpen = true"
  />

  <button
    v-if="flying && !previewSlug && !inVr && !settingsOpen && !editingLayout && (cardPad || onComputer) && buttonsShown" class="controls-help"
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
  <!-- Under the welcome screen too: its aircraft loads meanwhile. -->
  <StartMenu v-if="startMenuUp" ref="startMenuRef" :inert="welcomeUp || starting" :class="{ starting }" :initial="profile.flight" :progress="profile.progress"
    :places="placeCatalog"
    :closable="canReturn" :after-run="hasFlown" :first-visit="firstVisit" :switch-bound="!!mapping?.flightMode"
    :switch-level="status.assistBySwitch ? status.assist : undefined" :pad-hints="!!pad?.standard" @fly="fly" @resume="resumeWith" @change="pickAssist" @configure="setupFor = $event" @settings="settingsOpen = true" @close="flying = true"
    :recordings="!!recordings" @save-recording="saveRecording" @open-recording="openRecording().catch(reportAsyncError)"
    @loading="menuLoading"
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
    :beckon="showingPause" :assist="inRace ? undefined : flownLevel" :assist-by-switch="status.assistBySwitch"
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
      :input-kind="trainingInputKind" :stick-mode="profile.stickMode"
      @retry-step="retryTrainingStep" @restart-lesson="replayLesson" @skip-step="skipTrainingStep"
    /></Live>
    <Live><RaceHud v-if="flying && raceSnapshot && !raceDone && !raceLoading" :snapshot="raceSnapshot" /></Live>
    <Live><MissionHud v-if="flying && missionSnapshot && shownMission && !missionDone" :mission-id="missionId" :mission="shownMission" :snapshot="missionSnapshot" :assist="status.assist" @level="pickLevel" /></Live>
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
    v-if="flying && trainingSnapshot?.phase === 'lesson_complete'"
    :snapshot="trainingSnapshot" :unlocked="trainingUnlocked"
    :best="profile.progress.tutorials[trainingSnapshot.tutorialId]"
    @replay="replayLesson" @next="startNextLesson" @menu="flying = false"
  /></Live>

  <Checklist
    v-if="flownChecklist" :key="startNumber" v-show="flying && checklistOpen" :kind="flownChecklist" :keys="onComputer ? profile.keys : undefined"
    @close="checklistOpen = false"
  />
  <BuildTag v-if="!gogglesOn" />
  <div v-if="flying && (raceLoading || groundLoading)" class="race-loading" role="status">{{ raceLoading ? t.race.loading : t.starts.ground }}</div>
  <RaceSummary
    v-if="flying && raceRunner && raceDone" :track="raceName"
    :laps="raceRunner.laps(RACER)" :result="raceRunner.result(RACER)" :best="raceRunner.bestLap(RACER)"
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
    v-if="settingsOpen" v-model:tab="settingsTab" :profile="profile" :device-id="pad?.id ?? ''" :device-name="padName"
    :device-key="pad?.calibration ?? ''" :show-keyboard="onComputer" :account-user="accountUser" :in-use="canReturn ? profile.flight : undefined"
    :devices="pads" :device-index="pad?.index" @select-controller="selectPad"
    @account-change="setSignedInAccount" @sync-account="syncingProfileStore.syncNow(profile)"
    @use-controller="useController" @delete-controller="deleteController" @import-controller="importController"
    @close="settingsOpen = false" @language="changeLanguage" @telemetry="changeTelemetry" @restart-in-place="changeRestartInPlace" @vr-power="changeVrPower" @race-guide="changeRaceGuide" @race-ghost="changeRaceGhost" @show-welcome="changeShowWelcome" @look-mode="changeLookMode" @real-battery="changeRealBattery" @wind="changeWind" @skip-controls-intro="changeSkipControlsIntro" @lesson-stick-help="changeLessonStickHelp" @vibration="changeVibration" @mouse-flight="changeMouseFlight" @sound-volume="changeSoundVolume"
    @touch="changeTouch" @calibrate="calibrating = true" @graphics="changeGraphics" @osd="changeOsd" @edit-layout="editLayout"
    @keys="changeKeys" @key-rates="changeKeyRates" @stick-mode="changeStickMode"
  />

  <button v-if="vrReady && flying && !inVr" class="vr-test" @click="startVr">{{ t.vrTest }}</button>

  <!-- Not over the settings, where it would cover the controller's own buttons. -->
  <aside v-if="suggestCalibration && !settingsOpen" class="calibrate-prompt" :class="{ 'over-menu': startMenuUp }" role="alert">
    <span>{{ knownPrompt }}</span>
    <button @click="calibrating = true">{{ padKnown ? t.knownController.check : t.calibrate }}</button>
    <button v-if="padKnown?.flies" @click="keepKnown">{{ t.knownController.keep }}</button>
    <button @click="laterFor.add(pad!.key)">{{ t.later }}</button>
  </aside>
  <aside v-else-if="padAdvice && !settingsOpen" class="calibrate-prompt" :class="{ 'over-menu': startMenuUp }" role="status">
    <span>{{ padAdvice.text }}</span>
    <button @click="adviceSeen.add(pad!.key)">{{ t.knownController.gotIt }}</button>
  </aside>
  <aside v-else-if="headsetTip" class="calibrate-prompt top small" role="status">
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
.vr-test { position: fixed; right: 16px; top: 50%; z-index: 9; min-height: 44px; padding: 0 18px; }
kbd {
  display: inline-block; min-width: 1.4em; margin-left: 0.5em; padding: 0 0.3em; box-sizing: border-box;
  border: 1px solid currentColor; border-radius: 4px; opacity: 0.7;
  font: 600 0.8em/1.4 system-ui, sans-serif; text-align: center;
}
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
