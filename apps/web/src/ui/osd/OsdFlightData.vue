<script setup lang="ts">
import { computed } from 'vue';
import type { OsdSettings } from '@f-light/core/settings';
import { controls, status } from '../live';
import FlapsGauge from './FlapsGauge.vue';
import FlapsLever from './FlapsLever.vue';
import { flightRows, sameRows, type FlightRow } from './flightRows';

defineOptions({ live: true }); // follows the flight, as it should (dev/renderGuard.ts)

/** lever: buttons for the flaps in place of their readout; noFlaps: they show elsewhere. */
const props = defineProps<{ osd: OsdSettings; lever?: boolean; noFlaps?: boolean }>();
defineEmits<{ flaps: [step: 1 | -1] }>();
// The values move every frame, the text seldom: the same rows as before, and nothing is rendered.
const rows = computed<FlightRow[]>((before) => {
  const now = flightRows(props.osd, status, controls).filter((row) => !(row.flaps && (props.lever || props.noFlaps)));
  return before && sameRows(before, now) ? before : now;
});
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
  <FlapsLever v-if="lever" class="lever" @step="$emit('flaps', $event)" />
</template>

<style scoped>
dl { display: grid; grid-template-columns: auto auto; gap: 2px 12px; margin: 0; }
dt { color: #bcd; }
dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
/* Room for two digits, so the box keeps its size. */
.flaps { display: flex; align-items: center; justify-content: space-between; gap: 2px; min-width: 88px; }
.lever { margin-top: 4px; }
small { color: #bcd; font-weight: 400; }
.outside, .outside small { color: #ffb347; }
</style>
