<script setup lang="ts">
import {
  computed, nextTick, onBeforeUnmount, onErrorCaptured, onMounted, reactive, ref, watch, watchEffect,
} from 'vue';
import { DEFAULT_STICK_MODE, NEUTRAL, sticksFor, type StickMode } from '@f-light/core/input';
import type { KeyBindings } from '@f-light/core/keys';
import { layoutOf } from '@f-light/core/telemetry';
import { SimpleTrainer } from '@f-light/core/flightModel';
import { AIRCRAFT, findAircraft, isFlyable, type AirplaneLook } from '@f-light/core/aircraft';
import { Simulation } from '@f-light/core/simulation';
import { defaultProfile, type ControllerProfile, type Profile, type TouchMode } from '@f-light/core/profile';
import {
  FOV_RANGE, type GraphicsSettings, type Orientation, type OsdItem, type OsdPlacement, type OsdSettings,
} from '@f-light/core/settings';
import { localProfileStore as store } from './platform/localProfileStore';
import { useGamepad } from './input/gamepad';
import { createKeyboard } from './input/keyboard';
import { createInputs } from './input/sources';
import { createTouchSticks } from './input/touch';
import { prefersTouch } from './platform/device';
import { reportError, setTelemetryEnabled, track } from './platform/telemetry';
import { nextView, startRenderer, type Renderer, type ShaderFailure, type View } from './render/scene';
import { i18n, setLanguage, signedDegrees, t } from './i18n';
import ControllerDialog from './ui/ControllerDialog.vue';
import Osd from './ui/osd/Osd.vue';
import SettingsScreen, { type SettingsTab } from './ui/SettingsScreen.vue';
import { createZoomGestures } from './platform/zoom';
import StartMenu, { type FlightChoice } from './ui/StartMenu.vue';
import { controls, raw, status } from './ui/live';
import { keyHints, keyLabel } from './ui/keyHints';
import { stickMode } from './ui/stickMode';
import ViewButton from './ui/ViewButton.vue';
import VirtualStick from './ui/VirtualStick.vue';

const LOCAL = 'local';
const sim = new Simulation();
sim.add(LOCAL, new SimpleTrainer());

const canvas = ref<HTMLCanvasElement>();
const canvasKey = ref(0); // a new canvas for a new renderer: WebGL fixes antialias per canvas
const view = ref<View>('ground');
const profile = ref<Profile>(defaultProfile());
const settingsOpen = ref(false); // pauses the simulation while open
const settingsTab = ref<SettingsTab>('general');
const editingLayout = ref(false); // dragging OSD elements around; also paused
const calibrating = ref(false);
const laterFor = reactive(new Set<string>()); // controllers whose calibration prompt was put off
const loaded = ref(false);
const flying = ref(false); // false while the start screen is up
const hasFlown = ref(false); // the start screen can then be closed to resume that flight
const graphicsFailed = ref(false);

const { pad, config: padConfig, mapping, name: padName, source: padSource } = useGamepad(profile);
watch(() => pad.value?.id, () => { calibrating.value = false; }); // that controller went away
const radioActive = computed(() => !!mapping.value);
// On a computer the keys are shown on screen and can be changed in the settings.
const onComputer = !prefersTouch();
watchEffect(() => { keyHints.value = onComputer ? profile.value.keys : null; });
// A controller with no calibration yet: new, or the first time the game is opened with it.
const suggestCalibration = computed(() =>
  loaded.value && !!pad.value && !mapping.value && !calibrating.value && !editingLayout.value
  && !laterFor.has(pad.value.key));
const showTouch = computed(() => {
  const mode = profile.value.touch;
  return !radioActive.value && (mode === 'on' || (mode === 'auto' && prefersTouch()));
});

// Every input source in use is combined; see input/sources.ts. The keyboard always works.
const keyboard = createKeyboard(() => profile.value.keys, onKey);
const touch = createTouchSticks(() => flying.value && showTouch.value, () => profile.value.touchStickMode);
const sticks = touch.sticks;
const touchAxes = computed(() => sticksFor(profile.value.touchStickMode)); // [left, right]
watch(() => profile.value.touchStickMode, () => touch.source.reset?.()); // throttle stick back to idle
// The OSD draws the sticks in the mode of what is being flown: the calibrated controller's,
// else the touch sticks' (also for the keyboard alone).
watchEffect(() => {
  stickMode.value = radioActive.value ? padConfig.value?.mode ?? DEFAULT_STICK_MODE : profile.value.touchStickMode;
});
const inputs = createInputs([keyboard, touch.source, padSource]);

