<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import { status } from '../live';

const text = computed(() => (status.fps > 0
  ? t.osd.fps(status.fps.toFixed(0), (1000 / status.fps).toFixed(1))
  : ''));
</script>

<template>
  <div class="perf">{{ text }}</div>
</template>

<style scoped>
.perf { font-variant-numeric: tabular-nums; }
</style>
