<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import type { Units } from '@f-light/core/settings';
import { t } from '../../i18n';
import { status } from '../live';
import { createDroneFrames } from './droneFrame';
import { drawDroneOsd } from './droneOsd';
import { DRONE_OSD as SIZE, useOrientation } from './layout';

/**
 * The OSD of a drone's or RC helicopter's FPV view on a canvas (droneOsd.ts), redrawn with every frame of the game. Its shape
 * follows the screen's: wide in landscape, narrower in portrait. scale: the element's size in
 * the layout, so the canvas is drawn sharp at that size rather than stretched.
 */
const props = defineProps<{ scale?: number; aircraft: string; units: Units }>();
const orientation = useOrientation();
const canvas = ref<HTMLCanvasElement>();
const frames = createDroneFrames();

function draw() {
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
// A new attitude comes with each of the game's frames, which a frame limit makes fewer than the screen's.
watch([() => status.orientation, orientation, () => props.scale, () => props.aircraft, () => props.units], draw, { flush: 'post' });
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
