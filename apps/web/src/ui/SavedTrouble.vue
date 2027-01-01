<script setup lang="ts">
// Says once that something saved on this device was broken, or that nothing can be saved (platform/savedTrouble.ts). An app of
// its own, as the bug report is: it is there whatever became of the game's.
import { onUnmounted, watch } from 'vue';
import { t } from '../i18n';
import { savedTrouble } from '../platform/savedTrouble';

/** Long enough to read, and it goes by itself: with a controller alone nothing needs to be pressed. */
const STAYS_MS = 20_000;
let timer: ReturnType<typeof setTimeout> | undefined;
watch(savedTrouble, (trouble) => {
  clearTimeout(timer);
  if (trouble) timer = setTimeout(() => { savedTrouble.value = undefined; }, STAYS_MS);
}, { immediate: true });
onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <aside v-if="savedTrouble" class="saved-trouble" role="status">
    <span>{{ t.savedTrouble[savedTrouble] }}</span>
    <button @click="savedTrouble = undefined">{{ t.savedTrouble.close }}</button>
  </aside>
</template>

<style scoped>
.saved-trouble {
  position: fixed; z-index: 110; top: calc(56px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); box-sizing: border-box; width: min(560px, calc(100vw - 16px));
  display: flex; align-items: center; gap: 12px; padding: 10px 12px 10px 16px; font: 14px/1.4 system-ui, sans-serif; color: #eef3f7; background: #16202b; border: 1px solid #4a6076; border-radius: 10px;
  box-shadow: 0 6px 24px rgb(0 0 0 / 40%);
}
span { flex: 1; }
button { min-width: 44px; min-height: 44px; padding: 0 14px; font: inherit; font-weight: 600; color: inherit; background: #2c3d4e; border: 1px solid #4a6076; border-radius: 8px; cursor: pointer; }
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
</style>
