<script setup lang="ts">
// Asks a player in the EU or the UK whether usage reports may go (app/useUsageReports.ts). A bar, not a dialog: it takes
// no focus by itself and nothing waits for it. A controller reaches it from the start menu (StartMenu.vue, navigate).
import { ref } from 'vue';
import { t } from '../i18n';

const emit = defineEmits<{ choose: [share: boolean] }>();
const root = ref<HTMLElement>();
defineExpose({ root });
</script>

<template>
  <section ref="root" class="calibrate-prompt usage-bar" :aria-label="t.shareUsage">
    <span role="status">{{ t.usageAsk.question }}</span>
    <span class="answers">
      <button @click="emit('choose', true)">{{ t.usageAsk.share }}</button>
      <button @click="emit('choose', false)">{{ t.usageAsk.no }}</button>
    </span>
  </section>
</template>

<style scoped>
/* Not see-through: it lies over the menu's own words. */
.usage-bar { background: #0b1219; box-shadow: 0 0 0 1px #2a3a4a; }
/* Both answers the same size and look: neither is the easier one. */
.answers { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.usage-bar button { min-height: 44px; white-space: nowrap; }
.usage-bar button:hover { background: #22303f; }
.usage-bar button:focus { outline: 3px solid #ffd166; outline-offset: 2px; }
/* In flight with the on-screen sticks: between them, or above them where they fill the width. Each is as wide as it is high. */
.by-sticks { max-width: calc(100% - 2 * var(--sticks-space, 0px) - 24px); padding: 8px 12px; }
.by-sticks > [role=status] { text-align: center; }
@media (orientation: portrait) {
  .by-sticks { max-width: calc(100% - 32px); bottom: calc(var(--sticks-space, 0px) + 8px); }
}
</style>
