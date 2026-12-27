<script setup lang="ts">
// The race on a flat screen (docs/RACING.md, "Web"): the countdown in the middle, and a
// missed-gate warning near the top for a moment (the OSD keeps a line until the gate is flown). The clock, lap and gate and lap times are an OSD element (osd/OsdRace.vue).
// Reads only the core RaceSnapshot, as a WebXR board will.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { RaceSnapshot } from '@f-light/core/race/runner';
import { t } from '../i18n';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{ snapshot: RaceSnapshot }>();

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
/** The missed-gate warning, for a moment from each miss: the orange gate and the OSD show it after. */
const MISSED_MS = 2500;
const showMissed = ref(false);
let missedTimer: ReturnType<typeof setTimeout> | undefined;
watch(() => props.snapshot.missed, (missed) => {
  clearTimeout(missedTimer);
  showMissed.value = missed;
  if (missed) missedTimer = setTimeout(() => { showMissed.value = false; }, MISSED_MS);
}, { immediate: true });
onBeforeUnmount(() => { clearTimeout(goTimer); clearTimeout(missedTimer); });
const big = computed(() => (props.snapshot.phase === 'countdown' ? String(props.snapshot.countdown) : showGo.value ? t.race.go : ''));
const countTone = computed(() => (big.value === t.race.go ? 'go' : props.snapshot.countdown === 1 ? 'last' : ''));
</script>

<template>
  <div v-if="showMissed" class="race-missed" role="alert">{{ t.race.missed }}</div>
  <div v-if="big" class="race-count" aria-live="assertive">
    <span :key="big" class="count-text" :class="countTone">{{ big }}</span>
  </div>
</template>

<style scoped>
.race-missed {
  position: fixed; top: 12%; left: 50%; transform: translateX(-50%); z-index: 6; pointer-events: none;
  padding: 6px 16px; border-radius: 99px; border: 1px solid #ff5c5cbb; background: #2b0f12d8;
  color: #ffb8b0; font: 700 15px/1.3 system-ui, sans-serif; box-shadow: 0 4px 16px #0008;
}
/* Upright, the flight data and the performance readout are up there: under them. */
@media (orientation: portrait) { .race-missed { top: 36%; } }
.race-count {
  position: fixed; inset: 0; z-index: 6; display: flex; align-items: center; justify-content: center; pointer-events: none;
}
.count-text {
  color: #fff; font: 800 min(26vw, 200px)/1 system-ui, sans-serif; letter-spacing: 0.02em;
  text-shadow: 0 4px 24px #000c, 0 0 2px #000;
  animation: count-pop 240ms cubic-bezier(0.2, 0.9, 0.3, 1.1) both;
}
.count-text.last { color: #ffb347; text-shadow: 0 4px 28px #ff8a3d66, 0 0 2px #000; }
.count-text.go { color: #6be39a; text-shadow: 0 4px 32px #6be39a66, 0 0 2px #000; }
@keyframes count-pop {
  from { opacity: 0; transform: scale(1.32); }
  to { opacity: 1; transform: scale(1); }
}
</style>
