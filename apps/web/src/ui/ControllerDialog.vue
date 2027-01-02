<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AircraftCategory } from '@f-light/core/aircraft';
import type { ControllerInfo } from '@f-light/core/controllerInfo';
import {
  AUX_NAMES, auxOf, centredHere, CONTROL_NAMES, copyMapping, DEFAULT_STICK_MODE, invertBinding, isCentred, readControls, remapMode, STICK_MODES,
  type AuxName, type Binding, type ControlName, type Mapping, type StickMode, type SwitchSteps,
} from '@f-light/core/input';
import { asFlown, CONTROLLER_TYPES, powerSpringsBack, readControllerFile, usesStickMode, withDeadZones, type ControllerProfile, type ControllerType } from '@f-light/core/profile';
import { downloadController, madeOnHere } from './controllerFile';
import { t } from '../i18n';
import { raw } from './live';
import { defaultControllerName, knownModelName } from './controllerName';
import AuxDemo from './AuxDemo.vue';
import Dropdown from './Dropdown.vue';
import Live from './Live.vue';
import { auxValue } from './auxValue';
import LiveControls from './LiveControls.vue';
import RawChannels from './RawChannels.vue';
import AuxControls from './AuxControls.vue';
import GuidedCalibration from './GuidedCalibration.vue';
import PadDrawing from './PadDrawing.vue';
import HotasDrawing from './HotasDrawing.vue';
import JoyConDrawing from './JoyConDrawing.vue';
import SwitchProDrawing from './SwitchProDrawing.vue';
import PocketDrawing from './PocketDrawing.vue';
import EmaxE8Drawing from './EmaxE8Drawing.vue';
import { emaxE8PartsOf, hotasPartsOf, joyconPartsOf, pocketPartsOf, switchProPartsOf, xboxPartsOf } from './xboxParts';
import SetupSticks from './SetupSticks.vue';
import { doesWhatTheDefaultDoes, openIssues } from '@f-light/core/controllers/defaults';
import { knownDb, selectedKnown, system } from '../input/knownControllers';
import { browserAdvice } from './browserAdvice';
import { vWindow } from './windows';

const props = defineProps<{
  deviceId: string; index: number;
  deviceKey: string; // the controller model, saved with an exported file
  info: ControllerInfo; saved?: ControllerProfile;
  axes: number; // the controller's axis count: raw channels after these are buttons
  /** The player's other calibrated controllers, by name: a setup to start from. */
  others: { key: string; label: string; profile: ControllerProfile }[];
  stickMode: StickMode; // the pilot's mode, shared with Settings > Controls; changed on Save
  /** The flown aircraft's kind: the guided calibration asks for what it uses. */
  category: AircraftCategory;
  /** Every connected controller (by Gamepad.index): with more than one, another can be picked. */
  devices: { index: number; name: string; ready: boolean }[];
  /** The setup came from the controller database, not saved yet: Save keeps it as it is. */
  fromDatabase?: boolean;
}>();
/** pick: set up that connected controller instead (unsaved changes here are dropped). */
const emit = defineEmits<{
  /** stay: the setup stays open. */
  save: [profile: ControllerProfile, stay: boolean]; close: []; stickMode: [mode: StickMode]; pick: [index: number];
}>();

// Edits go to a draft; nothing is stored until Save.
const type = ref<ControllerType>(props.saved?.type ?? props.info.type ?? 'radio');
const name = ref(props.saved?.name ?? '');
// The pilot's mode is a draft here too, applied on Save. The draft mapping is edited as
// flown, in that mode; it is saved in the mode the controller was calibrated in.
const mode = ref<StickMode>(props.stickMode);
const calibratedMode = ref<StickMode>(props.saved?.mode ?? DEFAULT_STICK_MODE);
const saved = props.saved?.mapping;
/** A mapping between modes for this kind of controller: only two sticks follow the mode
 *  (usesStickMode); a flight stick, yoke or wheel keeps its axes. */
