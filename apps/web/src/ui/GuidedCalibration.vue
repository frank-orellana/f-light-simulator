<script setup lang="ts">
// The guided calibration (docs/design/source/Guided.dc.html): one instruction per screen,
// for every controller type. Is this your controller (type, stick mode), full range, rest,
// then each stick control and the flight mode and arm controls, each found by moving it,
// and a last check with Invert. The two virtual sticks show what is found as it is found.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import {
  CONTROL_NAMES, invertBinding, isStickMode, readCentred, readControls, readThrottle, STICK_MODES,
  type AuxName, type Binding, type ControlName, type Controls, type Mapping, type StickMode,
} from '@f-light/core/input';
import { CONTROLLER_TYPES, type ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';
import { raw } from './live';
import { inputLabel } from './inputLabel';
import SetupSticks from './SetupSticks.vue';
import { useAuxAssign } from './useAuxAssign';
import { AUTO_NEXT, useCalibration } from './useCalibration';

const props = defineProps<{ type: ControllerType; mode: StickMode; name: string; axes: number }>();
/** done: the sticks and the aux controls found (a skipped one is left out). */
const emit = defineEmits<{ done: [mapping: Mapping, type: ControllerType, mode: StickMode]; exit: [] }>();

const AUX_STEPS = ['flightMode', 'arm'] as const satisfies readonly AuxName[];
type AuxStep = (typeof AUX_STEPS)[number];
type Step = 'found' | 'range' | 'rest' | ControlName | AuxStep | 'done';
const STEPS: Step[] = ['found', 'range', 'rest', ...CONTROL_NAMES, ...AUX_STEPS, 'done'];
/** Seconds the rest position is read before moving on by itself. */
const REST_SECONDS = 2;

const type = ref(props.type);
const mode = ref(props.mode);
/** Only radios and gamepads have two sticks; other types fly in the pilot's mode as it is. */
const asksMode = computed(() => type.value === 'radio' || type.value === 'gamepad');

const phase = ref<'found' | 'calib' | 'aux' | 'done'>('found');
const sticks = shallowRef<Mapping | null>(null);
const auxFound = shallowRef<Partial<Record<AuxStep, Binding>>>({});
const auxStep = ref<AuxStep>('flightMode');

const calibration = useCalibration(raw, (m) => {
  sticks.value = m;
  phase.value = 'aux';
  auxStep.value = 'flightMode';
  aux.start('flightMode');
});
const { step: calStep, current, candidate, half, oneWay, found, swept, countdown } = calibration;
watch(raw, calibration.update);

/** Channels the aux control being assigned may not take: the sticks' and the other aux one's. */
function used(name: AuxName): number[] {
  const out: number[] = [];
  for (const b of Object.values(sticks.value ?? {})) {
    out.push(b.channel);
    if (b.opposite) out.push(b.opposite.channel);
  }
  for (const [n, b] of Object.entries(auxFound.value)) if (n !== name && b) out.push(b.channel);
  return out;
}
const aux = useAuxAssign(raw, used, (name, b) => {
  auxFound.value = { ...auxFound.value, [name]: b };
  nextAux(name as AuxStep);
});
function nextAux(from: AuxStep) {
  const i = AUX_STEPS.indexOf(from);
  if (i + 1 < AUX_STEPS.length) { auxStep.value = AUX_STEPS[i + 1]; aux.start(auxStep.value); }
  else phase.value = 'done';
}

const step = computed<Step>(() => {
  if (phase.value === 'found' || phase.value === 'done') return phase.value;
  if (phase.value === 'aux') return auxStep.value;
  return calStep.value === 1 ? 'range' : calStep.value === 2 ? 'rest' : current.value;
});
const index = computed(() => STEPS.indexOf(step.value));

// The rest is read after a few seconds by itself (or at once with Next).
let restTimer: ReturnType<typeof setTimeout> | undefined;
watch(step, (now) => {
  clearTimeout(restTimer);
  clearTimeout(foundTimer);
  if (now === 'rest') restTimer = setTimeout(() => calibration.next(), REST_SECONDS * 1000);
});

// The first step moves on by itself once the controller moves (the player is holding it),
// unless they reach for the type or mode first.
let foundTimer: ReturnType<typeof setTimeout> | undefined;
const foundBase = [...raw.value];
const foundMoving = ref(false);
const foundManual = ref(false);
watch(raw, (now) => {
  if (phase.value !== 'found' || foundManual.value || foundMoving.value) return;
  if (!now.some((v, i) => Math.abs(v - (foundBase[i] ?? v)) > 0.3)) return;
  foundMoving.value = true;
  foundTimer = setTimeout(() => { if (phase.value === 'found' && !foundManual.value) next(); }, AUTO_NEXT * 1000);
});
function holdFound() {
  foundManual.value = true;
  clearTimeout(foundTimer);
}

const title = computed(() => {
  const s = step.value;
  if (s === 'found') return t.guided.found.title;
  if (s === 'range' || s === 'rest' || s === 'done') return t.guided[s].title;
  return t.guided.steps[s].title;
});
const text = computed(() => {
  const s = step.value;
  if (s === 'found') return t.guided.found.text(props.name);
  if (s === 'range' || s === 'rest' || s === 'done') return t.guided[s].text;
  return t.guided.steps[s].text;
});
const usual = computed(() => {
  const s = step.value;
  const choice = (t.guided.usualBy[type.value] as Partial<Record<string, string>>)[s];
  return choice ? t.guided.usual(choice) : '';
});

/** The binding being found now: a split pair's two halves together once both are shown. */
const preview = computed<Binding | null>(() =>
  (half.value && candidate.value ? { ...half.value, opposite: candidate.value } : candidate.value));
const auxCandidate = aux.candidate;

const status = computed(() => {
  const s = step.value;
  if (s === 'rest') return t.guided.readingRest;
  if (s === 'found') return foundMoving.value && !foundManual.value ? t.guided.movingOn : '';
  if (s === 'range') return swept.value ? t.guided.swept : '';
  if (phase.value === 'calib' && current.value) {
    const c = candidate.value;
    if (c) return oneWay.value ? t.guided.oneWay(inputLabel(c, props.axes)) : t.guided.got(inputLabel(preview.value!, props.axes));
    return half.value ? t.guided.otherWay(inputLabel(half.value, props.axes)) : t.guided.waiting;
  }
  if (phase.value === 'aux') return auxCandidate.value ? t.guided.got(inputLabel(auxCandidate.value, props.axes)) : t.guided.waiting;
  return '';
});
const got = computed(() => (phase.value === 'calib' && !!candidate.value) || (phase.value === 'aux' && !!auxCandidate.value));
const autoFound = computed(() => step.value === 'found' && foundMoving.value && !foundManual.value);
const counting = computed(() => step.value === 'rest' || autoFound.value || (step.value === 'range' && swept.value) || got.value);
/** The auto-advance countdown as a share: whole seconds left of four, the rest a CSS run. */
const countShare = computed(() => (phase.value === 'aux' ? aux.countdown.value : countdown.value));

// The virtual sticks: what is found so far, live; the asked control waves its way until found.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const shown = computed<Controls>(() => {
  const r = raw.value; // read every frame: also the clock for the waves
  const now = reducedMotion ? 0 : performance.now() / 1000;
  const c: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  if (step.value === 'range') {
    const w = now * 2;
    return { roll: Math.cos(w), pitch: -Math.sin(w + 2), yaw: Math.cos(w + 2), throttle: (Math.sin(w) + 1) / 2 };
  }
  const bound = sticks.value ?? found.value;
  for (const name of CONTROL_NAMES) {
    const b = bound[name] ?? (name === current.value && phase.value === 'calib' ? preview.value : null);
    if (b) c[name] = name === 'throttle' ? readThrottle(r, b) : readCentred(r, b);
    else if (name === current.value && phase.value === 'calib') {
      const wave = (1 - Math.cos(now * 2.6)) / 2; // show the way to move it
      c[name] = wave;
    }
  }
  return c;
});
const setControls = computed(() => {
  if (step.value === 'found' || step.value === 'range' || step.value === 'rest') {
    return Object.fromEntries(CONTROL_NAMES.map((n) => [n, true]));
  }
  const bound = sticks.value ?? found.value;
  return Object.fromEntries(CONTROL_NAMES.map((n) => [n, !!bound[n] || n === current.value]));
});
const hot = computed(() => (phase.value === 'calib' && calStep.value >= 3 ? current.value : null));
const showSticks = computed(() => step.value !== 'found' && phase.value !== 'aux');

