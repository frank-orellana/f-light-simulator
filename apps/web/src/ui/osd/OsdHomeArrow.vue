<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import { status } from '../live';

/**
 * Where the start is (status.home*, from the renderer): a ring on it while it is in sight;
 * otherwise an arrow at the screen's edge, turned by its level bearing like a compass: up
 * is ahead, down behind, whatever the camera's pitch (a cockpit looks a little down).
 * Nothing while the aircraft is on the start.
 */
const EDGE = 0.9; // how far out the arrow sits, as a share of the half screen
const NEAR = 30; // m: on the start
const at = computed(() => {
  const { homeX, homeY, homeAhead, homeBearing, homeDistance } = status;
  if (homeDistance < NEAR) return undefined;
  if (homeAhead && Math.abs(homeX) <= 1 && Math.abs(homeY) <= 1) return { inSight: true, x: homeX, y: homeY, angle: 0 };
  let x = Math.sin(homeBearing), y = Math.cos(homeBearing);
  const s = EDGE / Math.max(Math.abs(x), Math.abs(y));
  x *= s;
  y *= s;
  // On screen, x runs right and y down; a unit of x is wider than one of y on a wide screen.
  const angle = Math.atan2(-y * window.innerHeight, x * window.innerWidth) * 180 / Math.PI;
  return { inSight: false, x, y, angle };
});
</script>

<template>
  <div
    v-if="at" class="home" :class="{ ring: at.inSight }" role="img" :aria-label="t.osd.items.homeArrow"
    :style="{ left: `${50 + at.x * 50}%`, top: `${50 - at.y * 50}%`, transform: `translate(-50%, -50%) rotate(${at.angle}deg)` }"
  >
    <svg v-if="!at.inSight" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M5 4l15 8-15 8z" />
    </svg>
  </div>
</template>

<style scoped>
.home { position: absolute; pointer-events: none; line-height: 0; }
/* Small and see-through: a hint at the edge, not something to look at. */
.home { opacity: 0.55; }
svg { fill: #ffd34d; stroke: #000; stroke-width: 1; stroke-linejoin: round; }
.ring { width: 16px; height: 16px; border: 2px solid #ffd34d; border-radius: 50%; box-shadow: 0 0 2px #000; }
</style>