const inMode = (m: Mapping, from: StickMode, to: StickMode, kind: ControllerType = type.value) =>
  usesStickMode(kind) ? remapMode(m, from, to) : m;
/** Every control is optional: an empty mapping is a controller with no setup yet. */
const mapping = ref<Mapping>(saved ? inMode(copyMapping(saved), calibratedMode.value, mode.value) : {});
const dirty = ref(false);
/** Stick controls this controller does not have: not counted as not set. */
const none = ref<ControlName[]>([...(props.saved?.none ?? [])]);
function setNone(name: ControlName, has: boolean) {
  none.value = has ? none.value.filter((n) => n !== name) : [...none.value, name];
  dirty.value = true;
}
/** A controller with no setup yet starts in the guided calibration; Exit leads to the setup. */
const guided = ref(!saved);
/** Opened from here: it comes back here, saved or not. */
const fromSetup = ref(false);
function openGuided() { fromSetup.value = guided.value = true; }
const tab = ref<'controls' | 'setup' | 'raw'>('controls');
const TABS = ['controls', 'setup', 'raw'] as const;
watch([type, name], () => { dirty.value = true; });
// Another mode: the controls swap between the physical sticks (see remapMode). Not after a
// guided calibration, whose mapping is already in the mode it was made in.
let keepMapping = false;
watch(mode, (now, was) => {
  if (!keepMapping) mapping.value = inMode(mapping.value, was, now);
  keepMapping = false;
  dirty.value = true;
});
/** A radio flown in another mode than it was calibrated in: worth a reminder (see the note). */
const modeMismatch = computed(() => type.value === 'radio' && !!saved && calibratedMode.value !== mode.value);

const placeholder = computed(() => defaultControllerName(props.info, props.deviceKey, props.index, type.value));
const usbIds = computed(() => {
  const { vendor, vendorId, productId, relay } = props.info;
  const maker = relay ? t.relayedBy(relay.firmware, relay.board) : vendor;
  return [maker, vendorId && productId && `${vendorId}:${productId}`].filter(Boolean).join(' · ');
});

/** Its name and how the browser calls it, said once when they are the same. */
const idLine = computed(() => {
  const shown = name.value.trim() || placeholder.value;
  return [props.deviceId.startsWith(shown) ? '' : shown, props.deviceId, usbIds.value].filter(Boolean).join(' · ');
});

/** A guided calibration's result, which started from this setup: saved at once. A dead zone set by hand stays. */
async function guidedDone(m: Mapping, newType: ControllerType, newMode: StickMode) {
  const was = mapping.value;
  const sticks = Object.fromEntries(CONTROL_NAMES.flatMap((n) => {
    const b = m[n], dead = was[n]?.dead;
    return b ? [[n, dead === undefined || b.hat || b.opposite || newType !== type.value ? b : { ...b, dead }]] : [];
  }));
  mapping.value = withDeadZones({ ...auxOf(m), ...sticks }, newType);
  none.value = CONTROL_NAMES.filter((n) => !m[n]); // skipped: keys or touch cover them
  type.value = newType;
  if (newMode !== mode.value) { keepMapping = true; mode.value = newMode; }
  calibratedMode.value = newMode; // calibrated as the pilot flies now
  guided.value = false;
  save(fromSetup.value);
  await nextTick(); // after the watches on what was just set
  dirty.value = false;
}

// The live view: what the aircraft receives from this controller's draft mapping. Its own
// stepping state, so a button that steps a switch shows it stepping here too. live and chips
// change every frame: only the <Live> part of the template reads them.
const steps: SwitchSteps = {};
const live = computed(() => readControls(raw.value, asFlown(mapping.value, type.value), steps));
/** Bound stick controls: the others show greyed, "not set". */
const bound = computed(() => Object.fromEntries(CONTROL_NAMES.map((n) => [n, !!mapping.value[n]])));
const chips = computed(() => AUX_NAMES.filter((n) => mapping.value[n])
  .map((n) => ({ name: n, label: t.auxControls[n], now: live.value.aux?.[n], value: auxValue(n, live.value.aux?.[n]) })));
