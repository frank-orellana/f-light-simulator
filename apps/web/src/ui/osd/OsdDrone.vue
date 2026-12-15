<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { BETAFLIGHT_MODES, droneHorizon, osdClock } from '@f-light/core/instruments';
import { t } from '../../i18n';
import { status } from '../live';
import { drawDroneOsd } from './droneOsd';
import { useOrientation } from './layout';

/**
 * A drone's Betaflight-style OSD on a canvas (droneOsd.ts), redrawn every frame. Its shape
 * follows the screen's: wide in landscape, narrower in portrait. scale: the element's size in
 * the layout, so the canvas is drawn sharp at that size rather than stretched. name: the craft
 * name shown at the top.
 */
const props = defineProps<{ scale?: number; name?: string }>();
const SIZE = { landscape: [360, 200], portrait: [260, 220] } as const;
const orientation = useOrientation();
const canvas = ref<HTMLCanvasElement>();
let frame = 0;
// mAh drawn, counted from the current while the flight timer runs; back to 0 when it restarts.
let drawn = 0, lastTime = 0;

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
  const { pitch, roll } = droneHorizon(status.orientation);
  const battery = status.volts > 0;
  if (status.flyTime < lastTime) drawn = 0;
  drawn += status.amps * Math.max(0, status.flyTime - lastTime) / 3.6; // A·s to mAh
  lastTime = status.flyTime;
  drawDroneOsd(ctx, w, h, {
    pitch, roll,
    volts: battery ? status.volts : undefined,
    amps: battery ? status.amps : undefined,
    drawn: battery ? drawn : undefined,
    mode: status.assist && BETAFLIGHT_MODES[status.assist],
    name: props.name,
    time: osdClock(status.flyTime),
    warning: status.turtle ? t.osd.drone.crashFlip : battery && status.charge < 0.2 ? t.osd.drone.lowBattery : undefined,
    blink: Math.floor(performance.now() / 400) % 2 === 0,
  });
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
