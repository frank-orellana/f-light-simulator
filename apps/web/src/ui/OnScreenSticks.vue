<script setup lang="ts">
import { computed } from 'vue';
import { sticksFor, type StickMode } from '@f-light/core/input';
import VirtualStick from './VirtualStick.vue';

/**
 * The two sticks along the bottom of the screen, laid out by the pilot's stick mode, like a
 * radio held in front of the player. The space between them is kept for the radio's own
 * screen (see TODO "Screen on screen"). touchable: the sticks take touch or mouse input.
 */
const props = defineProps<{ mode: StickMode; touchable: boolean }>();
const emit = defineEmits<{ move: [side: 'left' | 'right', x: number, y: number] }>();
const axes = computed(() => sticksFor(props.mode)); // [left, right]
</script>

<template>
  <div class="sticks">
    <VirtualStick :axes="axes[0]" :touchable="touchable" @move="(x, y) => emit('move', 'left', x, y)" />
    <VirtualStick :axes="axes[1]" :touchable="touchable" @move="(x, y) => emit('move', 'right', x, y)" />
  </div>
</template>

<style scoped>
.sticks {
  position: fixed; bottom: max(12px, env(safe-area-inset-bottom)); left: 16px; right: 16px;
  display: flex; justify-content: space-between; align-items: flex-end; pointer-events: none;
}
.sticks > * { pointer-events: auto; }
</style>