// The last check: each control, what it reads, and Invert for the sticks.
const final = computed<Mapping | null>(() => (sticks.value ? { ...sticks.value, ...auxFound.value } as Mapping : null));
const doneRows = computed(() => {
  const m = final.value;
  if (!m) return [];
  return [
    ...CONTROL_NAMES.map((n) => {
      const b = m[n];
      return { key: n, name: t.guided.sticks[n], input: b ? inputLabel(b, props.axes) : t.guided.skipped, stick: b ? n as ControlName : null, inverted: !!inverted.value[n] };
    }),
    ...AUX_STEPS.map((n) => ({ key: n, name: t.auxControls[n], input: m[n] ? inputLabel(m[n]!, props.axes) : t.guided.skipped, stick: null, inverted: false })),
  ];
});
const inverted = ref<Partial<Record<ControlName, boolean>>>({});
function invert(name: ControlName) {
  const b = sticks.value?.[name];
  if (!sticks.value || !b) return;
  sticks.value = { ...sticks.value, [name]: invertBinding(b) };
  inverted.value = { ...inverted.value, [name]: !inverted.value[name] };
}
const doneControls = computed(() => (final.value ? readControls(raw.value, final.value) : null));

const waiting = computed(() => {
  if (phase.value === 'calib') return calStep.value >= 3 && !candidate.value;
  if (phase.value === 'aux') return !auxCandidate.value;
  return false;
});
const nextLabel = computed(() => (step.value === 'done' ? t.guided.saveAndFly : step.value === 'found' ? t.guided.looksRight : t.guided.next));

