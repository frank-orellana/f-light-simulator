<script setup lang="ts">
import { computed } from 'vue';
import { inUnits } from '@f-light/core/instruments';
import type { OsdSettings } from '@f-light/core/settings';
import { t } from '../../i18n';
import { FRAME_RATE } from '../../platform/devFeatures';
import { status } from '../live';

const props = defineProps<{ osd: OsdSettings }>();
const devSpeed = computed(() => inUnits(props.osd.units).speed(status.devSpeed));
const ms = (v: number) => v.toFixed(1);
/**
 * Dev builds and previews with the frame rate: what a frame costs, the speed measured from ground covered in browser time,
 * the sim's rate (dev/speedCheck.ts), and in the Android app how hot the phone is. A release shows the frame rate alone.
 */
const details = computed(() => {
  if (!FRAME_RATE || !status.devSimRate) return [];
  const { battery, near } = status.heat, { cpu, sim, scenery, gpu, draws, triangles } = status.devCost, name = t.osd.dev;
  return [
    [name.cpu, ms(cpu), 'ms'], [name.sim, ms(sim), 'ms'], [name.scenery, ms(scenery), 'ms'], [name.gpu, gpu ? ms(gpu) : '–', 'ms'],
    [name.draws, String(draws), ''], [name.triangles, (triangles / 1000).toFixed(0), 'k'],
    [name.speed, devSpeed.value.value.toFixed(0), devSpeed.value.unit], [name.simRate, status.devSimRate.toFixed(2), '×'],
    ...(battery === undefined ? [] : [[name.battery, battery.toFixed(1), '°C']]), ...(near === undefined ? [] : [[name.heat, (near * 100).toFixed(0), '%']]),
  ];
});
</script>

<template>
  <dl>
    <dt class="fps">{{ status.fps > 0 ? status.fps.toFixed(0) : '–' }} <small>{{ t.osd.fps }}</small></dt>
    <dd>{{ status.fps > 0 ? ms(1000 / status.fps) : '–' }}</dd><dd class="unit">ms</dd>
    <template v-for="[name, value, unit] in details" :key="name">
      <dt>{{ name }}</dt><dd>{{ value }}</dd><dd class="unit">{{ unit }}</dd>
    </template>
  </dl>
</template>

<style scoped>
/* Columns of a fixed width, so the box keeps its size as the numbers change. */
dl { display: grid; grid-template-columns: minmax(8ch, auto) 5ch 4ch; gap: 0 4px; align-items: baseline; margin: 0; font-variant-numeric: tabular-nums; white-space: nowrap; }
dt { color: #bcd; }
dd { margin: 0; text-align: right; font-weight: 600; }
.fps { color: inherit; font-weight: 600; }
small, .unit { color: #bcd; font-weight: 400; font-size: smaller; text-align: left; }
</style>
