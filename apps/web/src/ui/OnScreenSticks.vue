<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { sticksFor, type StickMode } from '@f-light/core/input';
import type { ControlHint, SpeedState, SteerCue } from '@f-light/core/training';
import { FLAP_NOTCHES } from '../input/keyboard';
import { t } from '../i18n';
import VirtualStick from './VirtualStick.vue';

/**
 * The two sticks along the bottom of the screen, laid out by the pilot's stick mode, like a
 * radio held in front of the player. touchable: the sticks take touch or mouse input.
 * flaps: the flaps lever's notch, for an airplane with flaps: buttons between the sticks
 * move it a notch (touch players have no keys for it).
 */
const props = defineProps<{
  mode: StickMode;
  touchable: boolean;
  hint?: ControlHint | null;
  speedState?: SpeedState | null;
  steerCue?: SteerCue | null;
  flaps?: number;
}>();
const emit = defineEmits<{ move: [side: 'left' | 'right', x: number, y: number]; flaps: [step: 1 | -1] }>();
const axes = computed(() => sticksFor(props.mode)); // [left, right]

// The height the sticks take from the bottom of the window, as the CSS variable
// --sticks-space, so other elements can keep clear of them (the OSD does in portrait).
const el = ref<HTMLElement>();
const root = document.documentElement.style;
const measure = () => {
  if (el.value) root.setProperty('--sticks-space', `${innerHeight - el.value.getBoundingClientRect().top}px`);
};
const observer = new ResizeObserver(measure);
onMounted(() => {
  observer.observe(el.value!);
  addEventListener('resize', measure);
});
onBeforeUnmount(() => {
  observer.disconnect();
  removeEventListener('resize', measure);
  root.removeProperty('--sticks-space');
});
</script>

<template>
  <div ref="el" class="sticks">
    <VirtualStick :axes="axes[0]" :touchable="touchable" :hint="hint" :speed-state="speedState" :steer-cue="steerCue" @move="(x, y) => emit('move', 'left', x, y)" />
    <div v-if="touchable && flaps !== undefined" class="flaps" role="group" :aria-label="t.auxControls.flaps">
      <button type="button" :title="t.keyActions.flapsUp" :disabled="flaps <= 0" @click="emit('flaps', -1)">{{ t.keyActions.flapsUp }}</button>
      <button type="button" :title="t.keyActions.flapsDown" :disabled="flaps >= FLAP_NOTCHES" @click="emit('flaps', 1)">{{ t.keyActions.flapsDown }}</button>
    </div>
    <VirtualStick :axes="axes[1]" :touchable="touchable" :hint="hint" :speed-state="speedState" :steer-cue="steerCue" @move="(x, y) => emit('move', 'right', x, y)" />
  </div>
</template>

<style scoped>
.sticks {
  position: fixed; bottom: max(12px, env(safe-area-inset-bottom)); left: 16px; right: 16px;
  display: flex; justify-content: space-between; align-items: flex-end; pointer-events: none;
  z-index: 2; /* in front of the OSD: the radio's body sits behind the sticks */
}
.sticks > * { pointer-events: auto; }
.flaps { display: flex; flex-direction: column; gap: 8px; align-self: center; }
.flaps button {
  font: inherit; font-size: 0.85em; font-weight: 600; color: #fff; padding: 8px 12px; min-width: 88px;
  background: #0008; border: 1px solid #fff4; border-radius: 8px; touch-action: manipulation;
}
.flaps button:disabled { opacity: 0.4; }
</style>