/** The controller database's model for this controller, and its open known issues here. */
const knownModel = computed(() => selectedKnown.value?.match.model ?? null);
const issues = computed(() => openIssues(knownDb.value, knownModel.value?.id ?? null, system, props.deviceKey));
/** Another browser or the app avoids some of them: say where. */
const advice = computed(() => browserAdvice(knownModel.value?.id ?? null, props.deviceKey));
/** An Xbox-style controller's parts by raw channel, to draw it; null for any other. */
const xboxParts = computed(() => xboxPartsOf({ id: props.deviceId, index: props.index, axes: props.axes, info: props.info }, type.value));
const hotasParts = computed(hotasPartsOf);
const joyconParts = computed(() => joyconPartsOf({ id: props.deviceId, index: props.index, axes: props.axes, info: props.info }, type.value));
const switchProParts = computed(() => switchProPartsOf({ id: props.deviceId, index: props.index, axes: props.axes, info: props.info }, type.value));
const pocketParts = computed(() => pocketPartsOf(type.value));
const emaxE8Parts = computed(() => emaxE8PartsOf(type.value));
/** Nothing bound: a banner offers the guided calibration. */
const empty = computed(() => !CONTROL_NAMES.some((n) => mapping.value[n]) && !AUX_NAMES.some((n) => mapping.value[n]));
const unset = computed(() => CONTROL_NAMES.filter((n) => !mapping.value[n] && !none.value.includes(n)).length);
const status = computed(() => {
  if (!empty.value && unset.value) return t.setupScreen.unset(unset.value);
  return dirty.value ? t.setupScreen.unsaved : '';
});

// Another controller's setup as a starting point: its calibration, switches and type.
const copyKey = ref('');
function copyFrom() {
  const other = props.others.find((o) => o.key === copyKey.value)?.profile;
  if (!other?.mapping) return;
  mapping.value = inMode(copyMapping(other.mapping), other.mode ?? DEFAULT_STICK_MODE, mode.value, other.type);
  none.value = [...(other.none ?? [])];
  calibratedMode.value = mode.value;
  type.value = other.type;
  copyKey.value = '';
  dirty.value = true;
  tab.value = 'controls';
}
/** The controller database's usual controls for this controller, to start again from them:
 *  always shown for a known controller, saying so when the draft is already the same. */
const usual = computed(() => {
  const k = selectedKnown.value;
  if (!k?.profile.mapping) return null;
  // A radio or gamepad follows the pilot's mode; a flight stick keeps its axes (knownSetup).
  const m = inMode(copyMapping(k.profile.mapping), k.profile.mode ?? DEFAULT_STICK_MODE, mode.value, k.profile.type);
  return { name: k.template ? t.controllerKinds.gamepad : knownModelName(k.match), type: k.profile.type, mapping: m };
});
/** Whether the draft still does what the usual controls do. Calibration does not count (the sticks'
 *  centre, range and dead zone are this unit's own), nor a stick mode the usual is put in
 *  (the same mapping in this mode); a control added, removed or moved does, and so does another type. */
const usualDiffers = computed(() => !!usual.value && (usual.value.type !== type.value
  || !doesWhatTheDefaultDoes(mapping.value, usual.value.mapping)));
/** The header: the usual controls are known, or the draft is them: the default settings. */
const usualTitle = computed(() => (usual.value
  ? (usualDiffers.value ? t.knownController.usual(usual.value.name) : t.knownController.isDefault(usual.value.name)) : ''));
const usualText = computed(() => {
  const k = t.knownController;
  if (usualDiffers.value) return k.usualText;
  if (!props.fromDatabase) return k.usualSame;
  return selectedKnown.value?.flies ? k.checkText : k.guessText;
});
function loadUsual() {
  const u = usual.value;
  if (!u) return;
  mapping.value = copyMapping(u.mapping);
  none.value = [];
  calibratedMode.value = mode.value;
  type.value = u.type;
  dirty.value = true;
  tab.value = 'controls';
}
/** Clears every control, to assign them again one by one or by the guided calibration. */
function startAgain() {
  mapping.value = {};
  none.value = [];
  dirty.value = true;
  tab.value = 'controls';
}

