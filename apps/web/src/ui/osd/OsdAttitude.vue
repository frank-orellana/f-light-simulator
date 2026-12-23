<script setup lang="ts">
import { computed } from 'vue';
import { attitude } from '@f-light/core/instruments';
import { t } from '../../i18n';
import { status } from '../live';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const PX_PER_DEG = 1.6; // pitch ladder spacing: 10° = 16 units of the 120-unit dial
const a = computed(() => attitude(status.orientation));
const heading = computed(() => String(Math.round(a.value.heading) % 360).padStart(3, '0'));
const ladder = [-20, -10, 10, 20];
</script>

<template>
  <div class="attitude">
    <svg viewBox="-60 -60 120 120" width="120" height="120" aria-hidden="true">
      <clipPath id="osd-dial"><circle r="56" /></clipPath>
      <g clip-path="url(#osd-dial)">
        <!-- Horizon moves opposite to the aircraft: down when the nose is up. -->
        <g :transform="`rotate(${-a.roll}) translate(0 ${a.pitch * PX_PER_DEG})`">
          <rect x="-200" y="-400" width="400" height="400" fill="#3b7dd8" />
          <rect x="-200" y="0" width="400" height="400" fill="#8a5a2b" />
          <line x1="-200" x2="200" stroke="#fff" stroke-width="1.5" />
          <g v-for="p in ladder" :key="p" stroke="#fff" stroke-width="1">
            <line :x1="-Math.abs(p)" :x2="Math.abs(p)" :y1="-p * PX_PER_DEG" :y2="-p * PX_PER_DEG" />
          </g>
        </g>
      </g>
      <circle r="56" fill="none" stroke="#fff6" stroke-width="2" />
      <!-- Fixed aircraft symbol. -->
      <path d="M-30 0H-10L-5 6M30 0H10L5 6" fill="none" stroke="#ffd23f" stroke-width="3" stroke-linecap="round" />
      <circle r="2" fill="#ffd23f" />
    </svg>
    <div class="heading">{{ t.osd.heading(heading) }}</div>
  </div>
</template>

<style scoped>
.attitude { display: flex; flex-direction: column; align-items: center; gap: 2px; }
svg { display: block; }
.heading { font-variant-numeric: tabular-nums; font-weight: 600; }
</style>
