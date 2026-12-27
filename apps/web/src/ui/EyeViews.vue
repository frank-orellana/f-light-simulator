<script setup lang="ts">
// What lies over the flight, once; in FPV goggles once in each half of the screen, as each eye sees only its own. Laid
// out for the whole screen there and drawn at half the size: the transform makes each half the screen to what is placed on it.
defineProps<{ split: boolean }>();
</script>

<template>
  <div v-for="eye in split ? 2 : 1" :key="eye" :class="split ? 'eye' : 'whole'" :inert="split" :aria-hidden="eye === 2 || undefined"><slot /></div>
</template>

<style scoped>
.whole { display: contents; }
.eye {
  position: fixed; z-index: 2; left: 0; top: 25%; width: 100%; height: 100%; overflow: hidden; pointer-events: none;
  transform: scale(0.5); transform-origin: 0 0;
}
.eye + .eye { left: 50%; }
</style>