function next() {
  if (phase.value === 'found') { phase.value = 'calib'; calibration.start(); }
  else if (phase.value === 'calib') calibration.next();
  else if (phase.value === 'aux') aux.done();
  else if (final.value) emit('done', final.value, type.value, mode.value);
}
function skip() {
  if (phase.value === 'calib' && calStep.value >= 3) { calibration.skip(); return; } // no such stick control
  if (phase.value !== 'aux') return;
  const name = auxStep.value;
  aux.cancel();
  const { [name]: _, ...kept } = auxFound.value;
  auxFound.value = kept;
  nextAux(name);
}
function retry() {
  if (phase.value === 'calib') candidate.value = null;
  else if (phase.value === 'aux') aux.start(auxStep.value);
}
function back() {
  if (phase.value === 'found') emit('exit');
  else if (phase.value === 'calib') {
    if (!calibration.back()) { calibration.cancel(); phase.value = 'found'; }
  } else if (phase.value === 'aux') {
    aux.cancel();
    const i = AUX_STEPS.indexOf(auxStep.value);
    if (i > 0) {
      auxStep.value = AUX_STEPS[i - 1];
      const { [auxStep.value]: _, ...kept } = auxFound.value;
      auxFound.value = kept;
      aux.start(auxStep.value);
    } else { sticks.value = null; inverted.value = {}; phase.value = 'calib'; calibration.reopen(); }
  } else {
    phase.value = 'aux';
    auxStep.value = AUX_STEPS[AUX_STEPS.length - 1];
    const { [auxStep.value]: _, ...kept } = auxFound.value;
    auxFound.value = kept;
    aux.start(auxStep.value);
  }
}
function exit() {
  calibration.cancel();
  aux.cancel();
  emit('exit');
}

const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); exit(); } };
onMounted(() => addEventListener('keydown', onKey, true));
onBeforeUnmount(() => {
  removeEventListener('keydown', onKey, true);
  clearTimeout(restTimer);
  clearTimeout(foundTimer);
  calibration.cancel();
});
const pickMode = (e: Event) => { const m = Number((e.target as HTMLSelectElement).value); if (isStickMode(m)) mode.value = m; };
</script>

