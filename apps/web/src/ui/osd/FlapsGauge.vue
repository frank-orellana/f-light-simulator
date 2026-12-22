<script setup lang="ts">
// The flaps: a wing seen from its tip, its flap turned as far as it is now, with a mark for each
// notch and one, yellow, where the lever asks for (apart while the flap is on its way, or held
// up by the speed).
import { computed } from 'vue';
import { FLAP_NOTCHES } from '../../input/keyboard';
import { controls, status } from '../live';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const HINGE = { x: 31, y: 7 }, REACH = 17;
const degrees = computed(() => status.flap * 180 / Math.PI);
const tick = (share: number, from: number, to: number) => {
  const a = share * status.flapMax, c = Math.cos(a), s = Math.sin(a);
  return `M${HINGE.x + c * from} ${HINGE.y + s * from}L${HINGE.x + c * to} ${HINGE.y + s * to}`;
};
const notches = computed(() => Array.from({ length: FLAP_NOTCHES + 1 }, (_, i) => tick(i / FLAP_NOTCHES, REACH, REACH + 3)).join(''));
const asked = computed(() => tick(controls.aux?.flaps ?? 0, REACH - 1, REACH + 4));
</script>

<template>
  <svg viewBox="0 0 54 22" width="54" height="22" fill="none" stroke-linecap="round" aria-hidden="true">
    <path :d="notches" stroke="#fff8" stroke-width="1.2" />
    <path :d="asked" stroke="#ffd23f" stroke-width="2.4" />
    <path d="M2 7.5C3 3 10 1.5 17 2.2L31 4.4V9.6L16 10.8C8 11 2.6 10.2 2 7.5Z" fill="#fff" />
    <path d="M31 4.6L46 7L31 9.4Z" :fill="degrees > 0.5 ? '#ffd23f' : '#fff'" :transform="`rotate(${degrees.toFixed(1)} ${HINGE.x} ${HINGE.y})`" />
  </svg>
</template>

<style scoped>
svg { display: block; flex: none; }
</style>
