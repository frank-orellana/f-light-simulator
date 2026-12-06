<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import { describeController, type ControllerInfo } from '@f-light/core/controllerInfo';
import { readControls, readRaw, type Controls } from '@f-light/core/input';
import { controllerKey, layoutOf } from '@f-light/core/telemetry';
import { SimpleTrainer } from '@f-light/core/flightModel';
import { AIRCRAFT, findAircraft, isFlyable } from '@f-light/core/aircraft';
import { Simulation } from '@f-light/core/simulation';
import { defaultProfile, type ControllerProfile, type Profile, type TouchMode } from '@f-light/core/profile';
import { localProfileStore as store } from './platform/localProfileStore';
import { createKeyboard } from './platform/keyboard';
import { prefersTouch } from './platform/device';
import { reportError, setTelemetryEnabled, track } from './platform/telemetry';
import { startRenderer, VIEWS, type Renderer, type ShaderFailure, type View } from './render/scene';
import { i18n, languages, setLanguage, t } from './i18n';
import ControllerDialog from './ui/ControllerDialog.vue';
import { defaultControllerName } from './ui/controllerName';
import FlightStatus from './ui/FlightStatus.vue';
import StartMenu, { type FlightChoice } from './ui/StartMenu.vue';
import { controls, raw, status } from './ui/live';
import VirtualStick from './ui/VirtualStick.vue';

const LOCAL = 'local';
const sim = new Simulation();
sim.add(LOCAL, new SimpleTrainer());

const canvas = ref<HTMLCanvasElement>();
const view = ref<View>('ground');
const profile = ref<Profile>(defaultProfile());
const menuOpen = ref(!prefersTouch());
const deviceId = ref('');
const device = shallowRef<{ index: number; info: ControllerInfo } | null>(null);
const calibrating = ref(false);
const loaded = ref(false);
const flying = ref(false); // false while the start screen is up
const graphicsFailed = ref(false);
// Mode 2 layout: left = throttle/rudder, right = elevator/aileron
const sticks = reactive({ left: { x: 0, y: -1 }, right: { x: 0, y: 0 } });

const mapping = computed(() => profile.value.controllers[deviceId.value]?.mapping);
const deviceName = computed(() => {
  const saved = profile.value.controllers[deviceId.value];
  const d = device.value;
  return saved?.name ?? (d ? defaultControllerName(d.info, d.index, saved?.type) : '');
});
const radioActive = computed(() => !!mapping.value);
const showTouch = computed(() => {
  const mode = profile.value.touch;
  return !radioActive.value && (mode === 'on' || (mode === 'auto' && prefersTouch()));
});

const save = () => void store.save(profile.value);

function reset() {
  sim.get(LOCAL).reset();
  keyboard?.reset();
  sticks.left = { x: 0, y: -1 };
  sticks.right = { x: 0, y: 0 };
}
/** Reload bypassing the cache: Firefox honours the non-standard flag, others ignore it. */
const reloadPage = () => (location as Location & { reload(force?: boolean): void }).reload(true);

const nextView = () => { view.value = VIEWS[(VIEWS.indexOf(view.value) + 1) % VIEWS.length]; };

function saveCalibration(controller: ControllerProfile) {
  profile.value.controllers[deviceId.value] = controller;
  calibrating.value = false;
  track({
    type: 'controller_saved', key: controllerKey(deviceId.value), controllerType: controller.type,
    name: controller.name, layout: controller.mapping && layoutOf(controller.mapping),
  });
  save();
  reset();
}

/** Puts the chosen aircraft on the runway; falls back to the first flyable one. */
function useAircraft(id: string) {
  const spec = [findAircraft(id), ...AIRCRAFT].find((a) => a && isFlyable(a))!;
  sim.add(LOCAL, new SimpleTrainer(spec.flight!.params));
  renderer?.setAircraft(spec.flight!.look);
  reset();
}
function fly(choice: FlightChoice) {
  profile.value.flight = choice;
  save();
  useAircraft(choice.aircraft);
  flying.value = true;
  track({
    type: 'session_start', aircraft: choice.aircraft, mode: choice.mode,
    locale: i18n.realCurrentLang, touch: showTouch.value,
  });
}

function changeLanguage(e: Event) {
  profile.value.language = (e.target as HTMLSelectElement).value || null;
  setLanguage(profile.value.language);
  save();
}
function changeTelemetry(e: Event) {
  profile.value.telemetry = (e.target as HTMLInputElement).checked;
  setTelemetryEnabled(profile.value.telemetry);
  save();
}
function changeTouch(e: Event) {
  profile.value.touch = (e.target as HTMLSelectElement).value as TouchMode;
  save();
}

let keyboard: ReturnType<typeof createKeyboard> | undefined;

