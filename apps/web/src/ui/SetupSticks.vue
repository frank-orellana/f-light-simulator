<script setup lang="ts">
import { computed } from 'vue';
import { sticksFor, toStick, type ControlName, type Controls, type StickMode } from '@f-light/core/input';
import { t } from '../i18n';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/**
 * The two virtual sticks of controller setup, whatever the controller (docs/CONTROLLERS.md,
 * Live view): laid out by stick mode, each axis labelled by what it does. Display only.
 * set: which controls are bound (the rest are greyed). hot: the control asked for now. way:
 * arrowheads run over its stick the way to move it, 1 the way asked first, -1 the other way.
 */
const props = defineProps<{
  mode: StickMode; controls: Controls;
  set: Partial<Record<ControlName, boolean>>; hot?: ControlName | null; way?: 1 | -1 | 0;
}>();

/** The way each control is asked for, in degrees clockwise from up: power up, yaw and roll
 *  right, pitch back (down). */
const TURN: Record<ControlName, number> = { throttle: 0, yaw: 90, pitch: 180, roll: 90 };

const sticks = computed(() => sticksFor(props.mode).map((axes, i) => {
  const { x, y } = toStick(axes, props.controls);
  const name = (c: ControlName) => (props.set[c] ? t.guided.sticks[c] : t.guided.notSet(t.guided.sticks[c]));
  const hot = props.hot === axes.x || props.hot === axes.y ? props.hot! : null;
  return {
    key: i, left: `${50 + x * 36}%`, top: `${50 - y * 36}%`,
    h: name(axes.x), v: name(axes.y),
    hOn: !!props.set[axes.x], vOn: !!props.set[axes.y],
    hHot: props.hot === axes.x, vHot: props.hot === axes.y,
    hot: !!hot, turn: hot && props.way ? TURN[hot] + (props.way < 0 ? 180 : 0) : null,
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
        <div v-if="s.turn !== null" class="flow" :style="{ transform: `rotate(${s.turn}deg)` }">
          <svg viewBox="0 0 100 100"><path d="M34 14L50 0L66 14M34 39L50 25L66 39M34 64L50 50L66 64M34 89L50 75L66 89M34 114L50 100L66 114" /></svg>
        </div>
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
/* Arrowheads running up (turned the way asked), under the knob, fading at both ends. */
.flow { position: absolute; inset: 0; border-radius: 50%; overflow: hidden; }
.flow { -webkit-mask: linear-gradient(transparent 4%, #000 35%, #000 65%, transparent 96%); mask: linear-gradient(transparent 4%, #000 35%, #000 65%, transparent 96%); }
.flow svg { display: block; width: 100%; height: 100%; overflow: visible; animation: flow 0.9s linear infinite; }
.flow path { fill: none; stroke: #ff8a3d; stroke-width: 6; stroke-linecap: round; stroke-linejoin: round; opacity: 0.75; }
@keyframes flow { to { transform: translateY(-25%); } }
@media (prefers-reduced-motion: reduce) { .flow svg { animation: none; } }
.off { color: #6d7f90; }
.hot { color: #ff8a3d; }
</style>
