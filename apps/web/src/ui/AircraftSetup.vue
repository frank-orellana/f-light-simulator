<script setup lang="ts">
// An aircraft's configuration, as on the bench at the field (core/setup.ts): what the player
// can set for this aircraft alone. Each change is saved as it is made.
import { computed, ref, watch } from 'vue';
import type { AircraftSpec } from '@f-light/core/aircraft';
import { shapeStick, type StickRates } from '@f-light/core/input';
import {
  AXES, RATE_FIELDS, RATES_TYPES, centreAndMax, convertRates, rateAt, tidyAxis,
  type AxisRates, type QuadRates, type RatesType,
} from '@f-light/core/rates';
import { RATED_LEVELS, type RatedLevel } from '@f-light/core/quadcopter';
import { CAMERA_FOV, CAMERA_TILT_MAX, CAMERA_TILT_MIN, STICK_RATE_MIN, cameraFov, cameraTilt, levelRatesOf, ratesOf, type AircraftSetup } from '@f-light/core/setup';
import { t } from '../i18n';
import { vWindow } from './windows';

const props = defineProps<{ aircraft: AircraftSpec; setup: AircraftSetup }>();
const emit = defineEmits<{ change: [setup: AircraftSetup]; close: [] }>();

const look = computed(() => props.aircraft.flight?.look);
const name = computed(() => t.aircraft[props.aircraft.id as keyof typeof t.aircraft].name);

// The FPV camera's angle, degrees, while the slider moves; saved on release.
const tilt = ref<number | undefined>();
// Its lens: the vertical field of view, degrees, likewise.
const fov = ref<number | undefined>();
watch(() => [look.value, props.setup], () => {
  tilt.value = look.value && cameraTilt(look.value, props.setup);
  fov.value = look.value && cameraFov(look.value, props.setup);
}, { immediate: true });
const saveTilt = () => tilt.value !== undefined && emit('change', { ...props.setup, cameraTilt: tilt.value });
const saveFov = () => fov.value !== undefined && emit('change', { ...props.setup, cameraFov: fov.value });

// An airplane's automatic wheel brakes at idle: unset, the assist level decides (easy, trainer).
const isAirplane = computed(() => props.aircraft.flight?.model === 'airplane');
type AutoBrake = 'assist' | 'on' | 'off';
const AUTO_BRAKES: AutoBrake[] = ['assist', 'on', 'off'];
const autoBrake = computed<AutoBrake>(() => (props.setup.autoBrake === undefined ? 'assist' : props.setup.autoBrake ? 'on' : 'off'));
function setAutoBrake(e: Event) {
  const { autoBrake: _, ...rest } = props.setup;
  const v = (e.target as HTMLSelectElement).value as AutoBrake;
  emit('change', v === 'assist' ? rest : { ...rest, autoBrake: v === 'on' });
}

// Rates: a quad's flight controller's (°/s), or an airplane's radio (shares of the throw).
const rates = computed(() => props.aircraft.flight && ratesOf(props.aircraft.flight, props.setup));
type Axis = typeof AXES[number];
const COLOURS: Record<Axis, string> = { roll: '#6cf', pitch: '#fc6', yaw: '#c9f' };
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const input = (e: Event) => Number((e.target as HTMLInputElement).value);
const FIELDS = ['rcRate', 'rate', 'expo'] as const;
/**
 * A quad's rates in another type: converted, unless the player has just come from it without
 * changing anything, when their own numbers come back exactly.
 */
