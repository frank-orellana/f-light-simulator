<script setup lang="ts">
import { computed } from 'vue';
import { controls } from '../live';

// Mode 2, as the sim reads them: left = throttle (up) and rudder, right = elevator and aileron.
// Elevator back (nose up) is positive and shows the stick pulled down, toward the pilot.
const dot = (x: number, y: number) => ({ left: `${50 + x * 45}%`, top: `${50 + y * 45}%` });
const left = computed(() => dot(controls.yaw, 1 - 2 * controls.throttle));
const right = computed(() => dot(controls.roll, controls.pitch));
</script>

<template>
  <div class="sticks" aria-hidden="true">
    <div class="box"><span :style="left" /></div>
    <div class="box"><span :style="right" /></div>
  </div>
</template>

<style scoped>
.sticks { display: flex; gap: 10px; }
.box { position: relative; width: 56px; height: 56px; border: 1px solid #fff6; border-radius: 6px; }
.box::before, .box::after { content: ''; position: absolute; background: #fff3; }
.box::before { left: 50%; top: 0; bottom: 0; width: 1px; }
.box::after { top: 50%; left: 0; right: 0; height: 1px; }
span {
  position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%;
  background: #6cf;
}
</style>
