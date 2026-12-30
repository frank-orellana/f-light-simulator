<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { t } from '../../i18n';
import { status } from '../live';
import { placeArrow, type Box } from './arrowPlace';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/**
 * A compass arrow at the screen's edge to the start or, in a race, to the next gate (status.home*,
 * from the renderer). What lies over the view there (marked data-covers: buttons, boxes, sticks)
 * it keeps clear of. Not drawn where the 3D view marks the place plainly: free flight's start
 * within SEEN and in sight (its pillar of light, render/lightPillar.ts, fades with distance) or
 * within NEAR; a gate in sight (its neon arrow). A race has no start marker.
 */
const props = defineProps<{ race?: boolean; missed?: boolean }>();
const NEAR = 30; // m: on the start (free flight only)
const SEEN = 400; // m: farther off, the start's pillar of light is too thin and faint to find
const SIZE = 22; // px; its farthest corner is 12.6 px from its middle, so half of it and 2 clears it at any turn
const COVERS_MS = 500; // how often to look where the covers are: they seldom move

const area = ref<HTMLElement>();
const room = shallowRef({ width: 0, height: 0, covers: [] as Box[] });
function measure() {
  const el = area.value!, box = el.getBoundingClientRect();
  const k = el.offsetWidth / box.width || 1; // the goggles draw the page scaled
  const covers = [...document.querySelectorAll('[data-covers]')].map((c) => c.getBoundingClientRect()).filter((r) => r.width)
    .map((r) => ({ left: (r.left - box.left) * k, top: (r.top - box.top) * k, right: (r.right - box.left) * k, bottom: (r.bottom - box.top) * k }));
  room.value = { width: el.offsetWidth, height: el.offsetHeight, covers };
}
let timer = 0;
onMounted(() => {
  measure();
  timer = window.setInterval(measure, COVERS_MS);
});
onBeforeUnmount(() => clearInterval(timer));

const at = computed(() => {
  const { homeX, homeY, homeAhead, homeBearing, homeDistance } = status;
  const { width, height, covers } = room.value;
  if (!width || (!props.race && homeDistance < NEAR)) return undefined;
  if (homeAhead && Math.abs(homeX) <= 1 && Math.abs(homeY) <= 1 && (props.race || homeDistance < SEEN)) return undefined;
  return placeArrow(homeBearing, width, height, covers, SIZE / 2 + 2);
});
</script>

<template>
  <div ref="area" class="area">
    <div
      v-if="at" class="home" :class="{ race, missed }" role="img"
      :aria-label="race ? t.race.nextGate : t.osd.items.homeArrow"
      :style="{ left: `${at.x}px`, top: `${at.y}px`, transform: `translate(-50%, -50%) rotate(${at.angle}deg)` }"
    >
      <svg viewBox="0 0 24 24" :width="SIZE" :height="SIZE" aria-hidden="true">
        <path d="M23 12L1 19.5 6.5 12 1 4.5z" />
      </svg>
    </div>
  </div>
</template>

<style scoped>
.area { position: absolute; inset: 0; pointer-events: none; }
.home { position: absolute; pointer-events: none; line-height: 0; }
/* Small and see-through: a hint at the edge, not something to look at. */
.home { opacity: 0.75; }
.home.race { opacity: 0.88; }
svg { fill: #ffd34d; stroke: #000; stroke-width: 1; stroke-linejoin: round; }
.race svg { fill: #ff8a3d; stroke-width: 1.2; filter: drop-shadow(0 0 4px #ff8a3d99); }
.race.missed svg { fill: #ff5c5c; filter: drop-shadow(0 0 5px #ff5c5caa); }
</style>
