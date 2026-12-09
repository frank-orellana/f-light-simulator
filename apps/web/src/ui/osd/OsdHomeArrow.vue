<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import { status } from '../live';

/**
 * Where the start is on screen (status.home*, from the renderer): an arrow at the screen's
 * edge pointing to it while it is out of sight, a ring on it while it is in sight.
 */
const EDGE = 0.9; // how far out the arrow sits, as a share of the half screen
const at = computed(() => {
  let { homeX: x, homeY: y } = status;
  const ahead = status.homeAhead;
  if (ahead && Math.abs(x) <= 1 && Math.abs(y) <= 1) return { inSight: true, x, y, angle: 0 };
  if (!ahead && Math.hypot(x, y) < 1e-3) y = -1; // straight behind: point down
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
    class="home" :class="{ ring: at.inSight }" role="img" :aria-label="t.osd.items.homeArrow"
    :style="{ left: `${50 + at.x * 50}%`, top: `${50 - at.y * 50}%`, transform: `translate(-50%, -50%) rotate(${at.angle}deg)` }"
  >
    <svg v-if="!at.inSight" viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
      <path d="M3 8h10V3l9 9-9 9v-5H3z" />
    </svg>
  </div>
</template>

<style scoped>
.home { position: absolute; pointer-events: none; line-height: 0; }
svg { fill: #ffd34d; stroke: #000; stroke-width: 1.2; filter: drop-shadow(0 1px 2px #000); }
.ring { width: 22px; height: 22px; border: 3px solid #ffd34d; border-radius: 50%; box-shadow: 0 0 3px #000; }
</style>
