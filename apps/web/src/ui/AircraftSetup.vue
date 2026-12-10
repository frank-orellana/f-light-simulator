<script setup lang="ts">
// An aircraft's configuration, as on the bench at the field (core/setup.ts): what the player
// can set for this aircraft alone. Each change is saved as it is made.
import { computed, ref, watch } from 'vue';
import type { AircraftSpec } from '@f-light/core/aircraft';
import { shapeStick, type StickRates } from '@f-light/core/input';
import { stickRate, type QuadRates } from '@f-light/core/quadcopter';
import {
  AXES, CAMERA_TILT_MAX, QUAD_CENTRE_MAX, QUAD_RATE_MAX, STICK_RATE_MIN, cameraTilt, ratesOf,
  type AircraftSetup,
} from '@f-light/core/setup';
import { t } from '../i18n';

const props = defineProps<{ aircraft: AircraftSpec; setup: AircraftSetup }>();
const emit = defineEmits<{ change: [setup: AircraftSetup]; close: [] }>();

const look = computed(() => props.aircraft.flight?.look);
const name = computed(() => t.aircraft[props.aircraft.id as keyof typeof t.aircraft].name);

// The FPV camera's angle, degrees, while the slider moves; saved on release.
const tilt = ref<number | undefined>();
watch(() => [look.value, props.setup], () => {
  tilt.value = look.value && cameraTilt(look.value, props.setup);
}, { immediate: true });
const saveTilt = () => tilt.value !== undefined && emit('change', { ...props.setup, cameraTilt: tilt.value });

// Rates: a quad's flight controller's (°/s), or an airplane's radio (shares of the throw).
const rates = computed(() => props.aircraft.flight && ratesOf(props.aircraft.flight, props.setup));
type Axis = typeof AXES[number];
const COLOURS: Record<Axis, string> = { roll: '#6cf', pitch: '#fc6', yaw: '#c9f' };
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const input = (e: Event) => Number((e.target as HTMLInputElement).value);
function setQuad(axis: Axis, key: 'centre' | 'max' | 'expo', e: Event) {
  const value = input(e);
  if (rates.value?.model !== 'quad' || !Number.isFinite(value)) return;
  const high = { centre: QUAD_CENTRE_MAX, max: QUAD_RATE_MAX, expo: 1 }[key];
  const quadRates: QuadRates = { ...rates.value.rates, [axis]: { ...rates.value.rates[axis], [key]: clamp(value, 0, high) } };
  emit('change', { ...props.setup, quadRates });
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
    ? stickRate(x, r.rates[axis].centre, r.rates[axis].max, r.rates[axis].expo)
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
  <div class="setup" role="dialog" aria-modal="true" :aria-label="t.setupTitle(name)">
    <div class="sheet">
      <header>
        <h1>{{ t.setupTitle(name) }}</h1>
        <button class="close" :aria-label="t.close" @click="emit('close')">✕</button>
      </header>

      <template v-if="tilt !== undefined">
        <h2>{{ t.setupCamera }}</h2>
        <label class="slider">
          <span>{{ t.cameraTilt }}</span>
          <input v-model.number="tilt" type="range" min="0" :max="CAMERA_TILT_MAX" step="1" @change="saveTilt">
          <output>{{ t.degrees(tilt) }}</output>
        </label>
        <p class="explain">{{ t.cameraTiltNote }}</p>
      </template>

      <template v-if="rates">
        <h2>{{ t.setupRates }}</h2>
        <table class="rates">
          <thead v-if="rates.model === 'quad'">
            <tr><th /><th>{{ t.rateCentre }}</th><th>{{ t.rateMax }}</th><th>{{ t.rateExpo }}</th></tr>
          </thead>
          <thead v-else>
            <tr><th /><th>{{ t.rateThrow }}</th><th>{{ t.rateExpo }} %</th></tr>
          </thead>
          <tbody>
            <tr v-for="axis in AXES" :key="axis">
              <th scope="row"><span class="dot" :style="{ background: COLOURS[axis] }" />{{ axisName(axis) }}</th>
              <template v-if="rates.model === 'quad'">
                <td>
                  <input
                    type="number" min="0" :max="QUAD_CENTRE_MAX" step="5" :value="rates.rates[axis].centre"
                    :aria-label="`${axisName(axis)} ${t.rateCentre}`" @change="setQuad(axis, 'centre', $event)"
                  >
                </td>
                <td>
                  <input
                    type="number" min="0" :max="QUAD_RATE_MAX" step="10" :value="rates.rates[axis].max"
                    :aria-label="`${axisName(axis)} ${t.rateMax}`" @change="setQuad(axis, 'max', $event)"
                  >
                </td>
                <td>
                  <input
                    type="number" min="0" max="1" step="0.01" :value="rates.rates[axis].expo"
                    :aria-label="`${axisName(axis)} ${t.rateExpo}`" @change="setQuad(axis, 'expo', $event)"
                  >
                </td>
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
        <p class="explain">{{ rates.model === 'quad' ? t.quadRatesNote : t.planeRatesNote }}</p>
      </template>

      <button class="defaults" :disabled="!Object.keys(setup).length" @click="emit('change', {})">
        {{ t.setupDefaults }}
      </button>
    </div>
  </div>
</template>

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
.slider { display: flex; align-items: center; gap: 12px; }
.slider input { flex: 1; accent-color: #6cf; }
.slider output { min-width: 3ch; text-align: right; font-variant-numeric: tabular-nums; }
.explain { margin: 6px 0 0; color: #9ab; font-size: 12px; }
.rates { width: 100%; border-collapse: collapse; }
.rates th { font-weight: normal; color: #9ab; font-size: 12px; text-align: left; padding: 2px 4px; }
.rates tbody th { color: #fff; font-size: 14px; white-space: nowrap; }
.rates td { padding: 2px 4px; }
.rates input {
  width: 100%; box-sizing: border-box; min-height: 32px; padding: 0 6px; border-radius: 6px;
  border: 1px solid #fff3; background: #1d2530; color: inherit; font: inherit; font-variant-numeric: tabular-nums;
}
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
.curve { display: block; width: 100%; height: auto; margin-top: 8px; }
.curve rect { fill: #ffffff08; stroke: #fff2; }
.curve polyline { fill: none; stroke-width: 2; stroke-linejoin: round; }
.defaults {
  display: block; margin-top: 20px; min-height: 36px; padding: 0 14px; border-radius: 8px;
  border: 1px solid #fff3; background: #ffffff14;
}
</style>
