<script setup lang="ts">
// The goggles' view is on in the settings and waits for something: a bell at the top right that says what.
import { ref } from 'vue';
import { t } from '../i18n';

/** What it waits for. */
export type GogglesNeed = 'controller' | 'landscape' | 'fullscreen';
defineProps<{ need: GogglesNeed }>();
const emit = defineEmits<{ full: []; off: [] }>();
const open = ref(false);
</script>

<template>
  <div class="bell" data-covers>
    <button class="ring" :aria-expanded="open" :aria-label="t.goggles.bell" :title="t.goggles.bell" @click="open = !open">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21.5h4M12 5V3" /></svg>
    </button>
    <div v-if="open" class="note" role="status">
      <p>{{ t.goggles.needs[need] }}</p>
      <button v-if="need !== 'controller'" @click="open = false; emit('full')">{{ t.goggles.full }}</button>
      <button @click="emit('off')">{{ t.goggles.off }}</button>
    </div>
  </div>
</template>

<style scoped>
.bell {
  position: fixed; z-index: 7; display: flex; flex-direction: column; align-items: flex-end; gap: 6px;
  top: max(8px, env(safe-area-inset-top)); right: calc(max(8px, env(safe-area-inset-right)) + 80px); color: #eef3f7; font: 14px/1.4 system-ui, sans-serif;
}
button { font: inherit; color: inherit; cursor: pointer; border: 1px solid #2c3d4e; border-radius: 8px; background: #17222e; min-height: 40px; padding: 0 12px; }
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
.ring { display: grid; place-items: center; width: 34px; min-height: 34px; height: 34px; padding: 0; border: 0; background: #0009; color: #ffc861; }
svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.note { width: min(280px, calc(100vw - 24px)); box-sizing: border-box; padding: 10px 12px; border-radius: 10px; background: #0d141cf2; border: 1px solid #2c3d4e; }
.note p { margin: 0 0 8px; }
.note button + button { margin-left: 8px; }
@media (max-width: 500px) { /* the quick buttons reach that far */
  .bell { right: max(8px, env(safe-area-inset-right)); top: calc(max(8px, env(safe-area-inset-top)) + 80px); }
}
</style>
