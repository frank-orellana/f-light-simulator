<script setup lang="ts">
import { computed } from 'vue';
import { inUnits, osdClock } from '@f-light/core/instruments';
import type { OsdSettings } from '@f-light/core/settings';
import { t } from '../../i18n';
import { controls, status } from '../live';
import FlapsGauge from './FlapsGauge.vue';

const props = defineProps<{ osd: OsdSettings }>();
const convert = computed(() => inUnits(props.osd.units));
const height = computed(() => convert.value.height(status.height));
const speed = computed(() => convert.value.speed(status.speed));
const distance = computed(() => convert.value.distance(status.distance));
</script>

<template>
  <dl>
    <template v-if="osd.flightData.height">
      <dt>{{ t.osd.fields.height }}</dt><dd>{{ height.value.toFixed(0) }} <small>{{ height.unit }}</small></dd>
    </template>
    <template v-if="osd.flightData.speed">
      <dt>{{ t.osd.fields.speed }}</dt><dd>{{ speed.value.toFixed(0) }} <small>{{ speed.unit }}</small></dd>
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
    <template v-if="osd.flightData.battery && status.volts">
      <!-- Orange under a fifth of the charge left. -->
      <dt>{{ t.osd.fields.battery }}</dt>
      <dd :class="{ outside: status.charge < 0.2 }">{{ status.volts.toFixed(1) }} <small>V</small> · {{ (status.charge * 100).toFixed(0) }} <small>%</small></dd>
    </template>
    <template v-if="osd.flightData.battery && status.fuel >= 0">
      <!-- An engine's fuel, in the battery's place (the realistic setting): orange under a fifth. -->
      <dt>{{ t.osd.fields.fuel }}</dt>
      <dd :class="{ outside: status.fuel < 0.2 }">{{ (status.fuel * 100).toFixed(0) }} <small>%</small></dd>
    </template>
    <template v-if="osd.flightData.current && status.volts">
      <dt>{{ t.osd.fields.current }}</dt><dd>{{ status.amps.toFixed(1) }} <small>A</small></dd>
    </template>
    <template v-if="osd.flightData.rpm && status.power">
      <dt>{{ t.osd.fields.rpm }}</dt><dd>{{ status.rpm.toFixed(0) }} <small>{{ t.osd.rpmUnit }}</small></dd>
    </template>
    <template v-if="osd.flightData.timer">
      <dt>{{ t.osd.fields.timer }}</dt><dd>{{ osdClock(status.flyTime) }}</dd>
    </template>
    <template v-if="status.rotorRpm">
      <!-- Orange outside the rotor's limits. -->
      <dt>{{ t.osd.rotor }}</dt>
      <dd :class="{ outside: status.rotorWarning === 'lowRpm' || status.rotorWarning === 'highRpm' }">{{ (status.rotorRpm * 100).toFixed(0) }} <small>%</small></dd>
    </template>
    <template v-if="status.flapMax">
      <dt>{{ t.osd.flaps }}</dt><dd class="flaps"><FlapsGauge />{{ (status.flap * 180 / Math.PI).toFixed(0) }}°</dd>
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
