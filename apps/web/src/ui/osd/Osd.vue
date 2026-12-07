<script setup lang="ts">
import type { Component } from 'vue';
import { OSD_ITEMS, type OsdItem, type OsdSettings } from '@f-light/core/settings';
import { t } from '../../i18n';
import { status } from '../live';
import { placementOf, placementStyle, useOrientation } from './layout';
import OsdAttitude from './OsdAttitude.vue';
import OsdFlightData from './OsdFlightData.vue';
import OsdPerformance from './OsdPerformance.vue';
import OsdSticks from './OsdSticks.vue';

defineProps<{ osd: OsdSettings }>();

const ELEMENTS: Record<OsdItem, Component> = {
  flightData: OsdFlightData, attitude: OsdAttitude, sticks: OsdSticks, performance: OsdPerformance,
};
const orientation = useOrientation();
</script>

<template>
  <div class="osd" :style="{ '--osd-bg': `rgba(0, 0, 0, ${osd.opacity})` }">
    <template v-for="item in OSD_ITEMS" :key="item">
      <div v-if="osd.show[item]" class="item" :style="placementStyle(placementOf(osd, orientation, item))">
        <component :is="ELEMENTS[item]" :osd="osd" />
      </div>
    </template>
    <div v-if="status.crashed" class="crash" role="alert">{{ t.crashed }}</div>
  </div>
</template>

<style scoped>
.osd {
  position: fixed; pointer-events: none; z-index: 1;
  top: max(8px, env(safe-area-inset-top)); bottom: max(8px, env(safe-area-inset-bottom));
  left: max(8px, env(safe-area-inset-left)); right: max(8px, env(safe-area-inset-right));
  color: #fff; font: 13px/1.4 system-ui, sans-serif;
  text-shadow: 0 1px 2px #000; /* readable with a clear background */
}
/* max-content: near the right edge an absolutely placed box would otherwise wrap its text. */
.item { position: absolute; width: max-content; padding: 6px 8px; border-radius: 8px; background: var(--osd-bg); }
.crash {
  position: absolute; left: 50%; top: 40%; transform: translate(-50%, -50%);
  padding: 8px 14px; border-radius: 8px; background: #000a; color: #ff8080;
  font-weight: 700; font-size: 16px;
}
</style>
