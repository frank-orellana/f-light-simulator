<script setup lang="ts">
// The race on a flat screen (docs/RACING.md, "Web"): the countdown and a missed-gate warning,
// in the middle. The clock, lap and gate and lap times are an OSD element (osd/OsdRace.vue).
// Reads only the core RaceSnapshot, as a WebXR board will.
import { computed, ref, watch } from 'vue';
import type { RaceSnapshot } from '@f-light/core/race/runner';
import { t } from '../i18n';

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
const big = computed(() => (props.snapshot.phase === 'countdown' ? String(props.snapshot.countdown) : showGo.value ? t.race.go : ''));
</script>

<template>
  <div v-if="snapshot.missed" class="race-missed" role="alert">{{ t.race.missed }}</div>
  <div v-if="big" class="race-count" aria-live="assertive" :class="{ go: big === t.race.go }">{{ big }}</div>
</template>

<style scoped>
.race-missed {
  position: fixed; top: 30%; left: 50%; transform: translateX(-50%); z-index: 6; pointer-events: none;
  padding: 8px 16px; border-radius: 8px; background: #b3261ecc; color: #fff; font: 600 16px/1.4 system-ui, sans-serif;
}
.race-count {
  position: fixed; inset: 0; z-index: 6; display: flex; align-items: center; justify-content: center; pointer-events: none;
  color: #fff; font: 800 min(28vw, 220px)/1 system-ui, sans-serif; text-shadow: 0 4px 24px #000c;
}
.race-count.go { color: #6be39a; }
</style>
