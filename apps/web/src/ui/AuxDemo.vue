<script setup lang="ts">
// A small picture of a switch or lever as it is now, beside ControlDemo for the sticks: look
// around as a head that turns, a lever with its handle, a switch as its positions.
import { computed } from 'vue';
import { AUX_CONTROLS, isCentredAux, type AuxName } from '@f-light/core/input';
import ControlDemo from './ControlDemo.vue';

/** value: the control's reading (AUX_CONTROLS): -1..1, 0..1 or a switch's position. */
const props = withDefaults(defineProps<{ name: AuxName; value?: number }>(), { value: 0 });

const spec = computed(() => AUX_CONTROLS[props.name]);
/** The head from above, its sight ahead (up); from the side, its sight to the right. */
const head = computed(() => (props.name === 'lookSide' ? `rotate(${(props.value * 90).toFixed(0)} 24 22)`
  : props.name === 'lookUp' ? `rotate(${(-props.value * 60).toFixed(0)} 14 18)` : null));
const on = computed(() => Math.abs(props.value) > 0.05);
/** The lever's handle and where its filled part starts: the middle, or the low end. */
const lever = computed(() => {
  const centred = isCentredAux(props.name);
  const y = centred ? 18 - props.value * 13 : 31 - props.value * 26;
  return { y, from: centred ? 18 : 31 };
});
/** A press has one light, a switch one per position. */
const lights = computed(() => {
  const s = spec.value;
  if (s.kind !== 'switch') return [];
  if ('press' in s) return [{ x: 24, on: props.value === 1 }];
  const n = s.positions, gap = 14;
  return Array.from({ length: n }, (_, i) => ({ x: 24 + (i - (n - 1) / 2) * gap, on: Math.round(props.value) === i }));
});
</script>

<template>
  <ControlDemo v-if="name === 'trim'" name="pitch" :value="value" />
  <svg
    v-else class="demo" viewBox="0 0 48 36" fill="none" stroke="#6fd0ff" stroke-width="2.5"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
  >
    <template v-if="head">
      <!-- Straight ahead, to compare with. -->
      <path :d="name === 'lookSide' ? 'M24 12V2' : 'M24 18H46'" stroke="#4b6072" stroke-width="1.5" stroke-dasharray="2 3" />
      <g :transform="head">
        <path
          :d="name === 'lookSide' ? 'M24 22L15 3H33Z' : 'M14 18L38 9V27Z'" stroke="none"
          :fill="on ? '#3ecf8e' : '#6fd0ff'" :opacity="on ? 0.8 : 0.35"
        />
        <circle :cx="name === 'lookSide' ? 24 : 14" :cy="name === 'lookSide' ? 22 : 18" r="8" fill="#17222e" />
        <path :d="name === 'lookSide' ? 'M21 14L24 10L27 14' : 'M22 15L26 18L22 21'" fill="#17222e" />
      </g>
    </template>
    <template v-else-if="spec.kind === 'lever'">
      <path d="M24 5V31" stroke="#4b6072" stroke-width="4" />
      <path :d="`M24 ${lever.from}V${lever.y.toFixed(1)}`" stroke="#3ecf8e" stroke-width="4" />
      <path :d="`M15 ${lever.y.toFixed(1)}H33`" stroke-width="6" />
    </template>
    <template v-else>
      <circle
        v-for="l in lights" :key="l.x" :cx="l.x" cy="18" r="5"
        :fill="l.on ? '#3ecf8e' : 'none'" :stroke="l.on ? '#3ecf8e' : '#6fd0ff'" stroke-width="2"
      />
    </template>
  </svg>
</template>

<style scoped>
.demo { width: 48px; height: 36px; flex: none; }
</style>
