<script setup lang="ts">
import { computed } from 'vue';
import type { OsdSettings } from '@f-light/core/settings';
import { controls, status } from '../live';
import FlapsGauge from './FlapsGauge.vue';
import { flightRows } from './flightRows';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{ osd: OsdSettings }>();
const rows = computed(() => flightRows(props.osd, status, controls));
</script>

<template>
  <dl>
    <template v-for="row in rows" :key="row.label">
      <dt>{{ row.label }}</dt>
      <dd :class="{ outside: row.warn, flaps: row.flaps }">
        <FlapsGauge v-if="row.flaps" />
        <template v-for="(part, i) in row.parts" :key="i">{{ i ? ' ' : '' }}{{ part.text }}<template v-if="part.unit">{{ ' ' }}<small>{{ part.unit }}</small></template></template>
      </dd>
    </template>
  </dl>
</template>

<style scoped>
dl { display: grid; grid-template-columns: auto auto; gap: 2px 12px; margin: 0; }
dt { color: #bcd; }
dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
/* Room for two digits, so the box keeps its size. */
.flaps { display: flex; align-items: center; justify-content: space-between; gap: 2px; min-width: 88px; }
small { color: #bcd; font-weight: 400; }
.outside, .outside small { color: #ffb347; }
</style>
