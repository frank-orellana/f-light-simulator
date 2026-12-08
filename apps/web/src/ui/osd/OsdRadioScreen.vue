<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n';
import { radioScreen } from '../live';

// The renderer draws the onboard camera into the .screen box, under this element: the box
// itself is see-through. Only one radio screen is drawn at a time.
const screen = ref<HTMLElement>();
onMounted(() => { radioScreen.value = screen.value!; });
onBeforeUnmount(() => {
  if (radioScreen.value === screen.value) radioScreen.value = null;
});
</script>

<template>
  <!-- The screen of a radio with a display (DJI RC, an EdgeTX radio). -->
  <div class="radio">
    <div ref="screen" class="screen" role="img" :aria-label="t.views.onboard" />
  </div>
</template>

<style scoped>
/* The bezel is a border, not a background: the inside must stay see-through. */
.radio { border: 7px solid #202328; border-radius: 14px; box-shadow: 0 4px 14px #0008; }
/* Square corners: the video under it is a rectangle. */
.screen {
  width: min(320px, max(160px, 26vw)); aspect-ratio: 16 / 9;
  box-shadow: inset 0 0 0 1px #000;
}
@media (orientation: portrait) {
  .screen { width: min(320px, 60vw); }
}
</style>
