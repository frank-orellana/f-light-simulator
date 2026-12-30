<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { sticksFor, type StickMode } from '@f-light/core/input';
import type { ControlHint, SpeedState, SteerCue } from '@f-light/core/training';
import VirtualStick from './VirtualStick.vue';

/**
 * The two sticks along the bottom of the screen, laid out by the pilot's stick mode, like a
 * radio held in front of the player. touchable: the sticks take touch or mouse input.
 * keyed: the keyboard is flying, so the keys show around the sticks; with a controller only
 * the arrows show.
 */
const props = defineProps<{
  mode: StickMode;
  touchable: boolean;
  hints?: readonly ControlHint[];
  speedState?: SpeedState | null;
  steerCue?: SteerCue | null;
  keyed?: boolean;
}>();
const emit = defineEmits<{ move: [side: 'left' | 'right', x: number, y: number] }>();
const axes = computed(() => sticksFor(props.mode)); // [left, right]

// The height the sticks take from the bottom of the window, as the CSS variable
// --sticks-space, so other elements can keep clear of them (the OSD does in portrait).
const el = ref<HTMLElement>();
const root = document.documentElement.style;
const measure = () => {
  if (el.value) root.setProperty('--sticks-space', `${innerHeight - el.value.offsetTop}px`);
};
// In the next frame: the OSD is observed too (OsdRadioScreen.vue), and resizing it from here is an error in the browser.
let next = 0;
const observer = new ResizeObserver(() => { cancelAnimationFrame(next); next = requestAnimationFrame(measure); });
onMounted(() => {
  measure();
  observer.observe(el.value!);
  addEventListener('resize', measure);
});
onBeforeUnmount(() => {
  observer.disconnect();
  cancelAnimationFrame(next);
  removeEventListener('resize', measure);
  root.removeProperty('--sticks-space');
});
</script>

<template>
  <div ref="el" class="sticks">
    <VirtualStick data-covers :axes="axes[0]" :touchable="touchable" :hints="hints" :speed-state="speedState" :steer-cue="steerCue" :keyed="keyed" @move="(x, y) => emit('move', 'left', x, y)" />
    <VirtualStick data-covers :axes="axes[1]" :touchable="touchable" :hints="hints" :speed-state="speedState" :steer-cue="steerCue" :keyed="keyed" @move="(x, y) => emit('move', 'right', x, y)" />
  </div>
</template>

<style scoped>
.sticks {
  position: fixed; bottom: max(12px, env(safe-area-inset-bottom));
  left: max(16px, env(safe-area-inset-left)); right: max(16px, env(safe-area-inset-right));
  display: flex; justify-content: space-between; align-items: flex-end; pointer-events: none;
  z-index: 2; /* in front of the OSD: the radio's body sits behind the sticks */
}
.sticks > * { pointer-events: auto; }
</style>