const save = () => void store.save(profile.value);

function reset() {
  crashLeft = undefined;
  sim.get(LOCAL).reset();
  inputs.reset();
}
/** Reload bypassing the cache: Firefox honours the non-standard flag, others ignore it. */
const reloadPage = () => (location as Location & { reload(force?: boolean): void }).reload(true);

function saveCalibration(controller: ControllerProfile) {
  const key = pad.value!.key; // the dialog is only open while the controller is connected
  profile.value.controllers[key] = controller;
  calibrating.value = false;
  track({
    type: 'controller_saved', key, controllerType: controller.type,
    name: controller.name, layout: controller.mapping && layoutOf(controller.mapping),
    stickMode: controller.mode,
  });
  save();
  reset();
}

/** Puts the chosen aircraft on the runway; falls back to the first flyable one. */
function useAircraft(id: string) {
  const spec = [findAircraft(id), ...AIRCRAFT].find((a) => a && isFlyable(a))!;
  sim.add(LOCAL, new SimpleTrainer(spec.flight!.params));
  look = spec.flight!.look;
  renderer?.setAircraft(look);
  reset();
}
function fly(choice: FlightChoice) {
  profile.value.flight = choice;
  save();
  useAircraft(choice.aircraft);
  flying.value = true;
  hasFlown.value = true;
  track({
    type: 'session_start', aircraft: choice.aircraft, mode: choice.mode,
    locale: i18n.realCurrentLang, touch: showTouch.value,
  });
}

function changeLanguage(lang: string | null) {
  profile.value.language = lang;
  setLanguage(lang);
  save();
}
function changeTelemetry(on: boolean) {
  profile.value.telemetry = on;
  setTelemetryEnabled(on);
  save();
}
function changeTouch(mode: TouchMode) {
  profile.value.touch = mode;
  save();
}
function changeTouchStickMode(mode: StickMode) {
  profile.value.touchStickMode = mode;
  save();
}
function changeKeys(keys: KeyBindings) {
  profile.value.keys = keys;
  save();
}
function changeOsd(osd: OsdSettings) {
  profile.value.osd = osd;
  save();
}
function moveOsdItem(orientation: Orientation, item: OsdItem, placement: OsdPlacement) {
  profile.value.osd.layouts[orientation] = { ...profile.value.osd.layouts[orientation], [item]: placement };
  save();
}
function resetOsdLayout(orientation: Orientation) {
  profile.value.osd.layouts[orientation] = {};
  save();
}
function editLayout() {
  settingsOpen.value = false;
  editingLayout.value = true;
}
function finishLayout() {
  editingLayout.value = false;
  settingsOpen.value = true; // back where the player started
}

/** Keys pressed, for menus and shortcuts; flying keys are read by the keyboard source. */
function onKey(code: string) {
  const keys = profile.value.keys;
  if (settingsOpen.value) {
    if (code === 'Escape') settingsOpen.value = false;
    return;
  }
  if (editingLayout.value) {
    if (code === 'Escape') finishLayout();
    if (code === keys.view) view.value = nextView(view.value);
    return;
  }
  if (!flying.value) {
    if (code === 'Escape' && hasFlown.value) flying.value = true;
    return;
  }
  if (code === keys.reset) reset();
  if (code === keys.view) view.value = nextView(view.value);
}

/** Seconds after a crash before the aircraft is put back on the runway. */
const CRASH_RESET = 5;
let crashLeft: number | undefined; // counts down while crashed and not paused