function readInput(dt: number): Controls {
  const pad = Array.from(navigator.getGamepads?.() ?? []).find((p) => p !== null);
  if ((pad?.id ?? '') !== deviceId.value) {
    deviceId.value = pad?.id ?? '';
    device.value = pad ? {
      index: pad.index,
      info: describeController({
        id: pad.id, index: pad.index, mapping: pad.mapping, axes: pad.axes.length, buttons: pad.buttons.length,
      }),
    } : null;
    calibrating.value = false;
    if (pad && device.value) {
      const { info } = device.value;
      track({
        type: 'controller_seen', key: controllerKey(pad.id), id: pad.id,
        vendorId: info.vendorId, productId: info.productId, detectedType: info.type,
        relay: info.relay?.firmware,
      });
    }
  }
  raw.value = pad ? readRaw(pad) : [];
  const keys = keyboard!.read(dt);

  if (calibrating.value || !flying.value) return { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  if (mapping.value) return readControls(raw.value, mapping.value);
  if (showTouch.value) {
    const { left, right } = sticks;
    return { yaw: left.x, throttle: (left.y + 1) / 2, roll: right.x, pitch: 0 - right.y };
  }
  return keys;
}

function frame(elapsed: number) {
  Object.assign(controls, readInput(Math.min(elapsed, 0.1)));
  sim.advance(elapsed, () => controls);
  const s = sim.get(LOCAL).state;
  status.height = s.position[1];
  status.speed = Math.hypot(...s.velocity);
  status.crashed = s.crashed;
  return s;
}

let renderer: Renderer | undefined;

/** Nothing can be drawn: often a stale cached copy that served HTML as shader code. */
function graphicsFailure({ shader, errors, gpu }: ShaderFailure) {
  graphicsFailed.value = true;
  reportError({ level: 'fatal', code: 'shader_compile', message: errors, source: shader, gpu });
}

onMounted(async () => {
  profile.value = await store.load();
  setLanguage(profile.value.language);
  setTelemetryEnabled(profile.value.telemetry);
  loaded.value = true;
  keyboard = createKeyboard((code) => {
    if (code === 'KeyR') reset();
    if (code === 'KeyV') nextView();
  });
  renderer = startRenderer(canvas.value!, frame, () => view.value, graphicsFailure);
  useAircraft(profile.value.flight.aircraft); // shown parked behind the start screen
});
onBeforeUnmount(() => {
  renderer?.stop();
  keyboard?.dispose();
});
</script>

<template>
  <canvas ref="canvas" />

  <div v-if="graphicsFailed" class="graphics-error" role="alert">
    <p>{{ t.graphicsError }}</p>
    <button @click="reloadPage">{{ t.reload }}</button>
  </div>

  <StartMenu v-if="loaded && !flying" :initial="profile.flight" @fly="fly" />

  <section v-if="flying" class="panel">
    <div>
      <button @click="menuOpen = !menuOpen">{{ t.menu }}</button>
      <button @click="flying = false">{{ t.changeAircraft }}</button>
      <button @click="reset">{{ t.reset }}</button>
      <button @click="nextView">{{ t.view }}: {{ t.views[view] }}</button>
    </div>
    <FlightStatus />

    <template v-if="menuOpen">
      <strong>{{ t.title }}</strong>
      <div v-if="deviceId">{{ deviceName }}<div class="device-id">{{ deviceId }}</div></div>
      <div v-else>{{ t.noController }}</div>
      <div v-if="!showTouch && !radioActive">{{ t.keyboardHelp }}</div>
      <label>{{ t.language }}
        <select :value="profile.language ?? ''" @change="changeLanguage">
          <option value="">{{ t.auto }}</option>
          <option v-for="(name, code) in languages" :key="code" :value="code">{{ name }}</option>
        </select>
      </label>
      <label>{{ t.touchControls }}
        <select :value="profile.touch" @change="changeTouch">
          <option value="auto">{{ t.auto }}</option>
          <option value="on">{{ t.on }}</option>
          <option value="off">{{ t.off }}</option>
        </select>
      </label>
      <button :disabled="!deviceId" @click="calibrating = true">{{ t.controllerConfig }}</button>
      <label class="check">
        <input type="checkbox" :checked="profile.telemetry" @change="changeTelemetry">
        {{ t.shareUsage }}
      </label>
      <div class="note">{{ t.shareUsageNote }}</div>
    </template>
  </section>

  <ControllerDialog
    v-if="calibrating && device" :device-id="deviceId" :index="device.index" :info="device.info"
    :saved="profile.controllers[deviceId]"
    @save="saveCalibration" @close="calibrating = false"
  />

  <div v-if="flying && showTouch" class="touch">
    <VirtualStick
      v-bind="sticks.left" :spring-y="false" :label="`${t.controls.throttle} / ${t.controls.yaw}`"
      @move="(x, y) => (sticks.left = { x, y })"
    />
    <VirtualStick
      v-bind="sticks.right" spring-y :label="`${t.controls.pitch} / ${t.controls.roll}`"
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
.panel label { display: block; }
.panel button { margin-right: 6px; min-height: 28px; }
.crash { color: #ff8080; font-weight: bold; }
.device-id { color: #aab; font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
.panel label.check { margin-top: 6px; }
.note { color: #aab; font-size: 11px; line-height: 1.4; }
.touch {
  position: fixed; bottom: max(12px, env(safe-area-inset-bottom)); left: 16px; right: 16px;
  display: flex; justify-content: space-between; pointer-events: none;
}
.touch > * { pointer-events: auto; }
.graphics-error {
  position: fixed; inset: 0; z-index: 100; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 12px; padding: 24px;
  background: #000c; color: #fff; font: 15px/1.5 system-ui, sans-serif; text-align: center;
}
.graphics-error p { max-width: 420px; margin: 0; }
.graphics-error button { min-height: 40px; padding: 0 20px; font-size: 15px; }
</style>
