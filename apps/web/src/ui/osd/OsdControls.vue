<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import { controls } from '../live';

/**
 * An airplane's controls as the pilot moves them: the throttle lever, the rudder pedals, and
 * the yoke (aircraft flown from a cabin) or the stick. Roll right, nose up (pulled) and yaw
 * right are positive (input.ts).
 */
const props = defineProps<{ yoke: boolean }>();
const clamp = (v: number) => Math.max(-1, Math.min(1, v));
const roll = computed(() => clamp(controls.roll));
const pitch = computed(() => clamp(controls.pitch));
const yaw = computed(() => clamp(controls.yaw));
const throttle = computed(() => Math.max(0, Math.min(1, controls.throttle)));
// Throttle lever travel, from idle (bottom) to full (top).
const LEVER_TOP = 8, LEVER_BOTTOM = 78;
const leverY = computed(() => LEVER_BOTTOM - throttle.value * (LEVER_BOTTOM - LEVER_TOP));
/** A wheel turns about a quarter turn each way; a pulled yoke comes towards the pilot (down here). */
const yokeTransform = computed(() => `translate(90 ${38 + pitch.value * 12}) rotate(${roll.value * 90})`);
// A pushed pedal goes forward (up); the other comes back.
const PEDAL_TRAVEL = 6;
const label = computed(() => `${t.osd.fields.throttle} ${(throttle.value * 100).toFixed(0)}%`);
</script>

<template>
  <div class="controls">
    <svg viewBox="0 0 140 104" width="140" height="104" aria-hidden="true">
      <!-- Throttle lever -->
      <rect x="12" :y="LEVER_TOP" width="4" :height="LEVER_BOTTOM - LEVER_TOP" rx="2" fill="#fff4" />
      <rect x="6" :y="leverY - 4" width="16" height="8" rx="2" fill="#ffd23f" />
      <!-- Yoke or stick -->
      <g v-if="props.yoke" :transform="yokeTransform" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round">
        <path d="M-22 -10V4Q-22 10 -16 10H16Q22 10 22 4V-10" />
        <circle r="3" fill="#ffd23f" stroke="none" />
      </g>
      <g v-else>
        <rect x="62" y="10" width="56" height="56" rx="6" fill="none" stroke="#fff6" stroke-width="1.5" />
        <path d="M90 14V62M66 38H114" stroke="#fff3" stroke-width="1" />
        <circle :cx="90 + roll * 24" :cy="38 + pitch * 24" r="6" fill="#ffd23f" />
      </g>
      <!-- Rudder pedals -->
      <rect x="66" :y="84 + yaw * PEDAL_TRAVEL" width="16" height="12" rx="2" fill="#fff" />
      <rect x="98" :y="84 - yaw * PEDAL_TRAVEL" width="16" height="12" rx="2" fill="#fff" />
    </svg>
    <div class="label">{{ label }}</div>
  </div>
</template>

<style scoped>
.controls { display: flex; flex-direction: column; align-items: center; gap: 2px; }
svg { display: block; }
.label { font-variant-numeric: tabular-nums; font-weight: 600; }
</style>
