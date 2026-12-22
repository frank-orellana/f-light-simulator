<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import { controls, status } from '../live';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/**
 * An airplane's controls as the pilot moves them: the throttle lever, the rudder pedals, and
 * the yoke (aircraft flown from a cabin) or the stick. Roll right, nose up (pulled) and yaw
 * right are positive (input.ts). The elevator trim, if moved, as a mark beside the stick: down
 * for nose up, as the stick is pulled. The parking brake, when set, as a line under them.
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
const trim = computed(() => clamp(status.trim));
const trimmed = computed(() => Math.abs(trim.value) >= 0.005);
const label = computed(() => `${t.osd.fields.throttle} ${(throttle.value * 100).toFixed(0)}%`);
const trimLabel = computed(() => t.osd.trim(Math.round(trim.value * 100)));
const parked = computed(() => controls.aux?.parkingBrake === 1);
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
      <!-- Elevator trim: a scale beside the stick, its centre marked -->
      <rect x="126" y="10" width="4" height="56" rx="2" fill="#fff4" />
      <path d="M123 38H133" stroke="#fff6" stroke-width="1" />
      <path :d="`M121 ${38 + trim * 26}l6 -4v8z`" :fill="trimmed ? '#7fe0ff' : '#fff6'" />
      <!-- Rudder pedals -->
      <rect x="66" :y="84 + yaw * PEDAL_TRAVEL" width="16" height="12" rx="2" fill="#fff" />
      <rect x="98" :y="84 - yaw * PEDAL_TRAVEL" width="16" height="12" rx="2" fill="#fff" />
    </svg>
    <div class="label">{{ label }}</div>
    <div v-if="trimmed" class="label trim">{{ trimLabel }}</div>
    <div v-if="parked" class="label parked">{{ t.osd.parkingBrake }}</div>
  </div>
</template>

<style scoped>
.controls { display: flex; flex-direction: column; align-items: center; gap: 2px; }
svg { display: block; }
.label { font-variant-numeric: tabular-nums; font-weight: 600; }
.label.trim { color: #7fe0ff; font-size: 0.9em; }
.label.parked { color: #ff6b5e; font-size: 0.9em; }
</style>
