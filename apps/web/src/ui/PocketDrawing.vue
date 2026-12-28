<script setup lang="ts">
// A RadioMaster Pocket drawn (core pocketSvg.ts) in the controller setup, as SwitchProDrawing.vue
// and HotasDrawing.vue draw theirs: what each part does, lit as it is pressed or moved; or its
// front face alone, showing which stick control the calibration asks for.
import { computed } from 'vue';
import { controlsByChannel, sticksFor, toStick, type ControlName, type Controls, type Mapping, type StickMode } from '@f-light/core/input';
import type { PocketChannel } from '@f-light/core/controllers/pocketParts';
import { pocketSvg } from '@f-light/core/controllers/pocketSvg';
import { t } from '../i18n';
import { inputDoes } from './auxValue';
import { raw } from './live';
import { useMovedInputs } from './movedInputs';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{
  /** Which part each raw channel is (core pocketPartsByChannel). */
  parts: ReadonlyMap<number, PocketChannel>;
  mapping: Mapping;
  /** Its front face alone, the gimbals going as these controls do. */
  asked?: { mode: StickMode; controls: Controls; hot: ControlName | null; all: boolean };
}>();

const inputs = computed(() => [...props.parts.keys()].map((c) => ({ id: String(c), label: '' })));
const partOf = computed(() => new Map([...props.parts].map(([c, { part }]) => [String(c), part])));
const byChannel = computed(() => controlsByChannel(props.mapping));
const isStick = (n: string): n is ControlName => n in t.guided.sticks;
const does = (i: { id: string }) => (byChannel.value.get(Number(i.id)) ?? [])
  .map((n) => (isStick(n) ? t.guided.sticks[n] : inputDoes(props.mapping, n, Number(i.id)))).join(', ');

const moved = useMovedInputs(() => props.mapping).channels;
/** Where each gimbal is drawn, and what is lit: the player's own (raw axes), or as asked. */
const now = computed(() => {
  const live = new Map<string, number>(), lit = new Set<string>();
  const { asked } = props;
  for (const [c, { part, sign }] of props.parts) {
    const side = part.startsWith('left-') ? 0 : part.startsWith('right-') ? 1 : null;
    if (!asked) {
      if (side !== null) {
        const v = (raw.value[c] ?? 0) * sign;
        live.set(String(c), part === 'left-y' ? -v : v); // throttle's sign counts forward/up as +1; SVG +y is down
      }
      if (moved.value.has(c)) lit.add(String(c));
    } else if (side !== null) {
      const axes = sticksFor(asked.mode)[side], axis = part.endsWith('x') ? 'x' : 'y';
      const at = toStick(axes, asked.controls)[axis];
      live.set(String(c), axis === 'x' ? at : -at);
      if (asked.all || axes[axis] === asked.hot) lit.add(String(c));
    }
  }
  return { live, lit };
});

const svg = computed(() => pocketSvg(inputs.value, partOf.value, does, {
  live: now.value.live, highlight: now.value.lit, panel: false,
  ...(props.asked ? { labels: false, lit: props.asked.all ? '#6fd0ff' : '#ff8a3d' } : { lit: '#3ecf8e' }),
}));
</script>

<template><div class="pocket-drawing" aria-hidden="true" :class="{ face: asked }" v-html="svg" /></template>

<style scoped>
.pocket-drawing { width: 100%; }
.pocket-drawing :deep(svg) { display: block; max-height: 100%; }
.pocket-drawing :deep(*) { cursor: default !important; }
.face { width: auto; height: var(--art, 30cqh); aspect-ratio: 276 / 212; flex: none; }
</style>
