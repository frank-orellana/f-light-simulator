<script setup lang="ts">
import { t } from '../i18n';
import { status } from './live';
</script>

<template>
  <div>{{ t.flightData(status.height.toFixed(1), status.speed.toFixed(1)) }}</div>
  <div v-if="status.crashed" class="crash">{{ t.crashed }}</div>
</template>
