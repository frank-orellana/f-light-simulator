<script setup lang="ts">
import { computed } from 'vue';
import { sticksFor, toStick, type ControlName, type Controls, type StickMode } from '@f-light/core/input';
import { t } from '../i18n';

/**
 * The two virtual sticks of controller setup, whatever the controller (docs/CONTROLLERS.md,
 * Live view): laid out by stick mode, each axis labelled by what it does. Display only.
 * set: which controls are bound (the rest are greyed). hot: the control asked for now, with
 * an arrow the way to move it.
 */
const props = defineProps<{
  mode: StickMode; controls: Controls;
  set: Partial<Record<ControlName, boolean>>; hot?: ControlName | null;
}>();

/** The way each control is asked for: power up, yaw and roll right, pitch back (down). */
const ARROW: Record<ControlName, { arrow: string; x: string; y: string }> = {
  throttle: { arrow: '↑', x: '50%', y: '14%' }, yaw: { arrow: '→', x: '86%', y: '50%' },
  pitch: { arrow: '↓', x: '50%', y: '86%' }, roll: { arrow: '→', x: '86%', y: '50%' },
};

const sticks = computed(() => sticksFor(props.mode).map((axes, i) => {
  const { x, y } = toStick(axes, props.controls);
  const name = (c: ControlName) => (props.set[c] ? t.guided.sticks[c] : t.guided.notSet(t.guided.sticks[c]));
  const hot = props.hot === axes.x || props.hot === axes.y ? props.hot! : null;
  return {
    key: i, left: `${50 + x * 36}%`, top: `${50 - y * 36}%`,
    h: name(axes.x), v: name(axes.y),
    hOn: !!props.set[axes.x], vOn: !!props.set[axes.y],
    hHot: props.hot === axes.x, vHot: props.hot === axes.y,
    hot: hot ? ARROW[hot] : null,
    label: t.guided.stickLabel(i ? 'right' : 'left', t.guided.sticks[axes.y], t.guided.sticks[axes.x]),
  };
}));
</script>

<template>
  <div class="sticks">
    <div v-for="s in sticks" :key="s.key" class="stk">
      <span :class="{ off: !s.vOn, hot: s.vHot }">↕ {{ s.v }}</span>
      <div class="pad" :class="{ hot: s.hot }" role="img" :aria-label="s.label">
        <i class="v" /><i class="h" />
        <span v-if="s.hot" class="arrow" :style="{ left: s.hot.x, top: s.hot.y }">{{ s.hot.arrow }}</span>
        <div class="knob" :style="{ left: s.left, top: s.top }" />
      </div>
      <span :class="{ off: !s.hOn, hot: s.hHot }">↔ {{ s.h }}</span>
    </div>
  </div>
</template>

<style scoped>
.sticks { display: flex; gap: 6cqw; justify-content: center; }
.stk { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 13px; font-weight: 600; text-align: center; }
.pad {
  position: relative; width: var(--pad, min(36cqw, 52cqh, 230px)); aspect-ratio: 1; border-radius: 50%;
  border: 2px solid #6fd0ff; background: radial-gradient(circle, #101a24, #17222e); box-sizing: border-box;
}
.pad.hot { border-color: #ff8a3d; }
.pad i { position: absolute; background: #2c3d4e; }
.pad .v { left: 50%; top: 10%; bottom: 10%; width: 1px; }
.pad .h { top: 50%; left: 10%; right: 10%; height: 1px; }
.knob {
  position: absolute; width: 20%; height: 20%; margin: -10% 0 0 -10%; border-radius: 50%;
  background: #eef3f7; box-shadow: 0 3px 10px #0008;
}
.arrow { position: absolute; transform: translate(-50%, -50%); font-size: 26px; line-height: 1; color: #ff8a3d; }
.off { color: #6d7f90; }
.hot { color: #ff8a3d; }
</style>
