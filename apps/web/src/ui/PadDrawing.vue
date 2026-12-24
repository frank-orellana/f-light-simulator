<script setup lang="ts">
// An Xbox-style controller drawn (core gamepadSvg.ts) in the controller setup: what each part does,
// lit as it is pressed or moved; or its face alone, showing which stick the calibration asks for.
import { computed } from 'vue';
import { controlsByChannel, sticksFor, toStick, type ControlName, type Controls, type Mapping, type StickMode } from '@f-light/core/input';
import type { GamepadPart } from '@f-light/core/controllers/gamepadParts';
import { gamepadSvg } from '@f-light/core/controllers/gamepadSvg';
import { t } from '../i18n';
import { inputDoes } from './auxValue';
import { raw } from './live';
import { useMovedInputs } from './movedInputs';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{
  /** Which part each raw channel is (core partsByChannel). */
  parts: ReadonlyMap<number, GamepadPart>;
  mapping: Mapping;
  /** Its face alone, the sticks going as these controls do. */
  asked?: { mode: StickMode; controls: Controls; hot: ControlName | null; all: boolean };
}>();

const inputs = computed(() => [...props.parts.keys()].map((c) => ({ id: String(c), label: '' })));
const partOf = computed(() => new Map([...props.parts].map(([c, p]) => [String(c), p])));
const byChannel = computed(() => controlsByChannel(props.mapping));
const isStick = (n: string): n is ControlName => n in t.guided.sticks;
const does = (i: { id: string }) => (byChannel.value.get(Number(i.id)) ?? [])
  .map((n) => (isStick(n) ? t.guided.sticks[n] : inputDoes(props.mapping, n, Number(i.id)))).join(', ');

const moved = useMovedInputs(() => props.mapping).channels;
/** Where each stick is drawn, and what is lit: the player's own, or as asked. */
const now = computed(() => {
  const live = new Map<string, number>(), lit = new Set<string>();
  const { asked } = props;
  for (const [c, part] of props.parts) {
    const side = part.startsWith('left-') ? 0 : part.startsWith('right-') ? 1 : null;
    if (!asked) {
      if (side !== null) live.set(String(c), raw.value[c] ?? 0);
      if (moved.value.has(c)) lit.add(String(c));
    } else if (side !== null) {
      const axes = sticksFor(asked.mode)[side], axis = part.endsWith('x') ? 'x' : 'y';
      const at = toStick(axes, asked.controls)[axis];
      live.set(String(c), axis === 'x' ? at : -at); // a browser counts down as more
      if (asked.all || axes[axis] === asked.hot) lit.add(String(c));
    }
  }
  return { live, lit };
});
const svg = computed(() => gamepadSvg(inputs.value, partOf.value, does, {
  live: now.value.live, highlight: now.value.lit, panel: false, dpad: t.setupScreen.dpad,
  ...(props.asked ? { labels: false, lit: props.asked.all ? '#6fd0ff' : '#ff8a3d' } : { lit: '#3ecf8e' }),
}));
</script>

<template><div class="pad-drawing" aria-hidden="true" :class="{ face: asked }" v-html="svg" /></template>

<style scoped>
.pad-drawing { width: 100%; }
.pad-drawing :deep(svg) { display: block; max-height: 100%; }
.pad-drawing :deep(*) { cursor: default !important; }
.face { width: auto; height: var(--art, 30cqh); aspect-ratio: 260 / 178; flex: none; }
</style>
