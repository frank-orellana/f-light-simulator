<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { Units } from '@f-light/core/settings';
import { t } from '../../i18n';
import { createDroneFrames } from './droneFrame';
import { drawDroneOsd } from './droneOsd';
import { useOrientation } from './layout';

/**
 * The OSD of a drone's or RC helicopter's FPV view on a canvas (droneOsd.ts), redrawn every frame. Its shape
 * follows the screen's: wide in landscape, narrower in portrait. scale: the element's size in
 * the layout, so the canvas is drawn sharp at that size rather than stretched.
 */
const props = defineProps<{ scale?: number; aircraft: string; units: Units }>();
const SIZE = { landscape: [360, 200], portrait: [260, 220] } as const;
const orientation = useOrientation();
const canvas = ref<HTMLCanvasElement>();
let frame = 0;
const frames = createDroneFrames();

function draw() {
  frame = requestAnimationFrame(draw);
  const c = canvas.value;
  const ctx = c?.getContext('2d');
  if (!c || !ctx) return;
  const [w, h] = SIZE[orientation.value];
  const density = devicePixelRatio * (props.scale ?? 1);
  const width = Math.round(w * density), height = Math.round(h * density);
  if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
  ctx.setTransform(density, 0, 0, density, 0, 0);
  drawDroneOsd(ctx, w, h, frames(props.aircraft, props.units));
}
onMounted(draw);
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<template>
  <canvas
    ref="canvas" :style="{ width: `${SIZE[orientation][0]}px`, height: `${SIZE[orientation][1]}px` }"
    role="img" :aria-label="t.osd.items.droneOsd"
  />
</template>

<style scoped>
canvas { display: block; }
</style>
