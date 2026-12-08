<script setup lang="ts">
import { computed, ref } from 'vue';
import { toStick, type ControlName, type StickAxes } from '@f-light/core/input';
import type { KeyAction } from '@f-light/core/keys';
import { t } from '../i18n';
import { keyHints, keyLabel } from './keyHints';
import { controls } from './live';

/**
 * One on-screen stick. It shows the controls as the sim reads them (keyboard, controller or
 * touch combined), or the finger while touched. touchable: false shows without taking input,
 * e.g. while a controller is in use. Elevator back (nose up) shows the stick pulled down.
 */
const props = defineProps<{ axes: StickAxes; touchable: boolean }>();
const emit = defineEmits<{ move: [x: number, y: number] }>();

let pointer: number | null = null;
const finger = ref<{ x: number; y: number } | null>(null);
const shown = computed(() => finger.value ?? toStick(props.axes, controls));
/** The throttle stays where it is left; the other axes spring back to the centre. */
const springY = computed(() => props.axes.y !== 'throttle');

/** The keys moving each control: [stick left or down, stick right or up]. */
const KEYS: Record<ControlName, [KeyAction, KeyAction]> = {
  yaw: ['yawLeft', 'yawRight'], roll: ['rollLeft', 'rollRight'],
  throttle: ['throttleDown', 'throttleUp'], pitch: ['noseUp', 'noseDown'],
};
const keys = computed(() => {
  const { x, y } = props.axes;
  return { left: KEYS[x][0], right: KEYS[x][1], down: KEYS[y][0], up: KEYS[y][1] };
});

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

function track(e: PointerEvent) {
  if (e.pointerId !== pointer) return;
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  finger.value = {
    x: clamp(((e.clientX - r.left) / r.width) * 2 - 1),
    y: clamp(1 - ((e.clientY - r.top) / r.height) * 2),
  };
  emit('move', finger.value.x, finger.value.y);
}
function down(e: PointerEvent) {
  if (pointer !== null || !props.touchable) return;
  pointer = e.pointerId;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  track(e);
}
function up(e: PointerEvent) {
  if (e.pointerId !== pointer) return;
  pointer = null;
  emit('move', 0, springY.value ? 0 : finger.value?.y ?? 0);
  finger.value = null;
}
</script>

<template>
  <div class="wrap" :class="{ keyed: keyHints }">
    <div
      class="stick" :class="{ touchable }" role="group"
      :aria-label="`${t.controls[axes.y]} / ${t.controls[axes.x]}`"
      @pointerdown.prevent="down" @pointermove="track" @pointerup="up" @pointercancel="up"
    >
      <div class="knob" :style="{ left: `${(shown.x + 1) * 50}%`, top: `${(1 - shown.y) * 50}%` }" />
    </div>
    <template v-if="keyHints">
      <kbd v-for="(action, side) in keys" :key="side" :class="side" aria-hidden="true">{{ keyLabel(keyHints[action]) }}</kbd>
    </template>
  </div>
</template>

<style scoped>
.wrap { position: relative; }
.wrap.keyed { padding: 26px 28px; } /* clear of the knob at the edges */
.stick {
  position: relative; width: min(38vw, 160px); aspect-ratio: 1; border-radius: 16px;
  background: #0006; border: 2px solid #fff8; touch-action: none; user-select: none;
}
.stick.touchable { cursor: grab; }
.stick::before, .stick::after { content: ''; position: absolute; background: #fff3; pointer-events: none; }
.stick::before { left: 50%; top: 0; bottom: 0; width: 1px; }
.stick::after { top: 50%; left: 0; right: 0; height: 1px; }
.knob {
  position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px;
  border-radius: 50%; background: #fffc; pointer-events: none;
}
/* With a mouse the sticks are mostly a display: smaller, to hide less of the view. */
@media (pointer: fine) {
  .stick { width: 96px; border-radius: 10px; }
  .knob { width: 22px; height: 22px; margin: -11px 0 0 -11px; }
}
kbd { position: absolute; margin: 0; color: #fff; text-shadow: 0 1px 2px #000; font-size: 10px; }
.up { top: 0; left: 50%; transform: translateX(-50%); }
.down { bottom: 0; left: 50%; transform: translateX(-50%); }
.left { left: 0; top: 50%; transform: translateY(-50%); }
.right { right: 0; top: 50%; transform: translateY(-50%); }
</style>
