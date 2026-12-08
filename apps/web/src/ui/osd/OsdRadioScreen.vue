<script setup lang="ts">
import { t } from '../../i18n';
</script>

<template>
  <!-- The screen of a radio with a display (DJI RC, an EdgeTX radio). The video comes next:
       the renderer will draw the onboard camera into the .screen box. -->
  <div class="radio">
    <div class="screen">
      <span>{{ t.views.onboard }}</span>
      <small>{{ t.soon }}</small>
    </div>
  </div>
</template>

<style scoped>
.radio {
  padding: 7px; border-radius: 14px;
  background: linear-gradient(#2b2f35, #17191d); box-shadow: 0 4px 14px #0008, inset 0 1px #fff2;
}
.screen {
  width: min(320px, max(160px, 26vw)); aspect-ratio: 16 / 9; border-radius: 6px;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  background: radial-gradient(#1c2630, #07090c); box-shadow: inset 0 0 0 1px #000;
  color: #8fa3b8; text-shadow: none;
}
small { opacity: 0.7; }
@media (orientation: portrait) {
  .screen { width: min(320px, 60vw); }
}
</style>
