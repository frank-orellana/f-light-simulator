<script setup lang="ts">
import { computed } from 'vue';
import { inUnits } from '@f-light/core/instruments';
import type { OsdSettings } from '@f-light/core/settings';
import { t } from '../../i18n';
import { controls, status } from '../live';

const props = defineProps<{ osd: OsdSettings }>();
const convert = computed(() => inUnits(props.osd.units));
const height = computed(() => convert.value.height(status.height));
const speed = computed(() => convert.value.speed(status.speed));
const distance = computed(() => convert.value.distance(status.distance));
/** Dev only: the speed measured from ground covered in browser time (dev/speedCheck.ts). */
const dev = import.meta.env.DEV;
const devSpeed = computed(() => convert.value.speed(status.devSpeed));
</script>

<template>
  <dl>
    <template v-if="osd.flightData.height">
      <dt>{{ t.osd.fields.height }}</dt><dd>{{ height.value.toFixed(0) }} <small>{{ height.unit }}</small></dd>
    </template>
    <template v-if="osd.flightData.speed">
      <dt>{{ t.osd.fields.speed }}</dt><dd>{{ speed.value.toFixed(0) }} <small>{{ speed.unit }}</small></dd>
    </template>
    <template v-if="dev && osd.flightData.speed && status.devSimRate">
      <dt>{{ t.osd.devSpeed }}</dt>
      <dd>{{ devSpeed.value.toFixed(0) }} <small>{{ devSpeed.unit }} · {{ t.osd.devSimRate(status.devSimRate.toFixed(2)) }}</small></dd>
    </template>
    <template v-if="osd.flightData.distance">
      <!-- Orange beyond the field's perimeter. -->
      <dt>{{ t.osd.fields.distance }}</dt>
      <dd :class="{ outside: status.outside }">{{ distance.value.toFixed(0) }} <small>{{ distance.unit }}</small></dd>
    </template>
    <template v-if="osd.flightData.throttle">
      <dt>{{ t.osd.fields.throttle }}</dt><dd>{{ (controls.throttle * 100).toFixed(0) }} <small>%</small></dd>
    </template>
    <template v-if="osd.flightData.mode && status.assist">
      <dt>{{ t.osd.fields.mode }}</dt><dd>{{ status.assistBySwitch ? t.osd.bySwitch(t.assists[status.assist].name) : t.assists[status.assist].name }}</dd>
    </template>
    <template v-if="status.rotorRpm">
      <!-- Orange outside the rotor's limits. -->
      <dt>{{ t.osd.rotor }}</dt>
      <dd :class="{ outside: status.rotorWarning === 'lowRpm' || status.rotorWarning === 'highRpm' }">{{ (status.rotorRpm * 100).toFixed(0) }} <small>%</small></dd>
    </template>
    <template v-if="controls.aux?.flaps">
      <dt>{{ t.osd.flaps }}</dt><dd>{{ (controls.aux.flaps * 100).toFixed(0) }} <small>%</small></dd>
    </template>
  </dl>
</template>

<style scoped>
dl { display: grid; grid-template-columns: auto auto; gap: 2px 12px; margin: 0; }
dt { color: #bcd; }
dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
small { color: #bcd; font-weight: 400; }
.outside, .outside small { color: #ffb347; }
</style>
