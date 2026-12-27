<script setup lang="ts">
// Nintendo Switch Joy-Con controller(s) drawn (core joyconSvg.ts) in the controller setup, as
// PadDrawing.vue draws an Xbox-style pad: what each part does, lit as it is pressed or moved; or
// front view(s) alone, showing which stick the calibration asks for.
import { computed } from 'vue';
import { controlsByChannel, sticksFor, toStick, type ControlName, type Controls, type Mapping, type StickMode } from '@f-light/core/input';
import type { JoyConKind, JoyConPart } from '@f-light/core/controllers/joyconParts';
import { JOYCON_BARE_SIZE, joyconSvg, type JoyConView } from '@f-light/core/controllers/joyconSvg';
import { t } from '../i18n';
import { inputDoes } from './auxValue';
import { raw } from './live';
import { useMovedInputs } from './movedInputs';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{
  kind: JoyConKind;
  /** Which part each raw channel is (core joyconPartsByChannel). */
  parts: ReadonlyMap<number, JoyConPart>;
  mapping: Mapping;
  /** Front view(s) alone, the stick(s) going as these controls do. */
  asked?: { mode: StickMode; controls: Controls; hot: ControlName | null; all: boolean };
}>();

const askedViews = computed<JoyConView[]>(() => (
  props.kind === 'left' ? ['leftFront'] : props.kind === 'right' ? ['rightFront'] : ['leftFront', 'rightFront']
));
const askedRatio = computed(() => {
  const n = askedViews.value.length;
  return `${n * JOYCON_BARE_SIZE.width + (n - 1) * JOYCON_BARE_SIZE.gap} / ${JOYCON_BARE_SIZE.height}`;
});

const inputs = computed(() => [...props.parts.keys()].map((c) => ({ id: String(c), label: '' })));
const partOf = computed(() => new Map([...props.parts].map(([c, p]) => [String(c), p])));
const byChannel = computed(() => controlsByChannel(props.mapping));
const isStick = (n: string): n is ControlName => n in t.guided.sticks;
const does = (i: { id: string }) => (byChannel.value.get(Number(i.id)) ?? [])
  .map((n) => (isStick(n) ? t.guided.sticks[n] : inputDoes(props.mapping, n, Number(i.id)))).join(', ');

const moved = useMovedInputs(() => props.mapping).channels;
/** Where each stick is drawn, and what is lit: the player's own (raw axes), or as asked. */
const now = computed(() => {
  const live = new Map<string, number>(), lit = new Set<string>();
  const { asked } = props;
  for (const [c, part] of props.parts) {
    const side = part.startsWith('left-') && part !== 'left-sl' && part !== 'left-sr' ? 0
      : part.startsWith('right-') && part !== 'right-sl' && part !== 'right-sr' ? 1 : null;
    if (!asked) {
      if (side !== null) live.set(String(c), raw.value[c] ?? 0);
      if (moved.value.has(c)) lit.add(String(c));
    } else if (side !== null) {
      const axis = part.endsWith('x') ? 'x' : 'y';
      if (props.kind === 'pair') {
        const axes = sticksFor(asked.mode)[side];
        const at = toStick(axes, asked.controls)[axis];
        live.set(String(c), axis === 'x' ? at : -at);
        if (asked.all || axes[axis] === asked.hot) lit.add(String(c));
      } else {
        const at = axis === 'x' ? asked.controls.roll : -asked.controls.pitch;
        live.set(String(c), at);
        if (asked.all || asked.hot === 'roll' || asked.hot === 'pitch') lit.add(String(c));
      }
    }
  }
  return { live, lit };
});

const svg = computed(() => joyconSvg(props.kind, inputs.value, partOf.value, does, {
  live: now.value.live, highlight: now.value.lit, panel: false, dpad: t.setupScreen.dpad,
  ...(props.asked
    ? { bare: askedViews.value, lit: props.asked.all ? '#6fd0ff' : '#ff8a3d' }
    : { titles: t.setupScreen.joyconViews, lit: '#3ecf8e' }),
}));
</script>

<template><div class="joycon-drawing" aria-hidden="true" :class="{ face: asked }" :style="asked && { aspectRatio: askedRatio }" v-html="svg" /></template>

<style scoped>
.joycon-drawing { width: 100%; }
.joycon-drawing :deep(svg) { display: block; max-height: 100%; }
.joycon-drawing :deep(*) { cursor: default !important; }
.face { width: auto; height: var(--art, 30cqh); max-width: 100%; flex: none; }
</style>
