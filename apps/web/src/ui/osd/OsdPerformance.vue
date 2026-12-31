<script setup lang="ts">
import { computed } from 'vue';
import { inUnits } from '@f-light/core/instruments';
import { localToGeo } from '@f-light/core/map';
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
/** Where the aircraft is, to copy into a bug report: latitude and longitude on a real place, and metres from the map's origin. */
const where = computed(() => {
  const at = status.devAt;
  if (!FRAME_RATE || !at) return '';
  const { x, y, z, origin } = at, name = t.osd.dev, m = (v: number) => String(Math.round(v)), xz = name.xz(m(x), m(z));
  if (!origin) return `${xz}\n${name.y(m(y))}`;
  return `${localToGeo(origin, x, z).map((v) => v.toFixed(5)).join(', ')}\n${xz}\n${name.asl(m(origin.elevation + y))}`;
});
</script>

<template>
  <dl>
    <dt class="fps">{{ status.fps > 0 ? status.fps.toFixed(0) : '–' }} <small>{{ t.osd.fps }}</small></dt>
    <dd>{{ status.fps > 0 ? ms(1000 / status.fps) : '–' }}</dd><dd class="unit">ms</dd>
    <template v-for="[name, value, unit] in details" :key="name">
      <dt>{{ name }}</dt><dd>{{ value }}</dd><dd class="unit">{{ unit }}</dd>
    </template>
    <dd v-if="where" class="where">{{ where }}</dd>
  </dl>
</template>

<style scoped>
/* Columns of a fixed width, so the box keeps its size as the numbers change. */
dl { display: grid; grid-template-columns: minmax(8ch, auto) 5ch 4ch; gap: 0 4px; align-items: baseline; margin: 0; font-size: 0.75em; font-variant-numeric: tabular-nums; white-space: nowrap; }
dt { color: #bcd; }
dd { margin: 0; text-align: right; font-weight: 600; }
.fps, .fps + dd, .fps + dd + dd { font-size: calc(1em / 0.75); }
.fps { color: inherit; font-weight: 600; }
/* A tap selects the whole position, to copy it. */
.where { grid-column: 1 / -1; text-align: left; white-space: pre; pointer-events: auto; user-select: all; }
small, .unit { color: #bcd; font-weight: 400; font-size: smaller; text-align: left; }
</style>
