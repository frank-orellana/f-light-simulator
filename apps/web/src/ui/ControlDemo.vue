<script setup lang="ts">
// A small aircraft that moves as one stick control does (docs/design/source/Controller.dc.html):
// roll seen from behind, pitch from the side, yaw from above, power as bars.
import { computed } from 'vue';
import type { ControlName } from '@f-light/core/input';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/** value: the control's reading, -1..1 (power 0..1). */
const props = defineProps<{ name: ControlName; value: number }>();

const shape = computed(() => {
  const v = props.value;
  switch (props.name) {
    case 'roll': return { d: 'M4 18H44M24 18V6M19 18a5 5 0 1 0 10 0a5 5 0 1 0 -10 0', t: `rotate(${(v * 40).toFixed(0)} 24 18)` };
    case 'pitch': return { d: 'M8 18H38L42 20L38 22H8ZM10 18V8L18 18M22 22l-4 6h6l6-6', t: `rotate(${(-v * 35).toFixed(0)} 24 19)` };
    case 'yaw': return { d: 'M24 4V32M7 16H41M17 29H31', t: `rotate(${(v * 45).toFixed(0)} 24 18)` };
    default: {
      const x = (22 - v * 18).toFixed(0); // power: longer bars for more
      return { d: `M34 6V30M26 14H44M30 27H38M${x} 12H22M${x} 18H22M${x} 24H22`, t: '' };
    }
  }
});
</script>

<template>
  <svg
    class="demo" viewBox="0 0 48 36" fill="none" stroke="#6fd0ff" stroke-width="2.5"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
  ><path :d="shape.d" :transform="shape.t" /></svg>
</template>

<style scoped>
.demo { width: 48px; height: 36px; flex: none; }
</style>
