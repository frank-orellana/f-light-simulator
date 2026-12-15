<script setup lang="ts">
import { computed } from 'vue';
import { inUnits } from '@f-light/core/instruments';
import type { OsdSettings } from '@f-light/core/settings';
import { t } from '../../i18n';
import { status } from '../live';

const props = defineProps<{ osd: OsdSettings }>();
/** Dev only: the speed measured from ground covered in browser time, and the sim's rate (dev/speedCheck.ts). */
const dev = import.meta.env.DEV;
const devSpeed = computed(() => inUnits(props.osd.units).speed(status.devSpeed));
const devCost = computed(() => {
  const { cpu, sim, scenery, gpu, draws, triangles } = status.devCost;
  return t.osd.devCost({
    cpu: cpu.toFixed(1), sim: sim.toFixed(1), scenery: scenery.toFixed(1), gpu: gpu ? gpu.toFixed(1) : '–',
    draws: String(draws), triangles: (triangles / 1000).toFixed(0),
  });
});
const text = computed(() => (status.fps > 0
  ? t.osd.fps(status.fps.toFixed(0), (1000 / status.fps).toFixed(1))
  : ''));
</script>

<template>
  <div class="perf">
    {{ text }}
    <div v-if="dev && status.devCost.cpu">{{ devCost }}</div>
    <div v-if="dev && status.devSimRate">
      {{ t.osd.devSpeed }} {{ devSpeed.value.toFixed(0) }} {{ devSpeed.unit }} · {{ t.osd.devSimRate(status.devSimRate.toFixed(2)) }}
    </div>
  </div>
</template>

<style scoped>
.perf { font-variant-numeric: tabular-nums; }
</style>