function frame(elapsed: number) {
  // Sources are read even when their controls are unused: the calibration screen shows them.
  const input = inputs.read(Math.min(elapsed, 0.1));
  // aux: undefined first, so aux controls no longer given (controller unplugged) are cleared.
  Object.assign(controls, { aux: undefined }, calibrating.value || !flying.value ? NEUTRAL : input);
  // Paused while a menu covers the screen.
  const running = flying.value && !settingsOpen.value && !editingLayout.value;
  if (running) sim.advance(elapsed, () => controls);
  if (!sim.get(LOCAL).state.crashed) crashLeft = undefined;
  else if (running) {
    crashLeft = (crashLeft ?? CRASH_RESET) - elapsed;
    if (crashLeft <= 0) reset();
  }
  status.resetIn = crashLeft === undefined ? 0 : Math.max(1, Math.ceil(crashLeft));
  const s = sim.get(LOCAL).state;
  status.height = s.position[1];
  status.speed = Math.hypot(...s.velocity);
  status.crashed = s.crashed;
  status.orientation = s.orientation;
  if (elapsed > 0) status.fps = status.fps ? status.fps * 0.95 + 0.05 / elapsed : 1 / elapsed;
  return s;
}

let renderer: Renderer | undefined;
let look: AirplaneLook | undefined; // what the renderer shows, kept across restarts

function startRendering() {
  renderer = startRenderer(canvas.value!, frame, () => view.value, graphicsFailure, () => profile.value.graphics);
  if (look) renderer.setAircraft(look);
}

async function changeGraphics(graphics: GraphicsSettings) {
  const restart = graphics.antialias !== profile.value.graphics.antialias;
  profile.value.graphics = graphics;
  save();
  if (!restart) return;
  renderer?.stop();
  canvasKey.value++;
  await nextTick(); // the new canvas is in the page
  startRendering();
}

// Zooming with a pinch or Ctrl + wheel changes the current view's field-of-view setting.
const zoomHint = ref('');
let zoomRaw: number | undefined; // unrounded value during a gesture, so small steps add up
let hideHint: ReturnType<typeof setTimeout> | undefined;
let zoom: ReturnType<typeof createZoomGestures> | undefined;

function showZoomHint(text: string) {
  zoomHint.value = text;
  clearTimeout(hideHint);
  hideHint = setTimeout(() => { zoomHint.value = ''; }, 1200);
}
function zoomBy(degrees: number) {
  const current = view.value;
  if (current === 'ground') {
    showZoomHint(t.zoomGround); // that view zooms by itself
    return;
  }
  const fov = profile.value.graphics.fov;
  zoomRaw = Math.max(-FOV_RANGE, Math.min(FOV_RANGE, (zoomRaw ?? fov[current]) + degrees));
  fov[current] = Math.round(zoomRaw);
  // The angle itself, not only the change: zooming out always makes it larger.
  const angle = Math.round(renderer?.fieldOfView(current, fov[current]) ?? 0);
  showZoomHint(t.zoomHint(t.views[current], t.graphics.degrees(String(angle)), signedDegrees(fov[current])));
}
function zoomDone() {
  zoomRaw = undefined;
  save();
}

/** Nothing can be drawn: often a stale cached copy that served HTML as shader code. */
function graphicsFailure({ shader, errors, gpu }: ShaderFailure) {
  graphicsFailed.value = true;
  reportError({ level: 'fatal', code: 'shader_compile', message: errors, source: shader, gpu });
}

