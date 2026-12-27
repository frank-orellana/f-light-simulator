<script setup lang="ts">
// A small moving picture of what an air show asks for: a loop from the side, a roll from behind, a steep turn from above,
// a low pass through the gate, a landing in the circle. The airplane is a layer of its own, moved
// by transforms alone, so the page repaints nothing for it.
defineProps<{ figure: 'loop' | 'roll' | 'turnLeft' | 'turnRight' | 'pass' | 'land' }>();
</script>

<template>
  <span class="guide" :class="figure" aria-hidden="true">
    <svg viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path v-if="figure !== 'turnLeft' && figure !== 'turnRight'" class="ground" d="M3 60H61" />
      <path v-if="figure === 'loop'" class="way" d="M4 52H32A22 22 0 1 0 28 51.6M56 48L61 52L56 56M44 52H60" />
      <path v-else-if="figure === 'roll'" class="way" d="M14 46A24 24 0 1 1 50 46M56 42L50 46L48 39" />
      <circle v-else-if="figure === 'turnLeft' || figure === 'turnRight'" class="way" cx="32" cy="32" r="22" />
      <path v-else-if="figure === 'pass'" class="gate" d="M20 60V26H44V60" />
      <template v-else><ellipse class="zone" cx="40" cy="58" rx="20" ry="4" /><path class="way" d="M4 24L36 54" /></template>
    </svg>
    <svg class="plane" viewBox="0 0 64 64">
      <!-- From behind, for the roll; from above, nose up the page, for the turns; from the side, nose to the right, for the others. -->
      <g v-if="figure === 'roll'"><rect x="14" y="30.5" width="36" height="3" rx="1.5" /><circle cx="32" cy="32" r="4.5" /><rect x="31" y="19" width="2" height="12" /></g>
      <path v-else-if="figure === 'turnLeft'" d="M53 24Q54 22 55 24L55.5 29L63 32V34L55.5 33.5L55 39L57.5 41V42H50.5V41L53 39L52.5 33.5L45 34V32L52.5 29Z" />
      <path v-else-if="figure === 'turnRight'" d="M9 24Q10 22 11 24L11.5 29L19 32V34L11.5 33.5L11 39L13.5 41V42H6.5V41L9 39L8.5 33.5L1 34V32L8.5 29Z" />
      <path v-else-if="figure === 'loop'" d="M21 49L23 49L26 51L40 51Q43 52 40 53.5L24 53.5Z" />
      <path v-else d="M20 26L23 26L27 30L43 30Q48 32 43 34.5L24 34.5Z" />
    </svg>
  </span>
</template>

<style scoped>
.guide { position: relative; flex: none; width: 64px; height: 64px; overflow: hidden; }
.guide svg { position: absolute; inset: 0; width: 64px; height: 64px; }
.ground { stroke: #4b6072; stroke-width: 2; }
.way { stroke: #6fd0ff; stroke-width: 2; stroke-dasharray: 3 4; }
.gate { stroke: #ff8a3d; stroke-width: 3; }
.zone { stroke: #3fd17a; stroke-width: 2.5; }
.plane { fill: #fff; will-change: transform; }
.loop .plane { transform-origin: 32px 30px; animation: loop 3.2s ease-in-out infinite; }
.roll .plane { transform-origin: 32px 32px; animation: roll 2.6s ease-in-out infinite; }
.turnLeft .plane, .turnRight .plane { transform-origin: 32px 32px; animation: turn 4s linear infinite; }
.turnLeft .plane { animation-direction: reverse; }
.pass .plane { animation: pass 2.6s linear infinite; }
.land .plane { animation: land 3.2s ease-out infinite; }
@keyframes loop { 0%, 8% { transform: rotate(0); } 92%, 100% { transform: rotate(-360deg); } }
@keyframes roll { 0%, 15% { transform: rotate(0); } 85%, 100% { transform: rotate(360deg); } }
@keyframes turn { to { transform: rotate(360deg); } }
@keyframes pass { from { transform: translate(-56px, 14px); } to { transform: translate(56px, 14px); } }
@keyframes land {
  0% { transform: translate(-40px, -14px) rotate(20deg); }
  60% { transform: translate(-2px, 22px) rotate(0); }
  90%, 100% { transform: translate(12px, 22px); }
}
@media (prefers-reduced-motion: reduce) {
  .guide .plane { animation: none; }
  .pass .plane { transform: translate(0, 14px); }
  .land .plane { transform: translate(8px, 22px); }
}
</style>
