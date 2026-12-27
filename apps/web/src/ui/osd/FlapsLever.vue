<script setup lang="ts">
// The flaps with a button to raise and one to lower them, for players on the screen's own sticks
// (touch has no keys for it): the last row of the flight data, or on its own where that is hidden.
import { computed } from 'vue';
import { FLAP_NOTCHES } from '../../input/keyboard';
import { t } from '../../i18n';
import { controls, status } from '../live';
import FlapsGauge from './FlapsGauge.vue';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

defineEmits<{ step: [step: 1 | -1] }>();
const notch = computed(() => Math.round((controls.aux?.flaps ?? 0) * FLAP_NOTCHES));
</script>

<template>
  <div class="flaps-lever" role="group" :aria-label="t.auxControls.flaps">
    <button type="button" :title="t.keyActions.flapsUp" :aria-label="t.keyActions.flapsUp" :disabled="notch <= 0" @click="$emit('step', -1)">▲</button>
    <span class="now"><span>{{ t.osd.flaps }} {{ (status.flap * 180 / Math.PI).toFixed(0) }}°</span><FlapsGauge /></span>
    <button type="button" :title="t.keyActions.flapsDown" :aria-label="t.keyActions.flapsDown" :disabled="notch >= FLAP_NOTCHES" @click="$emit('step', 1)">▼</button>
  </div>
</template>

<style scoped>
.flaps-lever { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.now { display: flex; flex-direction: column; align-items: center; min-width: 62px; font-weight: 600; font-variant-numeric: tabular-nums; }
/* A phone in landscape: a column above the right stick, beside a lesson's card, a little smaller to hide less of the view. */
@media (orientation: landscape) and (max-height: 500px) {
  .flaps-lever { flex-direction: column; gap: 2px; }
  .flaps-lever button { width: 40px; height: 33px; }
}
button {
  pointer-events: auto; touch-action: manipulation; cursor: pointer; width: 44px; height: 40px; padding: 0;
  font: inherit; font-weight: 600; color: #fff; background: #17222ecc; border: 1px solid #3d5266; border-radius: 8px;
}
/* In a browser that keeps its bars, a row: a column reached into the right stick. */
@media (orientation: landscape) and (max-height: 340px) {
  .flaps-lever { flex-direction: row; gap: 8px; }
  .flaps-lever .now { flex-direction: row; gap: 6px; }
  .flaps-lever button { height: 30px; }
}
button:disabled { opacity: 0.4; cursor: default; }
</style>