function invert(name: ControlName) {
  const b = mapping.value[name];
  if (!b) return;
  mapping.value[name] = invertBinding(b);
  dirty.value = true;
}
/** The sticks let go: where they rest now is their centre. */
function centreHere() {
  mapping.value = centredHere(raw.value, mapping.value, powerSpringsBack(mapping.value.throttle, type.value));
  dirty.value = true;
}
/** A stick that springs back rests well off its centre: "Centre the sticks" is then pointed out. Told once
 *  every stick has been still a moment, so not while it is moved; at an end it is being held. */
const offCentre = ref(false);
const STILL_MS = 1500;
let stillAt: number[] = [], stillSince = 0;
watch(raw, (now) => {
  const sticks = (['roll', 'pitch', 'yaw', ...(powerSpringsBack(mapping.value.throttle, type.value) ? ['throttle'] as const : [])] as const)
    .flatMap((n) => { const b = mapping.value[n]; return b && !b.hat && !b.opposite && isCentred(b) ? [b] : []; });
  const at = sticks.map((b) => now[b.channel] ?? 0), t0 = performance.now();
  if (at.length !== stillAt.length || at.some((v, i) => Math.abs(v - stillAt[i]) > 0.03)) { stillAt = at; stillSince = t0; }
  if (t0 - stillSince < STILL_MS) return;
  offCentre.value = sticks.some((b, i) => Math.abs(at[i] - b.rest) > 0.12 && isCentred({ ...b, rest: at[i] }));
});
function setDead(name: ControlName, dead: number) {
  const b = mapping.value[name];
  if (!b) return;
  const { dead: _, ...rest } = b;
  mapping.value[name] = dead > 0 ? { ...rest, dead } : rest;
  dirty.value = true;
}
function bindStick(name: ControlName, b: Binding | undefined) {
  if (b) {
    mapping.value[name] = withDeadZones({ [name]: b }, type.value)[name];
    none.value = none.value.filter((n) => n !== name);
  } else delete mapping.value[name];
  dirty.value = true;
}
function bindAux(name: AuxName, b: Binding | undefined) {
  if (b) mapping.value[name] = b;
  else delete mapping.value[name];
  dirty.value = true;
}
/** The draft as it is saved: the mapping in the mode the controller was calibrated in. */
function draft(): ControllerProfile {
  const m = inMode(mapping.value, mode.value, calibratedMode.value);
  return {
    type: type.value,
    name: name.value.trim() || undefined,
    mapping: Object.keys(m).length ? copyMapping(m) : undefined,
    mode: calibratedMode.value,
    none: none.value.length ? [...none.value] : undefined,
    madeOn: madeOnHere(props.index),
  };
}
function save(stay = false) {
  emit('save', draft(), stay);
  if (mode.value !== props.stickMode) emit('stickMode', mode.value);
}

// Export the draft to a file; import one as a starting point, as Copy does.
const fileInput = ref<HTMLInputElement>();
const fileError = ref('');
function exportFile() {
  downloadController(props.deviceKey, draft(), name.value.trim() || placeholder.value);
}
async function importFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // the same file can be picked again
  if (!file) return;
  const imported = readControllerFile(await file.text().catch(() => ''), file.name)?.controller;
  fileError.value = imported?.mapping ? '' : t.importInvalid;
  if (!imported?.mapping) return;
  mapping.value = inMode(copyMapping(imported.mapping), imported.mode ?? DEFAULT_STICK_MODE, mode.value, imported.type);
  none.value = [...(imported.none ?? [])];
  calibratedMode.value = mode.value;
  type.value = imported.type;
  dirty.value = true;
  tab.value = 'controls';
}
/** Leaving with unsaved changes asks first, as the guided calibration does: save and leave,
 *  leave without saving, or keep going. then: where the player was going. */
