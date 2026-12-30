<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { DEFAULT_STICK_MODE, sticksFor, toStick, type StickMode } from '@f-light/core/input';
import type { OsdPlacement, Units } from '@f-light/core/settings';
import { t } from '../../i18n';
import { RADIO_SHAPE, RADIO_TILT } from '../../render/radioView';
import { controls, radioScreen, status } from '../live';
import { createDroneFrames } from './droneFrame';
import { drawDroneOsd, SMALL_ROWS } from './droneOsd';
import { stickReach } from '../stickReach';
import type { Box } from './arrowPlace';
import { carried, defaultRadio, keepIn, placedRadio, savedRadio, sized, usualWidth, type Point } from './radioPlace';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/** aircraft: its id. stickMode: which control each of the radio's gimbals moves; they follow the controls being flown.
 *  place: where the player put it for this window shape, if they did. */
const props = defineProps<{ aircraft: string; units: Units; stickMode?: StickMode; place?: OsdPlacement }>();
/** The player moved or sized it; undefined: back to its default. */
const emit = defineEmits<{ place: [place: OsdPlacement | undefined] }>();
const held = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
function gimbals() {
  const axes = sticksFor(props.stickMode ?? DEFAULT_STICK_MODE);
  for (let i = 0; i < held.length; i++) toStick(axes[i], controls, held[i]);
  return held;
}

// The aircraft's OSD comes with the video, as from its flight controller. A few times a second is
// as often as anyone reads it; the horizon with it.
const osd = ref<HTMLCanvasElement>(), OSD_MS = 66;
/** The least height of a row of its text, px: on a phone's small screen fewer rows, still readable. More where the pixels are large. */
const ROW = devicePixelRatio < 1.5 ? 12 : 10.3;
const frames = createDroneFrames();
let next = 0, drawnAt = 0;
function drawOsd(now: number) {
  next = requestAnimationFrame(drawOsd);
  settle(now);
  const c = osd.value, ctx = c?.getContext('2d');
  if (!c || !ctx || now - drawnAt < OSD_MS) return;
  drawnAt = now;
  // Sharp at the size it is drawn at, in half steps: a pinch does not make a new canvas each time. Its CSS size is
  // that size too: browsers draw what leans at its CSS size, so one enlarged by the radio's scale alone is blurred.
  const width = at.width, height = width * RADIO_SHAPE, step = Math.ceil(2 * width / usual) / 2;
  const wide = Math.round(usual * step * devicePixelRatio), high = Math.round(usual * step * RADIO_SHAPE * devicePixelRatio);
  if (c.width !== wide || c.height !== high) {
    c.width = wide; c.height = high;
    c.style.setProperty('--w', `${usual * step}px`);
    c.style.setProperty('--shrink', `${1 / step}`);
  }
  ctx.setTransform(wide / width, 0, 0, high / height, 0, 0);
  drawDroneOsd(ctx, width, height, frames(props.aircraft, props.units, false), Math.min(SMALL_ROWS, height / ROW));
}

// Analog video: clear near the pilot, then snow that thickens with distance, as a small
// video transmitter's picture breaks up: from CLEAR of the way to the flying area's edge, where
// the picture is lost. So the edge is where a pilot flying by the video must turn back anyway.
const CLEAR = 0.25, MOST = 0.95;
const snow = computed(() => MOST * Math.max(0, Math.min(1, (status.reach - CLEAR) / (1 - CLEAR))));

