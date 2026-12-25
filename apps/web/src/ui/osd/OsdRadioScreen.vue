<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { inUnits, osdClock } from '@f-light/core/instruments';
import { DEFAULT_STICK_MODE, sticksFor, toStick, type StickMode } from '@f-light/core/input';
import type { Units } from '@f-light/core/settings';
import { t } from '../../i18n';
import { controls, radioScreen, status } from '../live';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/**
 * telemetry: an airplane's, along the screen's bottom as an EdgeTX radio shows its sensors:
 * the flight pack's volts and current, height, speed and the timer.
 */
/** stickMode: which control each of the radio's gimbals moves; they follow the controls being flown. */
const props = defineProps<{ telemetry?: boolean; units?: Units; stickMode?: StickMode }>();
/** Each gimbal's stick end, as a CSS offset from its centre (x right, y down, in the gimbal's radii). */
const gimbals = computed(() => sticksFor(props.stickMode ?? DEFAULT_STICK_MODE).map((axes) => {
  const p = toStick(axes, controls);
  return { transform: `translate(${(p.x * 70).toFixed(1)}%, ${(-p.y * 70).toFixed(1)}%)` };
}));
const sensors = computed(() => {
  if (!props.telemetry) return [];
  const u = inUnits(props.units ?? 'metric'), alt = u.height(status.height), spd = u.speed(status.speed);
  return [
    ...(status.volts > 0 ? [`${t.osd.telemetry.volts} ${status.volts.toFixed(1)}V`, `${t.osd.telemetry.current} ${status.amps.toFixed(1)}A`] : []),
    `${t.osd.telemetry.alt} ${alt.value.toFixed(0)}${alt.unit}`,
    `${t.osd.telemetry.speed} ${spd.value.toFixed(0)}${spd.unit}`,
    osdClock(status.flyTime),
  ];
});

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

// A small screen mounted on top of the radio in the pilot's hands. The radio's body hangs
// below it, mostly off the bottom of the window and behind the on-screen sticks.
// The renderer draws the onboard camera into the .screen box, under this element, so
// nothing may paint behind the screen. Only one radio screen is drawn at a time.
const screen = ref<HTMLElement>();
onMounted(() => { radioScreen.value = screen.value!; });
onBeforeUnmount(() => {
  if (radioScreen.value === screen.value) radioScreen.value = null;
});
</script>

<template>
  <div class="radio" :style="{ transform: `scale(${size})` }">
    <div class="bezel">
      <div ref="screen" class="screen" role="img" :aria-label="t.osd.items.radioScreen" />
      <div v-if="snow > 0" class="snow" :style="{ opacity: snow }" aria-hidden="true" />
      <div v-if="sensors.length" class="tele"><span v-for="(v, i) in sensors" :key="i">{{ v }}</span></div>
    </div>
    <div class="mount" />
    <div class="body">
      <i class="switch left" /><i class="switch right" />
      <i v-for="(g, i) in gimbals" :key="i" class="gimbal" :class="i ? 'right' : 'left'" aria-hidden="true"><b :style="g" /></i>
    </div>
  </div>
</template>

<style scoped>
/* Everything scales with --w, the screen's width. --peek: how much of the body shows under
   the screen; the rest continues down, off the window. In portrait the body is hidden
   behind the sticks, so the screen sits right above them. */
.radio {
  --w: min(200px, 22vw, 34vh);
  --peek: calc(var(--w) * 0.3);
  --body: #2c3037;
  display: flex; flex-direction: column; align-items: center;
  padding-bottom: var(--peek); position: relative;
  transform-origin: bottom; transition: transform 1s ease-out;
}
@media (orientation: portrait) {
  .radio { --w: min(160px, 38vw, 20vh); --peek: 0px; }
}
/* The bezel is a border, not a background: the screen must stay see-through. */
.bezel { border: 4px solid #111316; border-radius: 6px; box-shadow: 0 2px 6px #0008; position: relative; }
/* Analog snow over the video: an SVG noise tile, jumped about a few times a second. */
.snow {
  position: absolute; inset: 0; pointer-events: none; mix-blend-mode: screen;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.2' numOctaves='1' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 1'/%3E%3C/filter%3E%3Crect width='96' height='96' filter='url(%23n)'/%3E%3C/svg%3E");
  animation: snow 0.4s steps(4) infinite;
}
@keyframes snow { to { background-position: 37px 61px; } }
@media (prefers-reduced-motion: reduce) { .snow { animation: none; } }
/* EdgeTX-style telemetry over the video's bottom edge: small, white on a dark band. */
.tele {
  position: absolute; left: 0; right: 0; bottom: 0; display: flex; flex-wrap: wrap; justify-content: space-between;
  gap: 0 6px; padding: 1px 4px; background: #000a; color: #fff;
  font: 600 calc(var(--w) * 0.055)/1.3 ui-monospace, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums;
}
.screen { width: var(--w); aspect-ratio: 16 / 9; }
.mount { width: calc(var(--w) * 0.18); height: calc(var(--w) * 0.05); background: #1a1c20; }
.body {
  position: absolute; top: 100%; left: 50%; width: calc(var(--w) * 2.2); height: 100vh;
  transform: translate(-50%, calc(-1 * var(--peek)));
  background: linear-gradient(#3a3f47, var(--body) 6%, #1f2226 30%);
  clip-path: polygon(14% 0, 86% 0, 100% 25%, 100% 100%, 0 100%, 0 25%); /* sloped shoulders */
}
/* Toggle switches on the radio's shoulders. */
.switch {
  position: absolute; top: calc(var(--w) * 0.03); width: calc(var(--w) * 0.04); height: calc(var(--w) * 0.12);
  border-radius: 2px; background: #9aa1ab;
}
.switch.left { left: 18%; transform: rotate(-12deg); }
.switch.right { right: 18%; transform: rotate(12deg); }
/* The two gimbals, under the shoulders: a dark well with the stick's end moving in it, as the
   controls being flown move it (so a keyboard or gamepad pilot sees the radio's sticks too). */
.gimbal {
  position: absolute; top: calc(var(--w) * 0.05); width: calc(var(--w) * 0.24); aspect-ratio: 1;
  border-radius: 50%; background: radial-gradient(#15171a 55%, #2a2e35); box-shadow: inset 0 1px 3px #000c;
  display: grid; place-items: center;
}
.gimbal.left { left: 22%; }
.gimbal.right { right: 22%; }
.gimbal b {
  width: 32%; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #c9ced6, #6d737c);
  box-shadow: 0 1px 2px #000a;
}
</style>
