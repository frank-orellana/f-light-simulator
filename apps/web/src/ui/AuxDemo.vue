<script setup lang="ts">
// A small picture of a switch or lever as it is now, beside ControlDemo for the sticks: look
// around as an arrowhead each way, a lever with its handle, a switch as its positions.
import { computed } from 'vue';
import { AUX_CONTROLS, isCentredAux, type AuxName } from '@f-light/core/input';
import ControlDemo from './ControlDemo.vue';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/**
 * value: the control's reading (AUX_CONTROLS): -1..1, 0..1 or a switch's position.
 * asking: look around is being assigned: the way to press now; found: pressed; otherFound: the
 * other way was asked for first, and found.
 */
const props = withDefaults(defineProps<{
  name: AuxName; value?: number; asking?: 1 | -1; found?: boolean; otherFound?: boolean;
}>(), { value: 0 });

const spec = computed(() => AUX_CONTROLS[props.name]);
/** Orange and blinking: press here; green: pressed, or done; dim: the other way. */
const arrows = computed(() => {
  if (props.name !== 'lookSide' && props.name !== 'lookUp') return null;
  const paths = props.name === 'lookSide' ? { [-1]: 'M18 7L6 18L18 29Z', 1: 'M30 7L42 18L30 29Z' }
    : { [-1]: 'M13 22H35L24 33Z', 1: 'M13 14H35L24 3Z' };
  return ([-1, 1] as const).map((way) => ({
    d: paths[way],
    state: !props.asking ? (props.value * way > 0.05 ? 'done' : 'off')
      : way === props.asking ? (props.found ? 'done' : 'ask') : props.otherFound ? 'done' : 'off',
  }));
});
/** The lever's handle and where its filled part starts: the middle, or the low end. */
const lever = computed(() => {
  const centred = isCentredAux(props.name);
  const y = centred ? 18 - props.value * 13 : 31 - props.value * 26;
  return { y, from: centred ? 18 : 31 };
});
/** A press has one light, a switch one per position, and the view one per view. */
const lights = computed(() => {
  const s = spec.value;
  if (s.kind !== 'switch') return [];
  if ('press' in s && props.name !== 'view') return [{ x: 24, on: props.value === 1 }];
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
    <template v-if="arrows">
      <path v-for="a in arrows" :key="a.d" :d="a.d" :class="a.state" />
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
.off { stroke: #4b6072; fill: none; }
.ask { stroke: #ff9a3d; fill: #ff9a3d; animation: ask 0.5s steps(1) infinite alternate; }
.done { stroke: #3ecf8e; fill: #3ecf8e; }
@keyframes ask { to { opacity: 0.2; } }
@media (prefers-reduced-motion: reduce) { .ask { animation: none; } }
</style>