// Where it is. The screen grows as the aircraft goes away and is harder to see itself: slowly at first and at the
// end, and gliding, also when the aircraft jumps back; from the usual size, or from the one the player gave it, which
// is saved as it would be with the aircraft near. at is what the renderer draws by: written here alone, so nobody reads the layout.
const GROWN = 1.4, FROM = 60, OVER = 340, GLIDE_MS = 350, STICKS_MS = 1000;
const at = { x: 0, y: 0, width: 0 };
const root = ref<HTMLElement>();
/** sticks: with the room beside them where a finger takes the stick. */
let area: Box = { left: 0, top: 0, right: 0, bottom: 0 }, sticks: Box[] = [], usual = 1, grown = 1, sticksAt = 0, settledAt = 0;
const wanted = () => {
  const far = Math.max(0, Math.min(1, (status.distance - FROM) / OVER));
  return 1 + (GROWN - 1) * far * far * (3 - 2 * far);
};
function put(to: Readonly<typeof at>) {
  if (to.x === at.x && to.y === at.y && to.width === at.width) return;
  Object.assign(at, to);
  const by = at.width / usual;
  root.value!.style.transform = `translate(${at.x - at.width / 2}px, ${at.y - at.width * RADIO_SHAPE / 2}px) scale(${by})`;
}
/** To the player's place, or the default one. */
const place = () => put(props.place?.scale ? placedRadio(props.place, area, usual * grown, sticks) : defaultRadio(area, innerWidth, innerHeight, grown));
/** Every frame, reading no layout; the sticks, which come and go, once a second. */
function settle(now: number) {
  const dt = Math.min(100, now - settledAt), to = wanted();
  settledAt = now;
  if (now - sticksAt > STICKS_MS) {
    sticksAt = now;
    const by = stickReach();
    sticks = [...document.querySelectorAll('.sticks > *')].map((s) => s.getBoundingClientRect())
      .map((r) => ({ left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by }));
    if (!fingers.length && !sizing) place();
  }
  if (Math.abs(to - grown) < 0.001) return;
  grown += (to - grown) * (1 - Math.exp(-dt / GLIDE_MS));
  if (!fingers.length && !sizing) place();
}
/** The window or the OSD's area changed: in portrait it ends above the sticks and below a lesson's card. */
function measure() {
  const osdArea = root.value?.closest('.osd');
  if (!osdArea) return;
  area = osdArea.getBoundingClientRect();
  usual = usualWidth(innerWidth, innerHeight);
  root.value!.style.setProperty('--w', `${usual}px`);
  at.width = 0; // the same place may be another scale now
  place();
}
const resized = new ResizeObserver(measure);
watch(() => props.place, place);

// Fingers and the mouse. One carries the radio, two size it; the second may land on the view just beside it, as the
// radio is small on a phone. Two taps bring back the default. Nothing here reaches the view, so it does not turn.
interface Finger extends Point { id: number }
const TAP = 8, TAP_MS = 300, TWICE_MS = 350, BESIDE = 60, WHEEL = 0.0015, WHEEL_LINE = 33, WHEEL_DONE_MS = 300;
/** The fingers on it now; and where they and the radio were when the last one came or went. */
let fingers: Finger[] = [], from: Finger[] = [], start = { ...at };
let moved = false, downAt = 0, tappedAt = -Infinity, sizing = 0;
function regrip() {
  from = fingers.map((f) => ({ ...f }));
  start = { ...at };
}
function down(e: PointerEvent) {
  if (e.button !== 0 || fingers.length > 1 || fingers.some((f) => f.id === e.pointerId)) return;
  if (!fingers.length) { moved = false; downAt = e.timeStamp; }
  fingers.push({ id: e.pointerId, x: e.clientX, y: e.clientY });
  root.value!.setPointerCapture(e.pointerId);
  regrip();
}
/** On the document, after the sticks had their choice of it on the window (VirtualStick.vue). */
function beside(e: PointerEvent) {
  if (e.pointerType !== 'touch' || fingers.length !== 1 || !(e.target instanceof HTMLCanvasElement)) return;
  if (Math.abs(e.clientX - at.x) > at.width / 2 + BESIDE || Math.abs(e.clientY - at.y) > at.width * RADIO_SHAPE / 2 + BESIDE) return;
  e.stopPropagation(); // or it would look around
  down(e);
}
function move(e: PointerEvent) {
  const f = fingers.find((x) => x.id === e.pointerId);
  if (!f) return;
  f.x = e.clientX; f.y = e.clientY;
  if (!moved && fingers.length < 2 && Math.hypot(f.x - from[0].x, f.y - from[0].y) < TAP) return;
  moved = true;
  put(keepIn(carried(start, from, fingers, usual * grown), area, sticks));
}
function up(e: PointerEvent) {
  if (!fingers.some((f) => f.id === e.pointerId)) return;
  fingers = fingers.filter((f) => f.id !== e.pointerId);
  regrip();
  if (fingers.length) { moved = true; return; }
  if (moved) return save();
  if (e.type !== 'pointerup' || e.timeStamp - downAt > TAP_MS) return;
  if (e.timeStamp - tappedAt > TWICE_MS) { tappedAt = e.timeStamp; return; }
  tappedAt = -Infinity;
  clearTimeout(sizing);
  sizing = 0;
  grown = wanted();
  if (props.place) emit('place', undefined);
  else place();
}
function save() {
  tappedAt = -Infinity;
  emit('place', savedRadio(at, area, usual * grown));
}
/** The wheel over it sizes it round the pointer; kept once it rests. */
function wheel(e: WheelEvent) {
  const by = Math.exp(-e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : 1) * WHEEL), point = { x: e.clientX, y: e.clientY };
  put(keepIn(sized(at, by, point, point, usual * grown), area, sticks));
  regrip();
  clearTimeout(sizing);
  sizing = window.setTimeout(() => { sizing = 0; if (!fingers.length) save(); }, WHEEL_DONE_MS);
}