onMounted(async () => {
  profile.value = await store.load();
  setLanguage(profile.value.language);
  setTelemetryEnabled(profile.value.telemetry);
  // First visit on a computer: show the sticks, labelled with the keys that move them.
  if (!profile.value.updatedAt && onComputer) profile.value.osd.show.sticks = true;
  loaded.value = true;
  zoom = createZoomGestures(() => (flying.value || editingLayout.value) && !settingsOpen.value, zoomBy, zoomDone);
  startRendering();
  useAircraft(profile.value.flight.aircraft); // shown parked behind the start screen
});
onBeforeUnmount(() => {
  renderer?.stop();
  inputs.dispose();
  zoom?.dispose();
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

  <StartMenu v-if="loaded && !flying && !editingLayout" :initial="profile.flight"
    :closable="hasFlown" @fly="fly" @settings="settingsOpen = true" @close="flying = true"
  />

  <section v-if="flying" class="panel">
    <div>
      <button @click="settingsOpen = true">{{ t.settings }}</button>
      <button @click="flying = false">{{ t.changeAircraft }}</button>
      <button @click="reset">{{ t.reset }}<kbd v-if="keyHints">{{ keyLabel(keyHints.reset) }}</kbd></button>
      <ViewButton v-model="view" />
    </div>
  </section>

  <Osd
    v-if="flying || editingLayout" :osd="profile.osd" :editing="editingLayout"
    @move="moveOsdItem" @reset="resetOsdLayout" @done="finishLayout"
  >
    <!-- See the layout over every camera view. -->
    <template #actions><ViewButton v-model="view" /></template>
  </Osd>

  <output v-if="zoomHint" class="zoom-hint">{{ zoomHint }}</output>

  <SettingsScreen
    v-if="settingsOpen" v-model:tab="settingsTab" :profile="profile" :device-id="pad?.id ?? ''" :device-name="padName"
    :show-keyboard="onComputer"
    @close="settingsOpen = false" @language="changeLanguage" @telemetry="changeTelemetry"
    @touch="changeTouch" @calibrate="calibrating = true" @graphics="changeGraphics" @osd="changeOsd" @edit-layout="editLayout"
    @keys="changeKeys" @touch-stick-mode="changeTouchStickMode"
  />

  <aside v-if="suggestCalibration" class="calibrate-prompt" role="alert">
    <span>{{ t.newController(padName) }}</span>
    <button @click="calibrating = true">{{ t.calibrate }}</button>
    <button @click="laterFor.add(pad!.key)">{{ t.later }}</button>
  </aside>

  <ControllerDialog
    v-if="calibrating && pad" :device-id="pad.id" :index="pad.index" :info="pad.info"
    :saved="padConfig"
    @save="saveCalibration" @close="calibrating = false"
  />

  <div v-if="flying && showTouch" class="touch">
    <VirtualStick
      v-bind="sticks.left" :spring-y="touchAxes[0].y !== 'throttle'"
      :label="`${t.controls[touchAxes[0].y]} / ${t.controls[touchAxes[0].x]}`"
      @move="(x, y) => (sticks.left = { x, y })"
    />
    <VirtualStick
      v-bind="sticks.right" :spring-y="touchAxes[1].y !== 'throttle'"
      :label="`${t.controls[touchAxes[1].y]} / ${t.controls[touchAxes[1].x]}`"
      @move="(x, y) => (sticks.right = { x, y })"
    />
  </div>
</template>

<style>
html, body, #app { height: 100%; margin: 0; overflow: hidden; overscroll-behavior: none; }
canvas { width: 100%; height: 100%; display: block; touch-action: none; }
.panel {
  position: fixed; top: max(8px, env(safe-area-inset-top)); left: max(8px, env(safe-area-inset-left));
  max-width: 320px; max-height: 60vh; overflow: auto; padding: 10px; border-radius: 8px;
  background: #000a; color: #fff; font: 13px/1.8 system-ui, sans-serif;
}
.panel button { margin-right: 6px; min-height: 28px; }
.touch {
  position: fixed; bottom: max(12px, env(safe-area-inset-bottom)); left: 16px; right: 16px;
  display: flex; justify-content: space-between; pointer-events: none;
}
.touch > * { pointer-events: auto; }
.calibrate-prompt {
  position: fixed; left: 50%; bottom: max(16px, env(safe-area-inset-bottom)); transform: translateX(-50%);
  z-index: 9; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 12px;
  width: max-content; max-width: calc(100% - 32px); box-sizing: border-box; padding: 10px 14px;
  border-radius: 8px; background: #000d; color: #fff; font: 14px/1.4 system-ui, sans-serif;
}
.calibrate-prompt button { min-height: 32px; padding: 0 14px; }
kbd {
  display: inline-block; min-width: 1.4em; margin-left: 0.5em; padding: 0 0.3em; box-sizing: border-box;
  border: 1px solid currentColor; border-radius: 4px; opacity: 0.7;
  font: 600 0.8em/1.4 system-ui, sans-serif; text-align: center;
}
.zoom-hint {
  position: fixed; left: 50%; top: 22%; transform: translateX(-50%); z-index: 7; pointer-events: none;
  padding: 8px 14px; border-radius: 8px; background: #000a; color: #fff;
  font: 600 15px/1.4 system-ui, sans-serif; font-variant-numeric: tabular-nums;
}
.graphics-error {
  position: fixed; inset: 0; z-index: 100; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 12px; padding: 24px;
  background: #000c; color: #fff; font: 15px/1.5 system-ui, sans-serif; text-align: center;
}
.graphics-error p { max-width: 420px; margin: 0; }
.graphics-error button { min-height: 40px; padding: 0 20px; font-size: 15px; }
</style>
