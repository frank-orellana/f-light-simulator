<script setup lang="ts">
// The race on a flat screen (docs/RACING.md, "Web"): the countdown, the clock, lap and gate,
// last and best lap, the difference to the best, and a missed-gate warning. Reads only the
// core RaceSnapshot, as a WebXR board will.
import { computed, ref, watch } from 'vue';
import type { RaceSnapshot } from '@f-light/core/race/runner';
import { t } from '../i18n';
import { raceDelta, raceTime } from './raceTime';

/** pb: the stored personal best lap for this track, aircraft and flight mode. */
const props = defineProps<{ snapshot: RaceSnapshot; pb?: number }>();

/** GO stays up a moment after the countdown. */
const showGo = ref(false);
let goTimer: ReturnType<typeof setTimeout> | undefined;
watch(() => props.snapshot.phase, (phase, was) => {
  if (was === 'countdown' && phase === 'racing') {
    showGo.value = true;
    clearTimeout(goTimer);
    goTimer = setTimeout(() => { showGo.value = false; }, 900);
  }
});
const big = computed(() => (props.snapshot.phase === 'countdown' ? String(props.snapshot.countdown) : showGo.value ? t.race.go : ''));
</script>

<template>
  <div class="race-hud" role="status" aria-live="off">
    <div class="clock">{{ raceTime(snapshot.time) }}</div>
    <div class="line">
      <span>{{ t.race.lap(snapshot.lap, snapshot.laps) }}</span>
      <span>{{ t.race.gate(snapshot.gate, snapshot.gates) }}</span>
      <span v-if="snapshot.pilots > 1">{{ t.race.position(snapshot.position, snapshot.pilots) }}</span>
    </div>
    <div v-if="snapshot.lastLap !== null || snapshot.bestLap !== null || pb !== undefined" class="line laps">
      <span v-if="snapshot.lastLap !== null">{{ t.race.last }} <b>{{ raceTime(snapshot.lastLap) }}</b></span>
      <span v-if="snapshot.bestLap !== null">{{ t.race.best }} <b>{{ raceTime(snapshot.bestLap) }}</b></span>
      <span v-if="snapshot.delta !== null" class="delta" :class="snapshot.delta <= 0 ? 'ahead' : 'behind'">
        {{ raceDelta(snapshot.delta) }}
      </span>
      <span v-if="pb !== undefined">{{ t.race.pb }} <b>{{ raceTime(pb) }}</b></span>
    </div>
    <div v-if="snapshot.penalties > 0" class="line pen">{{ t.race.penalties(String(snapshot.penalties)) }}</div>
  </div>
  <div v-if="snapshot.missed" class="race-missed" role="alert">{{ t.race.missed }}</div>
  <div v-if="big" class="race-count" aria-live="assertive" :class="{ go: big === t.race.go }">{{ big }}</div>
</template>

<style scoped>
.race-hud {
  position: fixed; top: max(10px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); z-index: 6;
  display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 14px; pointer-events: none;
  border-radius: 10px; background: #0009; color: #fff; font: 600 14px/1.3 system-ui, sans-serif;
  font-variant-numeric: tabular-nums; text-shadow: 0 1px 2px #000a;
}
.clock { font-size: 28px; font-weight: 700; letter-spacing: 0.02em; }
.line { display: flex; gap: 12px; }
.laps { font-weight: 500; color: #cfdbe6; }
.laps b { color: #fff; }
.delta.ahead { color: #6be39a; }
.delta.behind { color: #ff7a6b; }
.pen { color: #ffb36b; }
.race-missed {
  position: fixed; top: 30%; left: 50%; transform: translateX(-50%); z-index: 6; pointer-events: none;
  padding: 8px 16px; border-radius: 8px; background: #b3261ecc; color: #fff; font: 600 16px/1.4 system-ui, sans-serif;
}
.race-count {
  position: fixed; inset: 0; z-index: 6; display: flex; align-items: center; justify-content: center; pointer-events: none;
  color: #fff; font: 800 min(28vw, 220px)/1 system-ui, sans-serif; text-shadow: 0 4px 24px #000c;
}
.race-count.go { color: #6be39a; }
@container (max-height: 420px) { .clock { font-size: 22px; } }
</style>
