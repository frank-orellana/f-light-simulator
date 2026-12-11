<script setup lang="ts">
import { t } from '../i18n';
import { raw } from './live';

/** axes: the controller's axis count; the raw channels after these are buttons. */
defineProps<{ axes: number }>();
</script>

<template>
  <p class="muted">{{ t.setupScreen.rawNote }}</p>
  <div class="raw">
    <div v-for="(value, i) in raw" :key="i" :class="{ on: value }">
      {{ i < axes ? t.inputNames.axis(i + 1) : t.inputNames.button(i - axes + 1) }}: {{ value.toFixed(2) }}
    </div>
  </div>
</template>

<style scoped>
.muted { color: #a9bac9; font-size: 12px; }
.raw { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 4px; font: 12px ui-monospace, monospace; }
.raw div { padding: 5px 8px; border-radius: 6px; background: #17222e; color: #a9bac9; }
.raw .on { color: #3ecf8e; }
</style>
