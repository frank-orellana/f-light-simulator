<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import { status } from '../live';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/**
 * Where the start (free flight) or next gate (race) is (status.home*, from the renderer):
 * - Free flight: a yellow ring on the start while in sight, otherwise a compass arrow at the
 *   screen's edge (hidden within 30 m of the start).
 * - Race: no start marker and no ring over an in-sight gate (the 3D neon arrow marks it); only
 *   the screen-edge compass arrow when the next gate is off-screen so lost pilots find it fast.
 */
const props = defineProps<{ race?: boolean; missed?: boolean }>();
const EDGE = 0.9; // how far out the arrow sits, as a share of the half screen
const NEAR = 30; // m: on the start (free flight only)
const at = computed(() => {
  const { homeX, homeY, homeAhead, homeBearing, homeDistance } = status;
  if (!props.race && homeDistance < NEAR) return undefined;
  const inSight = homeAhead && Math.abs(homeX) <= 1 && Math.abs(homeY) <= 1;
  if (inSight) return props.race ? undefined : { inSight: true, x: homeX, y: homeY, angle: 0 };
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
    v-if="at" class="home" :class="{ ring: at.inSight, race, missed }" role="img"
    :aria-label="race ? t.race.nextGate : t.osd.items.homeArrow"
    :style="{ left: `${50 + at.x * 50}%`, top: `${50 - at.y * 50}%`, transform: `translate(-50%, -50%) rotate(${at.angle}deg)` }"
  >
    <svg v-if="!at.inSight" viewBox="0 0 24 24" :width="race ? 22 : 18" :height="race ? 22 : 18" aria-hidden="true">
      <path d="M5 4l15 8-15 8z" />
    </svg>
  </div>
</template>

<style scoped>
.home { position: absolute; pointer-events: none; line-height: 0; }
/* Small and see-through: a hint at the edge, not something to look at. */
.home { opacity: 0.55; }
.home.race { opacity: 0.88; }
svg { fill: #ffd34d; stroke: #000; stroke-width: 1; stroke-linejoin: round; }
.race svg { fill: #ff8a3d; stroke-width: 1.2; filter: drop-shadow(0 0 4px #ff8a3d99); }
.race.missed svg { fill: #ff5c5c; filter: drop-shadow(0 0 5px #ff5c5caa); }
.ring { width: 16px; height: 16px; border: 2px solid #ffd34d; border-radius: 50%; box-shadow: 0 0 2px #000; }
</style>