const unchanged = ref<Partial<Record<RatesType, QuadRates>>>({});
const converted = ref<{ from: RatesType; full: number; within: number } | null>(null);
watch(() => props.aircraft.id, () => { unchanged.value = {}; converted.value = null; });
function setType(e: Event) {
  const to = (e.target as HTMLSelectElement).value as RatesType;
  const r = rates.value;
  if (r?.model !== 'quad' || r.rates.type === to) return;
  unchanged.value = { ...unchanged.value, [r.rates.type]: r.rates };
  const back = unchanged.value[to];
  const quadRates = back ?? convertRates(r.rates, to);
  // How far the new curve is from the old: at full stick, and anywhere.
  let full = 0, within = 0;
  for (const axis of AXES) {
    for (let i = 0; i <= 20; i++) {
      const off = Math.abs(rateAt(to, quadRates[axis], i / 20) - rateAt(r.rates.type, r.rates[axis], i / 20));
      within = Math.max(within, off);
      if (i === 20) full = Math.max(full, off);
    }
  }
  converted.value = back ? null : { from: r.rates.type, full: Math.ceil(full), within: Math.ceil(within) };
  emit('change', { ...props.setup, quadRates });
}
function setQuad(axis: Axis, key: keyof AxisRates, e: Event) {
  const value = input(e);
  if (rates.value?.model !== 'quad' || !Number.isFinite(value)) return;
  const { type } = rates.value.rates;
  const quadRates: QuadRates = { ...rates.value.rates, [axis]: tidyAxis(type, { ...rates.value.rates[axis], [key]: value }) };
  // Changed: the numbers kept for the other types no longer match these.
  unchanged.value = {};
  converted.value = null;
  emit('change', { ...props.setup, quadRates });
}
/** What the configurator shows beside the numbers: centre sensitivity and full-stick rate, °/s. */
function range(axis: Axis) {
  if (rates.value?.model !== 'quad') return '';
  const { centre, max } = centreAndMax(rates.value.rates.type, rates.value.rates[axis]);
  return t.rateRangeValue(Math.round(centre), Math.round(max));
}
// A quad's easy and trainer levels' own rates (Actual), which turn its yaw: the sticks lean it there.
const levelRates = computed(() => levelRatesOf(props.setup));
function setLevel(level: RatedLevel, key: keyof AxisRates, e: Event) {
  const value = input(e);
  if (!Number.isFinite(value)) return;
  const rates = tidyAxis('actual', { ...levelRates.value[level], [key]: value });
  emit('change', { ...props.setup, levelRates: { ...props.setup.levelRates, [level]: rates } });
}
function levelRange(level: RatedLevel) {
  const { centre, max } = centreAndMax('actual', levelRates.value[level]);
  return t.rateRangeValue(Math.round(centre), Math.round(max));
}
/** Airplane rates are shown as percentages. */
function setStick(axis: Axis, key: 'rate' | 'expo', e: Event) {
  const value = input(e) / 100;
  if (rates.value?.model !== 'airplane' || !Number.isFinite(value)) return;
  const low = key === 'rate' ? STICK_RATE_MIN : 0;
  const stickRates: StickRates = { ...rates.value.rates, [axis]: { ...rates.value.rates[axis], [key]: clamp(value, low, 1) } };
  emit('change', { ...props.setup, stickRates });
}
const percent = (v: number) => Math.round(v * 100);
const axisName = (axis: Axis) => (rates.value?.model === 'quad' ? t.axes[axis] : t.controls[axis]);

// The curves, stick (0..1, left to right) to output, scaled to the highest.
const W = 240, H = 90;
const curves = computed(() => {
  const r = rates.value;
  if (!r) return [];
  const out = (axis: Axis, x: number) => r.model === 'quad'
    ? rateAt(r.rates.type, r.rates[axis], x)
    : shapeStick(x, r.rates[axis]);
  const top = r.model === 'quad' ? Math.max(100, ...AXES.map((a) => out(a, 1))) : 1;
  return AXES.map((axis) => ({
    axis,
    points: Array.from({ length: 33 }, (_, i) => {
      const x = i / 32;
      return `${(x * W).toFixed(1)},${(H - out(axis, x) / top * H).toFixed(1)}`;
    }).join(' '),
  }));
});
</script>

