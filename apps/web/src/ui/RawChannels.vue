<script setup lang="ts">
import { t } from '../i18n';
import { raw } from './live';
</script>

<template>
  <details v-if="raw.length" class="raw">
    <summary>{{ t.rawChannels }}</summary>
    <div v-for="(value, i) in raw" :key="i">{{ i }}: {{ value.toFixed(3) }}</div>
  </details>
</template>

<style scoped>
.raw { margin-top: 10px; font: 12px/1.6 ui-monospace, monospace; }
.raw summary { font: 13px system-ui, sans-serif; cursor: pointer; }
</style>
