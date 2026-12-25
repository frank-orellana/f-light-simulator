<script setup lang="ts">
// A T.Flight HOTAS One drawn (core hotasSvg.ts) in the controller setup, as PadDrawing.vue draws an
// Xbox-style pad: what each part does, lit as it is pressed or moved; or its views alone, showing
// which control the calibration asks for.
import { computed } from 'vue';
import { controlsByChannel, hatDirection, type ControlName, type Controls, type Mapping } from '@f-light/core/input';
import type { LiveValue } from '@f-light/core/controllers/drawing';
import type { HotasChannel, HotasPart } from '@f-light/core/controllers/hotasParts';
import { hotasSvg, type HotasView } from '@f-light/core/controllers/hotasSvg';
import { t } from '../i18n';
import { inputDoes } from './auxValue';
import { raw } from './live';
import { useMovedInputs } from './movedInputs';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

const props = defineProps<{
  /** Which part each raw channel is (core hotasPartsByChannel). */
  parts: ReadonlyMap<number, HotasChannel>;
  mapping: Mapping;
  /** Its views alone, the stick and throttle going as these controls do. */
  asked?: { controls: Controls; hot: ControlName | null; all: boolean };
}>();

/** The control each part flies when the calibration asks for it. */
const CONTROL: Partial<Record<HotasPart, ControlName>> = { roll: 'roll', pitch: 'pitch', twist: 'yaw', throttle: 'throttle' };
/** The view that shows a control best: the calibration has room for it, not for all four. */
const VIEW: Record<ControlName, HotasView> = { throttle: 'throttleThumb', yaw: 'stickRear', roll: 'stickRear', pitch: 'stickSide' };
const askedViews = computed<HotasView[]>(() => (props.asked?.hot ? [VIEW[props.asked.hot]] : ['throttleThumb', 'stickRear', 'stickSide']));

const inputs = computed(() => [...props.parts.keys()].map((c) => ({ id: String(c), label: '' })));
const partOf = computed(() => new Map([...props.parts].map(([c, { part }]) => [String(c), part])));
const byChannel = computed(() => controlsByChannel(props.mapping));
const isStick = (n: string): n is ControlName => n in t.guided.sticks;
const does = (i: { id: string }) => (byChannel.value.get(Number(i.id)) ?? [])
  .map((n) => (isStick(n) ? t.guided.sticks[n] : inputDoes(props.mapping, n, Number(i.id)))).join(', ');

const moved = useMovedInputs(() => props.mapping).channels;
/** Where each part is drawn (as core drawing.ts reads it), and what is lit: the player's own, or
 *  as asked. */
const now = computed(() => {
  const live = new Map<string, LiveValue>(), lit = new Set<string>();
  const { asked } = props;
  for (const [c, { part, sign }] of props.parts) {
    const id = String(c);
    if (!asked) {
      const read = raw.value[c] ?? 0, v = read * sign;
      if (part === 'hat') {
        const d = hatDirection(read);
        live.set(id, { x: d.x, y: -d.y });
      } else if (part === 'throttle') live.set(id, (v + 1) / 2);
      else if (part === 'roll' || part === 'pitch' || part === 'rocker') live.set(id, v);
      if (moved.value.has(c)) lit.add(id);
      continue;
    }
    const control = CONTROL[part];
    if (!control) continue;
    if (part === 'roll') live.set(id, asked.controls.roll);
    if (part === 'pitch') live.set(id, asked.controls.pitch); // back is nose up, more of both
    if (part === 'throttle') live.set(id, asked.controls.throttle);
    if (asked.all || control === asked.hot) lit.add(id);
  }
  return { live, lit };
});
const svg = computed(() => hotasSvg(inputs.value, partOf.value, does, {
  live: now.value.live, highlight: now.value.lit, panel: false,
  ...(props.asked ? { bare: askedViews.value, lit: props.asked.all ? '#6fd0ff' : '#ff8a3d' } : { titles: t.setupScreen.hotasViews, lit: '#3ecf8e' }),
}));
</script>

<template><div class="hotas-drawing" aria-hidden="true" :class="{ face: asked }" :style="asked && { aspectRatio: `${askedViews.length} / 1` }" v-html="svg" /></template>

<style scoped>
.hotas-drawing { width: 100%; }
.hotas-drawing :deep(svg) { display: block; max-height: 100%; }
.hotas-drawing :deep(*) { cursor: default !important; }
.face { width: auto; height: var(--art, 30cqh); max-width: 100%; flex: none; }
</style>