<template>
  <div class="setup" role="dialog" v-window :aria-label="t.setupTitle(name)">
    <div class="sheet">
      <header>
        <h1>{{ t.setupTitle(name) }}</h1>
        <button class="close" :aria-label="t.close" @click="emit('close')">✕</button>
      </header>

      <template v-if="tilt !== undefined">
        <h2>{{ fov === undefined ? t.setupOnboardCamera : t.setupCamera }}</h2>
        <label class="slider">
          <span>{{ t.cameraTilt }}</span>
          <input v-model.number="tilt" type="range" :min="fov === undefined ? CAMERA_TILT_MIN : 0" :max="CAMERA_TILT_MAX" step="1" @change="saveTilt">
          <output>{{ t.degrees(tilt) }}</output>
        </label>
        <p class="explain">{{ fov === undefined ? t.onboardTiltNote : t.cameraTiltNote }}</p>
        <label v-if="fov !== undefined" class="slider">
          <span>{{ t.cameraFov }}</span>
          <input v-model.number="fov" type="range" :min="CAMERA_FOV.min" :max="CAMERA_FOV.max" step="1" @change="saveFov">
          <output>{{ t.degrees(fov) }}</output>
        </label>
        <p v-if="fov !== undefined" class="explain">{{ t.cameraFovNote }}</p>
      </template>

      <template v-if="rates">
        <h2>{{ t.setupRates }}</h2>
        <label v-if="rates.model === 'quad'" class="type">
          <span>{{ t.ratesType }}</span>
          <select :value="rates.rates.type" @change="setType">
            <option v-for="type in RATES_TYPES" :key="type" :value="type">{{ t.ratesTypes[type] }}</option>
          </select>
        </label>
        <table class="rates">
          <thead v-if="rates.model === 'quad'">
            <tr>
              <th />
              <th v-for="(label, i) in t.rateFields[rates.rates.type]" :key="i">{{ label }}</th>
              <th>{{ t.rateRange }}</th>
            </tr>
          </thead>
          <thead v-else>
            <tr><th /><th>{{ t.rateThrow }}</th><th>{{ t.rateExpo }} %</th></tr>
          </thead>
          <tbody>
            <tr v-for="axis in AXES" :key="axis">
              <th scope="row"><span class="dot" :style="{ background: COLOURS[axis] }" />{{ axisName(axis) }}</th>
              <template v-if="rates.model === 'quad'">
                <td v-for="(key, i) in FIELDS" :key="key">
                  <input
                    type="number" :min="RATE_FIELDS[rates.rates.type][key].min" :max="RATE_FIELDS[rates.rates.type][key].max"
                    :step="RATE_FIELDS[rates.rates.type][key].step" :value="rates.rates[axis][key]"
                    :aria-label="`${axisName(axis)} ${t.rateFields[rates.rates.type][i]}`" @change="setQuad(axis, key, $event)"
                  >
                </td>
                <td class="range">{{ range(axis) }}</td>
              </template>
              <template v-else>
                <td>
                  <input
                    type="number" :min="percent(STICK_RATE_MIN)" max="100" step="5" :value="percent(rates.rates[axis].rate)"
                    :aria-label="`${axisName(axis)} ${t.rateThrow}`" @change="setStick(axis, 'rate', $event)"
                  >
                </td>
                <td>
                  <input
                    type="number" min="0" max="100" step="5" :value="percent(rates.rates[axis].expo)"
                    :aria-label="`${axisName(axis)} ${t.rateExpo}`" @change="setStick(axis, 'expo', $event)"
                  >
                </td>
              </template>
            </tr>
          </tbody>
        </table>
        <svg class="curve" :viewBox="`-2 -2 ${W + 4} ${H + 4}`" role="img" :aria-label="t.rateCurve">
          <rect x="0" y="0" :width="W" :height="H" />
          <polyline v-for="c in curves" :key="c.axis" :points="c.points" :stroke="COLOURS[c.axis]" />
        </svg>
        <p v-if="converted" class="explain converted" role="status">{{ t.ratesConverted(t.ratesTypes[converted.from], converted.full, converted.within) }}</p>
        <p class="explain">{{ rates.model === 'quad' ? t.quadRatesNote : t.planeRatesNote }}</p>
        <template v-if="rates.model === 'quad'">
          <h2>{{ t.levelRatesTitle }}</h2>
          <table class="rates">
            <thead>
              <tr>
                <th />
                <th v-for="(label, i) in t.rateFields.actual" :key="i">{{ label }}</th>
                <th>{{ t.rateRange }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="level in RATED_LEVELS" :key="level">
                <th scope="row">{{ t.assists[level].name }}</th>
                <td v-for="(key, i) in FIELDS" :key="key">
                  <input
                    type="number" :min="RATE_FIELDS.actual[key].min" :max="RATE_FIELDS.actual[key].max"
                    :step="RATE_FIELDS.actual[key].step" :value="levelRates[level][key]"
                    :aria-label="`${t.assists[level].name} ${t.rateFields.actual[i]}`" @change="setLevel(level, key, $event)"
                  >
                </td>
                <td class="range">{{ levelRange(level) }}</td>
              </tr>
            </tbody>
          </table>
          <p class="explain">{{ t.levelRatesNote }}</p>
        </template>
      </template>

      <template v-if="isAirplane">
        <h2>{{ t.setupBrakes }}</h2>
        <label class="type">
          <span>{{ t.autoBrake }}</span>
          <select :value="autoBrake" @change="setAutoBrake">
            <option v-for="v in AUTO_BRAKES" :key="v" :value="v">{{ t.autoBrakes[v] }}</option>
          </select>
        </label>
        <p class="explain">{{ t.autoBrakeNote }}</p>
      </template>

      <button class="defaults" :disabled="!Object.keys(setup).length" @click="unchanged = {}; converted = null; emit('change', {})">
        {{ t.setupDefaults }}
      </button>
    </div>
  </div>
</template>

<style scoped src="./fingers.css"></style>
<style scoped>
.setup {
  position: fixed; inset: 0; z-index: 7; display: flex; overflow: auto;
  padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
  background: #0b1a2e99;
}
.sheet {
  margin: auto; width: min(480px, 100%); color: #fff; font: 14px/1.5 system-ui, sans-serif;
  padding: 18px 20px; border-radius: 14px; background: #141a22f2; box-shadow: 0 12px 40px #000a;
  box-sizing: border-box;
}
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h1 { margin: 0; font-size: 20px; }
h2 { margin: 16px 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #9ab; }
button { font: inherit; color: inherit; cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: 0.45; }
.close { width: 40px; height: 40px; border-radius: 8px; border: 0; background: #ffffff14; font-size: 18px; }
.slider { display: flex; align-items: center; gap: 12px; min-height: 44px; }
.slider input { flex: 1; accent-color: #6cf; }
.slider output { min-width: 3ch; text-align: right; font-variant-numeric: tabular-nums; }
.explain { margin: 6px 0 0; color: #9ab; font-size: 12px; }
.rates { width: 100%; border-collapse: collapse; }
.rates th { font-weight: normal; color: #9ab; font-size: 12px; text-align: left; padding: 2px 4px; }
.rates tbody th { color: #fff; font-size: 14px; white-space: nowrap; }
.rates td { padding: 2px 4px; }
.rates input {
  width: 100%; box-sizing: border-box; min-height: 44px; padding: 0 6px; border-radius: 6px;
  border: 1px solid #fff3; background: #1d2530; color: inherit; font: inherit; font-variant-numeric: tabular-nums;
}
.type { display: flex; align-items: center; gap: 12px; min-height: 44px; }
.type select {
  min-height: 36px; padding: 0 8px; border-radius: 6px; border: 1px solid #fff3;
  background: #1d2530; color: inherit; font: inherit;
}
.range { color: #9ab; font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.converted { color: #fc6; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
.curve { display: block; width: 100%; height: auto; margin-top: 8px; }
.curve rect { fill: #ffffff08; stroke: #fff2; }
.curve polyline { fill: none; stroke-width: 2; stroke-linejoin: round; }
/* A phone upright: the numbers whole in their boxes. */
@media (max-width: 420px) {
  .setup { padding-left: 6px; padding-right: 6px; }
  .sheet { padding: 16px 12px; }
  .rates th, .rates td { padding-left: 2px; padding-right: 2px; }
  .rates thead th { font-size: 11px; }
  .rates tbody th { font-size: 13px; }
  .rates .dot { margin-right: 4px; }
  .rates input { padding: 0 4px; appearance: textfield; min-width: 46px; }
  .rates input::-webkit-inner-spin-button { appearance: none; }
}
.defaults {
  display: block; margin-top: 20px; min-height: 36px; padding: 0 14px; border-radius: 8px;
  border: 1px solid #fff3; background: #ffffff14;
}
</style>
