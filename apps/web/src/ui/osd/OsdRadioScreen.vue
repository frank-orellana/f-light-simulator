<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { DEFAULT_STICK_MODE, sticksFor, toStick, type StickMode } from '@f-light/core/input';
import type { Units } from '@f-light/core/settings';
import { t } from '../../i18n';
import { controls, radioScreen, status } from '../live';
import { createDroneFrames } from './droneFrame';
import { drawDroneOsd, SMALL_ROWS } from './droneOsd';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/** aircraft: its id. stickMode: which control each of the radio's gimbals moves; they follow the controls being flown. */
const props = defineProps<{ aircraft: string; units: Units; stickMode?: StickMode }>();
const held = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
function gimbals() {
  const axes = sticksFor(props.stickMode ?? DEFAULT_STICK_MODE);
  for (let i = 0; i < held.length; i++) toStick(axes[i], controls, held[i]);
  return held;
}

// The aircraft's OSD comes with the video, as from its flight controller. A few times a second is
// as often as anyone reads it; the horizon with it.
const osd = ref<HTMLCanvasElement>(), OSD_MS = 66;
const frames = createDroneFrames();
let next = 0, drawnAt = 0;
function drawOsd(now: number) {
  next = requestAnimationFrame(drawOsd);
  const c = osd.value, ctx = c?.getContext('2d');
  if (!c || !ctx || now - drawnAt < OSD_MS) return;
  drawnAt = now;
  const width = c.clientWidth, height = c.clientHeight, density = devicePixelRatio * GROWN;
  const wide = Math.round(width * density), high = Math.round(height * density);
  if (c.width !== wide || c.height !== high) { c.width = wide; c.height = high; }
  ctx.setTransform(density, 0, 0, density, 0, 0);
  drawDroneOsd(ctx, width, height, frames(props.aircraft, props.units, false), SMALL_ROWS);
}

// Analog video: clear near the pilot, then snow that thickens with distance, as a small
// video transmitter's picture breaks up: from CLEAR of the way to the flying area's edge, where
// the picture is lost. So the edge is where a pilot flying by the video must turn back anyway.
const CLEAR = 0.25, MOST = 0.95;
const snow = computed(() => MOST * Math.max(0, Math.min(1, (status.reach - CLEAR) / (1 - CLEAR))));
/**
 * The screen grows as the aircraft goes away and is harder to see itself: slowly at first and at
 * the end, and in small steps that the CSS glides between, also when the aircraft jumps back.
 */
const GROWN = 1.5, FROM = 60, OVER = 340;
const size = computed(() => {
  const far = Math.max(0, Math.min(1, (status.distance - FROM) / OVER));
  return 1 + (GROWN - 1) * Math.round(40 * far * far * (3 - 2 * far)) / 40;
});

// The renderer draws the radio (render/radioScreen.ts), its screen with the onboard video in the
// .screen box, under this element, so nothing may paint behind the screen. Its body goes on below,
// partly off the window. Only one radio is drawn at a time.
const screen = ref<HTMLElement>();
let shown: typeof radioScreen.value = null;
onMounted(() => {
  radioScreen.value = shown = { box: screen.value!, gimbals };
  next = requestAnimationFrame(drawOsd);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(next);
  if (radioScreen.value === shown) radioScreen.value = null;
});
</script>

<template>
  <div class="radio" :style="{ transform: `scale(${size})` }">
    <div ref="screen" class="screen" role="img" :aria-label="t.osd.items.radioScreen" />
    <canvas ref="osd" class="video-osd" aria-hidden="true" />
    <div v-if="snow > 0" class="snow" :style="{ opacity: snow }" aria-hidden="true" />
  </div>
</template>

<style scoped>
/* Everything scales with --w, the screen's width. --peek: how much of the radio shows under the
   screen, down to its sticks; the rest is off the window. The screen grows upwards, and the body
   down. On a low window and in portrait the player's sticks are beside or over the body: less of it. */
.radio {
  --w: min(200px, 22vw, 34vh);
  --peek: calc(var(--w) * 0.95);
  position: relative; margin-bottom: var(--peek);
  transform-origin: bottom; transition: transform 1s ease-out;
}
@media (max-height: 500px) { .radio { --peek: calc(var(--w) * 0.3); } }
@media (orientation: portrait) { .radio { --w: min(160px, 38vw, 20vh); --peek: 0px; } }
/* Analog snow over the video: an SVG noise tile, jumped about a few times a second. */
.snow {
  position: absolute; inset: 0; pointer-events: none; mix-blend-mode: screen;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.2' numOctaves='1' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 1'/%3E%3C/filter%3E%3Crect width='96' height='96' filter='url(%23n)'/%3E%3C/svg%3E");
  animation: snow 0.4s steps(4) infinite;
}
@keyframes snow { to { background-position: 37px 61px; } }
@media (prefers-reduced-motion: reduce) { .snow { animation: none; } }
.video-osd { position: absolute; inset: 0; width: 100%; height: 100%; }
.screen { width: var(--w); aspect-ratio: 9 / 5; }
</style>