<template>
  <div class="gc" role="dialog" aria-modal="true" :aria-label="t.guided.title">
    <div class="app">
      <header class="hd">
        <button class="back" :aria-label="t.back" @click="back">‹</button>
        <div class="prog" role="img" :aria-label="t.guided.progress(index + 1, STEPS.length)">
          <i v-for="(s, i) in STEPS" :key="s" :class="{ past: i < index, now: i === index }" />
        </div>
        <button @click="exit">{{ t.guided.exit }}</button>
      </header>

      <main class="main">
        <div class="say">
          <h1>{{ title }}</h1>
          <p>{{ text }}</p>
          <p v-if="usual" class="usual">{{ usual }}</p>
        </div>

        <div class="stage">
          <div class="art">
            <div v-if="step === 'found'" class="card">
              <label class="line">{{ t.guided.type }}
                <select v-model="type" @focus="holdFound" @pointerdown="holdFound">
                  <option v-for="k in CONTROLLER_TYPES" :key="k" :value="k">{{ t.controllerTypes[k] }}</option>
                </select>
              </label>
              <label v-if="asksMode" class="line">{{ t.guided.stickMode }}
                <select :value="mode" @focus="holdFound" @pointerdown="holdFound" @change="pickMode">
                  <option v-for="m in STICK_MODES" :key="m" :value="m">{{ t.stickModes[m] }}</option>
                </select>
              </label>
            </div>
            <SetupSticks v-if="showSticks && step !== 'done'" :mode="mode" :controls="shown" :set="setControls" :hot="hot" />
            <template v-if="step === 'done' && doneControls">
              <SetupSticks class="small" :mode="mode" :controls="doneControls" :set="setControls" />
              <div class="card">
                <div v-for="r in doneRows" :key="r.key" class="line">
                  <span><b>{{ r.name }}</b> <span class="muted">{{ r.input }}</span></span>
                  <button v-if="r.stick" :aria-pressed="r.inverted" @click="invert(r.stick)">
                    {{ r.inverted ? t.guided.inverted : t.guided.invert }}
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>

        <div class="status" role="status">
          <span :class="{ got }">{{ status }}</span>
          <div v-if="counting" class="count">
            <span v-if="step === 'rest' || autoFound" class="run" :style="{ animationDuration: `${step === 'rest' ? REST_SECONDS : AUTO_NEXT}s` }" />
            <span v-else :style="{ width: `${((AUTO_NEXT - countShare) / (AUTO_NEXT - 1)) * 100}%` }" />
          </div>
        </div>
      </main>

      <footer class="ft">
        <button v-if="phase === 'aux'" @click="skip">{{ t.guided.skip }}</button>
        <button v-else-if="phase === 'calib' && current && calStep >= 3" @click="skip">{{ t.guided.noControl(t.guided.sticks[current]) }}</button>
        <button v-if="got" @click="retry">{{ t.guided.tryAgain }}</button>
        <span class="gap" />
        <button class="primary" :disabled="waiting" @click="next">{{ nextLabel }}</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.gc {
  position: fixed; inset: 0; z-index: 20; container-type: size; overflow: hidden;
  background: radial-gradient(ellipse at 50% 45%, #1b2c3d, #0d141c 70%); color: #eef3f7;
  font: 16px/1.35 system-ui, sans-serif;
}
.app {
  height: 100%; display: flex; flex-direction: column; max-width: 1100px; margin: 0 auto;
  padding: max(12px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
  box-sizing: border-box; gap: 8px;
}
button, select {
  font: inherit; color: #eef3f7; background: #17222e; border: 1px solid #2c3d4e; border-radius: 10px;
  min-height: 44px; padding: 0 18px; cursor: pointer; min-width: 0;
}
button:disabled { color: #6d7f90; cursor: default; }
button:focus-visible, select:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
.back { font-size: 20px; padding: 0 14px; }
.primary { background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; font-weight: 600; }
.primary:disabled { background: #17222e; border-color: #17222e; }
.hd, .ft { display: flex; align-items: center; gap: 12px; }
.gap { flex: 1; }
.prog { flex: 1; display: flex; gap: 4px; }
.prog i { flex: 1; height: 6px; border-radius: 3px; background: #2c3d4e; }
.prog i.past { background: #3ecf8e; }
.prog i.now { background: #ff8a3d; }
.main { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; }
.say { display: flex; flex-direction: column; gap: 6px; align-items: center; }
h1 { margin: 0; font-size: 36px; line-height: 1.05; }
p { margin: 0; color: #c2d0dc; max-width: 560px; }
.usual { color: #8be3a1; }
.muted { color: #a9bac9; }
.stage { container-type: size; flex: 1; min-height: 0; align-self: stretch; }
.art { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3cqh; }
.small { --pad: min(24cqw, 30cqh, 140px); }
.card { display: flex; flex-direction: column; gap: 8px; width: min(100%, 420px); max-height: 100%; overflow: auto; text-align: left; }
.line { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 12px; border-radius: 10px; background: #17222e; }
.status { min-height: 44px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; font-weight: 600; color: #a9bac9; }
.status .got { color: #3ecf8e; }
.count { width: 180px; height: 4px; border-radius: 2px; background: #243444; overflow: hidden; }
.count span { display: block; height: 100%; background: #3ecf8e; transition: width 1s linear; }
.count .run { width: 100%; animation: run 2s linear; }
@keyframes run { from { width: 0; } }
@container (orientation: landscape) and (max-height: 430px) {
  .gc { font-size: 13px; }
  .app { padding-top: 6px; padding-bottom: 6px; gap: 4px; }
  button, select { min-height: 32px; padding: 0 12px; }
  .main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); grid-template-rows: minmax(0, 1fr) auto; column-gap: 14px; }
  .say { grid-column: 1; grid-row: 1; justify-content: center; }
  .status { grid-column: 1; grid-row: 2; min-height: 30px; }
  .stage { grid-column: 2; grid-row: 1 / 3; }
  h1 { font-size: 24px; }
}
@container (orientation: portrait) and (max-width: 420px) {
  .gc { font-size: 14px; }
  h1 { font-size: 28px; }
  button, select { min-height: 38px; padding: 0 12px; }
}
@media (prefers-reduced-motion: reduce) { .count span, .count .run { transition: none; animation: none; } }
</style>