const leaving = ref<(() => void) | null>(null);
function leave(then: () => void) {
  if (dirty.value) leaving.value = then;
  else then();
}
function saveAndLeave() {
  const then = leaving.value;
  leaving.value = null;
  save(); // closes the setup
  if (then && then !== closeNow) then(); // another controller: its setup opens next
}
function discardAndLeave() {
  const then = leaving.value;
  leaving.value = null;
  then?.();
}
const deviceOptions = computed(() => props.devices.map((d) => ({ value: d.index, text: d.ready ? d.name : t.controllerNotSetUp(d.name) })));
const typeOptions = computed(() => CONTROLLER_TYPES.map((k) => ({
  value: k, text: k === props.info.type ? t.detectedType(t.controllerTypes[k]) : t.controllerTypes[k],
})));
const modeOptions = computed(() => STICK_MODES.map((m) => ({ value: m, text: t.stickModeName(m) })));
const copyOptions = computed(() => [
  { value: '', text: t.chooseController, disabled: true }, ...props.others.map((o) => ({ value: o.key, text: o.label })),
]);
const closeNow = () => emit('close');
function close() {
  leave(closeNow);
}
/** Another connected controller, picked here or in the guided calibration. */
function pick(index: number) {
  if (index !== props.index) leave(() => emit('pick', index));
}
const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || guided.value) return;
  if (leaving.value) leaving.value = null;
  else close();
};
onMounted(() => addEventListener('keydown', onKey));
onBeforeUnmount(() => removeEventListener('keydown', onKey));
</script>

