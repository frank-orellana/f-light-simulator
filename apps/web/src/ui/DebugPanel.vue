<script setup lang="ts">
// Developer debug screen (`?debug=1`): the flown aircraft's state and the controls as numbers,
// five times a second. Names are the state's own fields (core AircraftState, Controls).
import { onBeforeUnmount, ref } from 'vue';
import type { AircraftState } from '@f-light/core/flightModel';
import type { Controls } from '@f-light/core/input';
import { attitude } from '@f-light/core/instruments';
import { t } from '../i18n';

const props = defineProps<{ state: () => AircraftState; controls: Controls }>();
const DEG = 180 / Math.PI;
const n = (v: number, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : String(v));
const vec = (v: readonly number[], digits = 2) => v.map((x) => n(x, digits)).join(' ');

function rows(): [string, string][] {
  const s = props.state(), c = props.controls;
  const a = attitude(s.orientation);
  const out: [string, string][] = [
    ['position', vec(s.position)],
    ['velocity', `${vec(s.velocity)} | ${n(Math.hypot(...s.velocity))}`],
    ['pitch roll heading', `${n(a.pitch, 1)} ${n(a.roll, 1)} ${n(a.heading, 1)}`],
    ['rates °/s', vec(s.rates.map((r) => r * DEG), 0)],
    ['onGround crashed', `${s.onGround} ${s.crashed}`],
    ['sticks t r p y', `${n(c.throttle)} ${n(c.roll)} ${n(c.pitch)} ${n(c.yaw)}`],
  ];
  if (s.stall !== undefined) out.push(['stall', n(s.stall)]);
  if (s.power) out.push(['rpm V A charge', `${n(s.power.rpm, 0)} ${n(s.power.volts)} ${n(s.power.amps, 1)} ${n(s.power.charge, 3)}`]);
  if (s.rotor) out.push(['rotor engine', `${n(s.rotor.rpm, 3)} ${n(s.rotor.engine, 3)}`]);
  const aux = Object.entries(c.aux ?? {}).filter(([, v]) => v !== undefined);
  if (aux.length) out.push(['aux', aux.map(([k, v]) => `${k} ${n(v as number)}`).join(', ')]);
  return out;
}

const shown = ref(rows());
const timer = setInterval(() => { shown.value = rows(); }, 200);
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <aside class="debug" :aria-label="t.debugPanel">
    <b>{{ t.debugPanel }}</b>
    <div v-for="[k, v] in shown" :key="k"><span>{{ k }}</span> {{ v }}</div>
  </aside>
</template>

<style scoped>
.debug {
  position: fixed; right: 8px; bottom: 8px; z-index: 40; max-width: min(420px, 90vw);
  padding: 6px 8px; border-radius: 6px; background: rgb(0 0 0 / 0.6); color: #cfe;
  font: 11px/1.35 ui-monospace, Menlo, Consolas, monospace; pointer-events: none;
  font-variant-numeric: tabular-nums;
}
.debug span { color: #8ab; }
</style>
