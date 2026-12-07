<script setup lang="ts">
import { computed } from 'vue';
import {
  readCentred, readThrottle, sticksFor, type ControlName, type Controls, type Mapping, type StickAxes, type StickMode,
} from '@f-light/core/input';
import { raw } from './live';

/** What the wizard asks for: one control, a full sweep, resting position, or a final check. */
export type RadioFocus = ControlName | 'sweep' | 'centre' | 'check';

// Sticks laid out by the controller's stick mode (Mode 2: left = throttle and rudder).
// Controls present in `mapping` follow the real input; the others are animated.
const props = defineProps<{ focus: RadioFocus; mapping: Partial<Mapping>; mode: StickMode }>();

const liveValues = computed(() => {
  const out: Partial<Controls> = {};
  for (const [name, b] of Object.entries(props.mapping) as [ControlName, Mapping[ControlName]][]) {
    out[name] = name === 'throttle' ? readThrottle(raw.value, b) : readCentred(raw.value, b);
  }
  return out;
});

const P = 30; // knob travel from centre, px
/**
 * Where the wizard asks the player to hold a control (px from centre, y down): sideways
 * controls fully right, throttle full, elevator back. A sideways control on the throttle's
 * stick is shown with the throttle low, where it rests.
 */
function targetFor(control: ControlName, { x, y }: StickAxes) {
  if (control === x) return { x: P, y: y === 'throttle' ? P : 0 };
  return { x: 0, y: control === 'throttle' ? -P : P };
}

function stick(axes: StickAxes) {
  const { focus } = props;
  const live = liveValues.value;
  const { x: ax, y: ay } = axes;
  const lowThrottle = focus === 'sweep' ? 0 : P; // throttle rests at the bottom
  let y = (live[ay] ?? 0) * P;
  if (ay === 'throttle') y = live.throttle === undefined ? lowThrottle : P - live.throttle * 2 * P;
  const pos = { x: (live[ax] ?? 0) * P, y };
  const mine = focus === ax || focus === ay;
  const control = mine ? (focus as ControlName) : null;
  const target = control ? targetFor(control, axes) : null;
  let anim = '';
  if (focus === 'sweep') anim = 'sweep';
  else if (focus === 'centre') anim = 'pulse';
  else if (control && live[control] === undefined) anim = 'push';
  return {
    active: mine || focus === 'sweep' || focus === 'centre' || focus === 'check',
    knob: {
      left: `calc(50% + ${pos.x}px)`, top: `calc(50% + ${pos.y}px)`,
      '--dx': `${(target?.x ?? 0) - pos.x}px`, '--dy': `${(target?.y ?? 0) - pos.y}px`,
    },
    target: target && { left: `calc(50% + ${target.x}px)`, top: `calc(50% + ${target.y}px)` },
    anim,
  };
}

const left = computed(() => stick(sticksFor(props.mode)[0]));
const right = computed(() => stick(sticksFor(props.mode)[1]));
</script>

<template>
  <div class="radio" aria-hidden="true">
    <div class="antenna" />
    <div v-for="(s, i) in [left, right]" :key="i" class="gimbal" :class="{ active: s.active }">
      <div v-if="s.target" class="target" :style="s.target" />
      <div class="knob" :class="s.anim" :style="s.knob" />
    </div>
  </div>
</template>

<style scoped>
.radio {
  position: relative; display: flex; gap: 24px; justify-content: center;
  margin: 18px auto 10px; padding: 20px 22px; width: max-content;
  border-radius: 22px 22px 34px 34px; background: linear-gradient(#3a3f47, #23262b);
  box-shadow: inset 0 1px 0 #fff2, 0 4px 14px #0008;
}
.antenna {
  position: absolute; top: -16px; right: 26px; width: 6px; height: 22px;
  border-radius: 3px; background: #555;
}
.gimbal {
  position: relative; width: 90px; height: 90px; border-radius: 50%;
  background: radial-gradient(#15171a 55%, #2c3036); border: 2px solid #fff3;
  transition: border-color 0.2s, opacity 0.2s; opacity: 0.45;
}
.gimbal::before, .gimbal::after { content: ''; position: absolute; background: #fff2; }
.gimbal::before { left: 50%; top: 12%; bottom: 12%; width: 1px; }
.gimbal::after { top: 50%; left: 12%; right: 12%; height: 1px; }
.gimbal.active { border-color: #6cf; opacity: 1; }
.knob, .target {
  position: absolute; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%;
}
.knob {
  z-index: 1; background: radial-gradient(circle at 35% 35%, #fff, #9aa3ad);
  box-shadow: 0 2px 4px #000a; transition: left 0.06s linear, top 0.06s linear;
}
.target { border: 2px dashed #6cf; box-sizing: border-box; }
.knob.push { animation: push 2.4s ease-in-out infinite; }
.knob.sweep { animation: sweep 3.2s linear infinite; }
.knob.pulse { animation: pulse 1.4s ease-in-out infinite; }
@keyframes push {
  0%, 15% { transform: translate(0, 0); }
  50%, 85% { transform: translate(var(--dx), var(--dy)); }
  100% { transform: translate(0, 0); }
}
@keyframes sweep {
  0%, 100% { transform: translate(-30px, -30px); }
  25% { transform: translate(30px, -30px); }
  50% { transform: translate(30px, 30px); }
  75% { transform: translate(-30px, 30px); }
}
@keyframes pulse { 50% { box-shadow: 0 0 0 6px #6cf6; } }
@media (prefers-reduced-motion: reduce) { .knob { animation: none !important; } }
</style>
