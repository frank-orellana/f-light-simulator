<script setup lang="ts">
import { computed } from 'vue';
import type { KeyAction } from '@f-light/core/keys';
import { controls } from '../live';
import { keyHints, keyLabel } from '../keyHints';

// Mode 2, as the sim reads them: left = throttle (up) and rudder, right = elevator and aileron.
// Elevator back (nose up) is positive and shows the stick pulled down, toward the pilot.
const dot = (x: number, y: number) => ({ left: `${50 + x * 45}%`, top: `${50 + y * 45}%` });
const left = computed(() => dot(controls.yaw, 1 - 2 * controls.throttle));
const right = computed(() => dot(controls.roll, controls.pitch));

type Sides = Record<'up' | 'down' | 'left' | 'right', KeyAction>;
const LEFT_KEYS: Sides = { up: 'throttleUp', down: 'throttleDown', left: 'yawLeft', right: 'yawRight' };
const RIGHT_KEYS: Sides = { up: 'noseDown', down: 'noseUp', left: 'rollLeft', right: 'rollRight' };
const sticks = computed(() => [{ dot: left.value, keys: LEFT_KEYS }, { dot: right.value, keys: RIGHT_KEYS }]);
</script>

<template>
  <div class="sticks" :class="{ keyed: keyHints }" aria-hidden="true">
    <div v-for="(stick, i) in sticks" :key="i" class="stick">
      <div class="box"><span :style="stick.dot" /></div>
      <template v-if="keyHints">
        <kbd v-for="(action, side) in stick.keys" :key="side" :class="side">{{ keyLabel(keyHints[action]) }}</kbd>
      </template>
    </div>
  </div>
</template>

<style scoped>
.sticks { display: flex; gap: 10px; }
.stick { position: relative; }
.keyed .stick { padding: 18px 24px; }
.box { position: relative; width: 56px; height: 56px; border: 1px solid #fff6; border-radius: 6px; }
.box::before, .box::after { content: ''; position: absolute; background: #fff3; }
.box::before { left: 50%; top: 0; bottom: 0; width: 1px; }
.box::after { top: 50%; left: 0; right: 0; height: 1px; }
span {
  position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%;
  background: #6cf;
}
kbd { position: absolute; margin: 0; font-size: 10px; }
.up { top: 0; left: 50%; transform: translateX(-50%); }
.down { bottom: 0; left: 50%; transform: translateX(-50%); }
.left { left: 0; top: 50%; transform: translateY(-50%); }
.right { right: 0; top: 50%; transform: translateY(-50%); }
</style>