// The renderer draws the radio (render/radioScreen.ts), its screen with the onboard video in the
// .screen box, under this element, so nothing may paint behind the screen. Its body goes on below,
// partly off the window. Only one radio is drawn at a time.
const screen = ref<HTMLElement>();
let shown: typeof radioScreen.value = null;
onMounted(() => {
  radioScreen.value = shown = { box: screen.value!, at, gimbals };
  resized.observe(root.value!.closest('.osd')!);
  addEventListener('resize', measure);
  document.addEventListener('pointerdown', beside, { capture: true });
  grown = wanted();
  measure();
  next = requestAnimationFrame(drawOsd);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(next);
  clearTimeout(sizing);
  resized.disconnect();
  removeEventListener('resize', measure);
  document.removeEventListener('pointerdown', beside, { capture: true });
  if (radioScreen.value === shown) radioScreen.value = null;
});
</script>

<template>
  <div
    ref="root" class="radio"
    @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up" @lostpointercapture="up" @wheel.prevent.stop="wheel"
  >
    <div ref="screen" class="screen" role="img" :aria-label="t.osd.items.radioScreen" />
    <canvas ref="osd" class="video-osd" :style="{ transform: `translate(-50%, -50%) scale(var(--shrink)) ${RADIO_TILT}` }" aria-hidden="true" />
    <div v-if="snow > 0" class="snow" :style="{ transform: RADIO_TILT, opacity: snow }" aria-hidden="true" />
    <div class="hold top" data-covers />
    <div class="hold body" />
  </div>
</template>

<style scoped>
/* Everything scales with --w, the screen's usual width; script moves and sizes it. Under the other elements: their
   buttons go first. */
.radio { position: fixed; left: 0; top: 0; z-index: -1; transform-origin: 0 0; }
/* The radio's outline as drawn: what takes the fingers. */
.hold { position: absolute; pointer-events: auto; touch-action: none; cursor: grab; user-select: none; }
.hold:active { cursor: grabbing; }
.top { inset: -7% -11% -12%; clip-path: polygon(5% 0, 95% 0, 100% 100%, 0 100%); }
.body { inset: 129% -84% auto; height: 292%; clip-path: polygon(18% 0, 82% 0, 89% 13%, 100% 100%, 0 100%, 11% 13%); }
/* The OSD and the snow each lean with the screen: in one leaning box, the blend would draw both at 100 % and blur them. */
/* Analog snow over the video: an SVG noise tile, jumped about a few times a second. */
.snow {
  position: absolute; inset: 0; pointer-events: none; mix-blend-mode: screen;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.2' numOctaves='1' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 1'/%3E%3C/filter%3E%3Crect width='96' height='96' filter='url(%23n)'/%3E%3C/svg%3E");
  animation: snow 0.4s steps(4) infinite;
}
@keyframes snow { to { background-position: 37px 61px; } }
@media (prefers-reduced-motion: reduce) { .snow { animation: none; } }
.video-osd { position: absolute; left: 50%; top: 50%; width: var(--w); height: calc(var(--w) * 5 / 9); }
.screen { width: var(--w); aspect-ratio: 9 / 5; }
</style>
