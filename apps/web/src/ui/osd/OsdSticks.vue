<script setup lang="ts">
import { computed } from 'vue';
import { sticksFor, toStick, type ControlName, type StickAxes } from '@f-light/core/input';
import type { KeyAction } from '@f-light/core/keys';
import { controls } from '../live';
import { keyHints, keyLabel } from '../keyHints';
import { stickMode } from '../stickMode';

// The sticks as the sim reads them, laid out by the player's stick mode. Elevator back
// (nose up) is positive and shows the stick pulled down, toward the pilot.
const dot = (x: number, y: number) => ({ left: `${50 + x * 45}%`, top: `${50 - y * 45}%` });

/** The keys moving each control: [stick left or down, stick right or up]. */
const KEYS: Record<ControlName, [KeyAction, KeyAction]> = {
  yaw: ['yawLeft', 'yawRight'], roll: ['rollLeft', 'rollRight'],
  throttle: ['throttleDown', 'throttleUp'], pitch: ['noseUp', 'noseDown'],
};
const keysFor = ({ x, y }: StickAxes) => ({ left: KEYS[x][0], right: KEYS[x][1], down: KEYS[y][0], up: KEYS[y][1] });

const sticks = computed(() => sticksFor(stickMode.value).map((axes) => {
  const { x, y } = toStick(axes, controls);
  return { dot: dot(x, y), keys: keysFor(axes) };
}));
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