<template>
  <div class="cs" role="dialog" v-window="{ checks: true }" :aria-label="t.setupScreen.title">
    <div class="app own">
      <header class="hd">
        <button class="back" :aria-label="t.back" @click="close">‹</button>
        <div class="title">
          <h1>{{ t.setupScreen.title }}</h1>
          <Dropdown v-if="devices.length > 1" class="pick" :value="index" :options="deviceOptions" :aria-label="t.controllerPick" @change="pick" />
          <div class="muted sub">{{ idLine }}</div>
        </div>
        <button class="accent" :title="t.setupScreen.tips.guided" @click="openGuided">
          <span class="wide">{{ t.guidedCalibration }}</span><span class="narrow">{{ t.setupScreen.calibrate }}</span>
        </button>
      </header>

      <div class="body">
        <section class="left" :aria-label="t.setupScreen.live"><Live v-if="!guided">
          <div class="sticks"><SetupSticks :mode="mode" :controls="live" :set="bound" /></div>
          <PadDrawing v-if="xboxParts" class="drawn" :parts="xboxParts" :mapping="mapping" />
          <HotasDrawing v-else-if="hotasParts" class="drawn" :parts="hotasParts" :mapping="mapping" />
          <JoyConDrawing v-else-if="joyconParts" class="drawn" :kind="joyconParts.kind" :parts="joyconParts.parts" :mapping="mapping" />
          <SwitchProDrawing v-else-if="switchProParts" class="drawn" :parts="switchProParts" :mapping="mapping" />
          <PocketDrawing v-else-if="pocketParts" class="drawn" :parts="pocketParts" :mapping="mapping" />
          <EmaxE8Drawing v-else-if="emaxE8Parts" class="drawn" :parts="emaxE8Parts" :mapping="mapping" />
          <div v-if="chips.length" class="aux" :class="{ 'if-small': xboxParts || hotasParts || joyconParts || switchProParts || pocketParts || emaxE8Parts }">
            <div v-for="c in chips" :key="c.name"><AuxDemo class="chip-demo" :name="c.name" :value="c.now" /><span><span class="muted">{{ c.label }}</span><br><b>{{ c.value }}</b></span></div>
          </div>
        </Live>
          <div v-if="!guided && usesStickMode(type) && (bound.roll || bound.pitch || bound.yaw || bound.throttle)" class="centre">
            <button :title="t.setupScreen.centreNote" :class="{ accent: offCentre }" @click="centreHere">{{ t.setupScreen.centre }}</button>
            <span :class="offCentre ? 'warn' : 'muted'" role="status">{{ offCentre ? t.setupScreen.centreOff : t.setupScreen.centreNote }}</span>
          </div>
        </section>

        <section class="right">
          <div class="tabs" role="tablist">
            <button
              v-for="k in TABS" :key="k" role="tab" :aria-selected="tab === k" :class="{ on: tab === k }"
              @click="tab = k"
            >{{ t.setupScreen.tabs[k] }}</button>
          </div>
          <div class="scroll" role="tabpanel">
            <template v-if="tab === 'controls'">
              <!-- One note in every browser: only its second line says how this setup compares. -->
              <div v-if="usual && !empty" class="note" role="note">
                <span><b>{{ usualTitle }}</b>{{ ' ' }}
                  <span class="muted">{{ usualText }}</span></span>
                <button v-if="usualDiffers" @click="loadUsual">{{ t.knownController.load }}</button>
              </div>
              <div v-if="issues.length" class="note warn-note" role="note">
                <span><b>{{ t.knownController.issues }}</b>
                  <span v-for="i in issues" :key="i.id" class="muted issue">{{ i.title }}</span>
                  <span v-if="advice" class="issue">{{ advice.text }}</span></span>
              </div>
              <div v-if="empty" class="note" role="status">
                <span><b>{{ t.setupScreen.noSetup }}</b><br><span class="muted">{{ t.setupScreen.noSetupText }}</span></span>
                <button v-if="usual" @click="loadUsual">{{ t.knownController.load }}</button>
                <button class="accent" @click="openGuided">{{ t.setupScreen.startGuided }}</button>
              </div>
              <div class="list">
                <LiveControls
                  :mapping="mapping" :axes="axes" :type="type" :none="none"
                  @invert="invert" @dead="setDead" @bind="bindStick" @none="setNone"
                />
                <AuxControls :mapping="mapping" :axes="axes" :type="type" @bind="bindAux" />
              </div>
            </template>

            <template v-else-if="tab === 'setup'">
              <label class="field">{{ t.controllerName }}
                <input v-model="name" type="text" :placeholder="placeholder" maxlength="40">
              </label>
              <label class="field">{{ t.controllerType }}
                <Dropdown :value="type" :options="typeOptions" @change="type = $event" />
              </label>
              <label class="field">{{ t.stickMode }}
                <Dropdown :value="mode" :options="modeOptions" @change="mode = $event" />
              </label>
              <p class="muted">{{ t.stickModes[mode] }}</p>
              <p class="muted">{{ modeMismatch ? t.radioModeMismatch(calibratedMode) : t.stickModeShared }}</p>
              <p v-if="!usesStickMode(type)" class="muted">{{ t.stickModeTwoSticksOnly }}</p>
              <template v-if="others.length">
                <label class="field">{{ t.copySetupFrom }}
                  <Dropdown :value="copyKey" :options="copyOptions" @change="copyKey = $event" />
                </label>
                <p class="muted">{{ t.copySetupNote }}</p>
              </template>
              <p v-if="fileError" class="warn">{{ fileError }}</p>
              <div class="row-buttons">
                <button v-if="others.length" :disabled="!copyKey" @click="copyFrom">{{ t.copySetup }}</button>
                <button :title="t.setupScreen.tips.export" @click="exportFile">{{ t.exportController }}</button>
                <button :title="t.setupScreen.tips.import" @click="fileInput?.click()">{{ t.setupScreen.import }}</button>
                <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="importFile">
                <button v-if="usualDiffers" :title="t.setupScreen.tips.usual" @click="loadUsual">{{ t.knownController.load }}</button>
                <button :title="t.setupScreen.tips.startAgain" @click="startAgain">{{ t.setupScreen.startAgain }}</button>
              </div>
            </template>

            <RawChannels v-else :axes="axes" :mapping="mapping" />
          </div>
        </section>
      </div>

      <footer class="ft">
        <span class="muted status" role="status">{{ status }}</span>
        <button @click="close">{{ t.cancel }}</button>
        <button class="primary" :disabled="!dirty && !fromDatabase" @click="save()">{{ t.save }}</button>
      </footer>
    </div>
    <GuidedCalibration
      v-if="guided" :type="type" :mode="mode" :name="name.trim() || placeholder" :axes="axes" :mapping="mapping" :from-setup="fromSetup"
      :category="category" :others="others" :devices="devices" :device-index="index" :xbox-parts="xboxParts" :hotas-parts="hotasParts" :joycon-parts="joyconParts" :switch-pro-parts="switchProParts" :pocket-parts="pocketParts" :emax-e8-parts="emaxE8Parts"
      @done="guidedDone" @exit="guided = false" @pick="pick"
    />
    <div v-if="leaving" class="veil">
      <div class="dlg own" role="dialog" v-window aria-labelledby="setup-leave">
        <h2 id="setup-leave">{{ t.guided.leaving.title }}</h2>
        <button class="primary" @click="saveAndLeave">{{ t.guided.leaving.save }}</button>
        <button @click="discardAndLeave">{{ t.guided.leaving.discard }}</button>
        <button @click="leaving = null">{{ t.guided.leaving.stay }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Full screen, as docs/design/source/Controller.dc.html: live view left (above on portrait),
   Controls, Setup and Raw tabs right, Save and Cancel always visible. */
.cs {
  position: fixed; inset: 0; z-index: 10; container: setup / size; overflow: hidden;
  background: #0d141c; color: #eef3f7; font: 14px/1.4 system-ui, sans-serif;
}
.app {
  height: 100%; display: flex; flex-direction: column; max-width: 1800px; margin: 0 auto;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  box-sizing: border-box;
}
.own :deep(button), .own :deep(select), .own :deep(input[type=text]) {
  font: inherit; color: #eef3f7; background: #17222e; border: 1px solid #2c3d4e; border-radius: 8px;
  min-height: 32px; padding: 0 10px; box-sizing: border-box; min-width: 0; cursor: pointer;
}
/* A finger's 44 px round each, as in fingers.css: these are its parts' buttons too. */
.own :deep(button) { position: relative; }
.own :deep(button)::after {
  content: ''; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: max(100%, 44px); height: max(100%, 44px);
}
.own :deep(input[type=text]) { cursor: text; }
.own :deep(button:disabled) { opacity: .4; cursor: default; }
.own :deep(button:focus-visible), .own :deep(select:focus-visible), .own :deep(input:focus-visible) { outline: 3px solid #ff8a3d; outline-offset: 2px; }
h1 { margin: 0; font-size: 18px; line-height: 1.1; }
.muted { color: #a9bac9; font-size: 12px; }
.hd, .ft { display: flex; align-items: center; gap: 10px; padding: 5px 12px; }
.hd { border-bottom: 1px solid #223140; }
.ft { border-top: 1px solid #223140; }
.back { font-size: 20px; }
.title { flex: 1; min-width: 0; }
.sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pick { margin: 4px 0 2px; max-width: 100%; }
/* Save before leaving? Over the whole setup, as in the guided calibration. */
.veil { position: fixed; inset: 0; z-index: 30; background: #05090db3; display: flex; padding: 10px; box-sizing: border-box; overflow: auto; }
.dlg {
  margin: auto; width: 100%; max-width: 360px; box-sizing: border-box; display: grid; gap: 10px; padding: 16px;
  background: #111b25; border: 1px solid #2c3d4e; border-radius: 14px;
}
.dlg h2 { margin: 0 0 4px; font-size: 18px; }
.accent { border-color: #6fd0ff !important; font-weight: 600; }
.primary { background: #ff8a3d !important; border-color: #ff8a3d !important; color: #1a0d02 !important; font-weight: 600; padding: 0 24px !important; }
.status { flex: 1; }
.narrow { display: none; }
.body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, .75fr) minmax(0, 1.25fr); }
.left { container-type: size; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 12px; }
.sticks { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; --pad: min(40cqw, 52cqh, 240px); }
.centre { display: flex; align-items: center; justify-content: center; gap: 10px; }
.centre .warn { font-size: 12px; }
.aux { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; max-height: 30cqh; overflow: auto; }
/* The Xbox or HOTAS drawing where there is room to read it, instead of the list of switches. */
.drawn { display: none; flex: 0 1 auto; min-height: 0; }
@container (min-width: 420px) and (min-height: 500px) {
  .drawn { display: block; }
  .sticks:has(+ .drawn) { flex-shrink: 0; flex-basis: auto; } /* in a low window the drawing is smaller, not the sticks over the header */
  /* SetupSticks' root is a .sticks too, and takes its own size from the rule above. */
  .sticks:has(+ .drawn) .sticks { --pad: min(30cqw, 17cqh); }
  .aux.if-small { display: none; }
}
.aux div { display: flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 8px; background: #17222e; border: 1px solid #2c3d4e; font-size: 12px; text-align: center; line-height: 1.25; }
.right { min-height: 0; display: flex; flex-direction: column; background: #111b25; }
.tabs { display: flex; gap: 6px; padding: 6px 12px; }
.tabs button { flex: 1; font-weight: 600; }
.tabs .on { background: #eef3f7; color: #0d141c; }
.scroll { flex: 1; min-height: 0; overflow: auto; padding: 0 12px 12px; }
/* The controls list: in columns where there is width, to see most of it at once. */
.list { display: grid; grid-template-columns: minmax(0, 1fr); column-gap: 20px; align-content: start; align-items: start; }
@container (min-width: 800px) { .list { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (min-width: 1500px) { .list { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.note { margin: 0 0 4px; padding: 6px 10px; border-radius: 10px; border: 1px solid #2c3d4e; background: #17222e; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.note > span { flex: 1 1 200px; }
.field { display: grid; gap: 4px; margin-top: 10px; }
.scroll p { margin: 4px 0 0; }
.warn { color: #ff8a3d; }
.warn-note .issue { display: block; margin-top: 2px; }
.row-buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
/* setup: this whole screen, for what is inside .left too, which is a container itself. */
@container setup (orientation: portrait) {
  .body { display: flex; flex-direction: column; }
  /* The sticks alone, with their button beside them: the list below says what the rest reads. */
  .left { flex: none; height: clamp(120px, 20%, 260px); padding: 4px 8px; flex-direction: row; align-items: center; }
  .left .sticks { --pad: min(26cqw, 100cqh - 46px, 200px); }
  .left .aux, .left .centre span { display: none; }
  .left .centre { flex: 0 1 120px; }
  .right { flex: 1; }
}
@container (max-width: 500px) or ((orientation: landscape) and (max-height: 500px)) {
  .cs { font-size: 13px; }
  .hd, .ft { padding: 3px 8px; gap: 6px; }
  h1 { font-size: 18px; }
  .own :deep(button), .own :deep(select), .own :deep(input[type=text]) { min-height: 32px; padding: 0 8px; }
  .left { padding: 6px; gap: 4px; }
  .tabs { padding: 5px 8px; gap: 4px; }
  .scroll { padding: 0 8px 8px 12px; } /* beside the bug report's tab */
  .sub { display: none; }
}
@container setup (max-height: 420px) { .left .centre span { display: none; } }
@container (max-width: 420px) or (max-height: 420px) {
  .wide { display: none; }
  .narrow { display: inline; }
  .cs { font-size: 12px; }
  h1 { font-size: 16px; }
  .own :deep(button), .own :deep(select), .own :deep(input[type=text]) { min-height: 30px; border-radius: 7px; }
  .sticks { --pad: min(25cqw, 42cqh, 96px); }
  .aux { gap: 3px; }
  .aux div { padding: 0 6px; font-size: 10px; border-radius: 6px; }
  .chip-demo { width: 28px; height: 21px; }
  .aux br { display: none; }
  .aux b { margin-left: 4px; }
  .note { padding: 5px 8px; margin-bottom: 4px; gap: 4px; }
  .tabs button { min-height: 28px; }
}
</style>
