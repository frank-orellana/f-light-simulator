<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { toStick, type ControlName, type StickAxes } from '@f-light/core/input';
import type { KeyAction } from '@f-light/core/keys';
import type { ControlHint, SpeedState, SteerCue } from '@f-light/core/training';
import { t } from '../i18n';
import { keyHints, keyLabel } from './keyHints';
import { controls } from './live';
import { stickReach } from './stickReach';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/**
 * One on-screen stick. It shows the controls as the sim reads them (keyboard, controller or
 * touch combined), or the finger while touched. touchable: false shows without taking input,
 * e.g. in a screen that only shows the sticks. Elevator back (nose up) shows the stick pulled down.
 * keyed: show the keys around the stick, lit when a lesson asks for them (the keyboard is flying).
 */
const props = defineProps<{
  axes: StickAxes;
  touchable: boolean;
  /** The lesson step's controls (controlHint, then alsoHints): the first on this stick shows. */
  hints?: readonly ControlHint[];
  speedState?: SpeedState | null;
  steerCue?: SteerCue | null;
  keyed?: boolean;
}>();
const emit = defineEmits<{ move: [x: number, y: number] }>();

type GuideX = 'left' | 'right' | 'horizontal';
type GuideY = 'up' | 'down' | 'vertical';

const throttleSpeed = computed<SpeedState | null>(() =>
  props.axes.y === 'throttle' ? (props.speedState ?? null) : null);

const steerMatch = computed(() =>
  props.steerCue && props.steerCue.control === props.axes.x ? props.steerCue : null);

const guideX = computed<GuideX | null>(() => {
  if (steerMatch.value) return steerMatch.value.direction > 0 ? 'right' : 'left';
  const h = props.hints?.find((x) => x.control === props.axes.x);
  if (!h) return null;
  return h.direction === 0 ? 'horizontal' : h.direction > 0 ? 'right' : 'left';
});

const guideY = computed<GuideY | null>(() => {
  // If this is the throttle stick and the tutorial says we are going too fast, point down.
  if (throttleSpeed.value === 'high') return 'down';
  const h = props.hints?.find((x) => (x.control === 'collective' ? 'throttle' : x.control) === props.axes.y);
  const control = h?.control === 'collective' ? 'throttle' : h?.control;
  if (!h) return null;
  // When target taxi speed is already reached, hide the "throttle up" arrow so the pilot holds steady.
  if (control === 'throttle' && h.direction > 0 && throttleSpeed.value === 'ok') return null;
  // Pitch positive (nose up / pull back) moves the stick DOWN; throttle positive moves it UP.
  const stickSign = props.axes.y === 'pitch' ? -h.direction : h.direction;
  return stickSign === 0 ? 'vertical' : stickSign > 0 ? 'up' : 'down';
});

const hasWarn = computed(() => throttleSpeed.value === 'high' || steerMatch.value?.severity === 'warn');

const keyHighlighted = (side: 'left' | 'right' | 'up' | 'down') => {
  if (side === 'left' || side === 'right') {
    return guideX.value === 'horizontal' || guideX.value === side;
  }
  return guideY.value === 'vertical' || guideY.value === side;
};

let pointer: number | null = null;
const stick = ref<HTMLElement>();
const finger = ref<{ x: number; y: number } | null>(null);
const shown = computed(() => finger.value ?? toStick(props.axes, controls));
/** The throttle stays where it is left; the other axes spring back to the centre. */
const springY = computed(() => props.axes.y !== 'throttle');

/** The keys moving each control: [stick left or down, stick right or up]. */
const KEYS: Record<ControlName, [KeyAction, KeyAction]> = {
  yaw: ['yawLeft', 'yawRight'], roll: ['rollLeft', 'rollRight'],
  throttle: ['throttleDown', 'throttleUp'], pitch: ['noseUp', 'noseDown'],
};
const keys = computed(() => {
  const { x, y } = props.axes;
  return { left: KEYS[x][0], right: KEYS[x][1], down: KEYS[y][0], up: KEYS[y][1] };
});

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

function track(e: PointerEvent) {
  if (e.pointerId !== pointer) return;
  const r = stick.value!.getBoundingClientRect();
  finger.value = {
    x: clamp(((e.clientX - r.left) / r.width) * 2 - 1),
    y: clamp(1 - ((e.clientY - r.top) / r.height) * 2),
  };
  emit('move', finger.value.x, finger.value.y);
}
function down(e: PointerEvent) {
  if (pointer !== null || !props.touchable) return;
  pointer = e.pointerId;
  stick.value!.setPointerCapture(e.pointerId);
  track(e);
}
const away = (e: PointerEvent, r: DOMRect) => Math.max(r.left - e.clientX, e.clientX - r.right, r.top - e.clientY, e.clientY - r.bottom);
/** This near the flaps' buttons, px, a finger meant them: missed on the approach, they must not put the nose down. */
const FLAPS = 20;
/** The view, or the radio drawn over it, which may lie beside the stick. */
const onView = (at: EventTarget | null) => at instanceof HTMLCanvasElement || (at instanceof Element && !!at.closest('.radio'));
/** A finger set down on the view just beside the stick means the stick, not to look around (platform/zoom.ts): buttons there still work. */
function beside(e: PointerEvent) {
  if (e.pointerType !== 'touch' || pointer !== null || !props.touchable || !onView(e.target)) return;
  if (away(e, stick.value!.getBoundingClientRect()) > stickReach()) return;
  if ([...document.querySelectorAll('.flaps-lever')].some((b) => away(e, b.getBoundingClientRect()) < FLAPS)) return;
  e.stopPropagation(); // or Babylon takes it for the canvas, and it looks around too
  down(e);
}
onMounted(() => addEventListener('pointerdown', beside, { capture: true }));
onBeforeUnmount(() => removeEventListener('pointerdown', beside, { capture: true }));
/**
 * Let go: the pointer lifted, was cancelled, or the stick lost hold of it without either (a
 * browser can move a capture elsewhere, the Quest's with its controllers' pointers). Without
 * the last, the stick stayed held and took no new touch until both sticks were let go.
 */
function up(e: PointerEvent) {
  if (e.pointerId !== pointer) return;
  pointer = null;
  emit('move', 0, springY.value ? 0 : finger.value?.y ?? 0);
  finger.value = null;
}
</script>

<template>
  <div class="wrap" :class="{ keyed: keyed && keyHints }">
    <div
      ref="stick" class="stick"
      :class="{
        touchable,
        guided: (!!guideX || !!guideY) && !hasWarn && throttleSpeed !== 'ok',
        speedOk: throttleSpeed === 'ok' && !hasWarn,
        speedHigh: hasWarn,
      }"
      role="group"
      :aria-label="`${t.controls[axes.y]} / ${t.controls[axes.x]}`"
      @pointerdown.prevent="down" @pointermove="track" @pointerup="up" @pointercancel="up" @lostpointercapture="up"
    >
      <svg v-if="guideX" class="guide" :class="[guideX, { warn: steerMatch?.severity === 'warn' }]" viewBox="0 0 100 100" aria-hidden="true">
        <template v-if="guideX === 'horizontal'">
          <path d="M22 50 H78 M32 40 L20 50 L32 60 M68 40 L80 50 L68 60" />
          <circle class="ghost" cx="50" cy="50" r="8" />
        </template>
        <template v-else-if="guideX === 'right'">
          <path d="M46 50 H80 M68 40 L80 50 L68 60" />
          <circle class="ghost" cx="50" cy="50" r="8" />
        </template>
        <template v-else-if="guideX === 'left'">
          <path d="M54 50 H20 M32 40 L20 50 L32 60" />
          <circle class="ghost" cx="50" cy="50" r="8" />
        </template>
      </svg>
      <svg v-if="guideY" class="guide" :class="[guideY, { warn: throttleSpeed === 'high' }]" viewBox="0 0 100 100" aria-hidden="true">
        <template v-if="guideY === 'vertical'">
          <path d="M50 22 V78 M40 32 L50 20 L60 32 M40 68 L50 80 L60 68" />
          <circle class="ghost" cx="50" cy="50" r="8" />
        </template>
        <template v-else-if="guideY === 'up'">
          <path d="M50 56 V20 M40 32 L50 20 L60 32" />
          <circle class="ghost" cx="50" cy="50" r="8" />
        </template>
        <template v-else-if="guideY === 'down'">
          <path d="M50 44 V80 M40 68 L50 80 L60 68" />
          <circle class="ghost" cx="50" cy="50" r="8" />
        </template>
      </svg>
      <div class="knob" :style="{ left: `${(shown.x + 1) * 50}%`, top: `${(1 - shown.y) * 50}%` }" />
    </div>
    <template v-if="keyed && keyHints">
      <kbd v-for="(action, side) in keys" :key="side" :class="[side, { active: keyHighlighted(side) }]" aria-hidden="true">{{ keyLabel(keyHints[action]) }}</kbd>
    </template>
  </div>
</template>

<style scoped>
.wrap { position: relative; }
.wrap.keyed { padding: 26px 28px; } /* clear of the knob at the edges */
.stick {
  position: relative; width: min(38vw, 160px); aspect-ratio: 1; border-radius: 16px;
  background: #0006; border: 2px solid #fff8; touch-action: none; user-select: none;
}
.stick.touchable { cursor: grab; }
/* Landscape: a quarter bigger to fly with, within half the height on a short phone. */
@media (orientation: landscape) {
  .stick.touchable { width: min(38vw, 200px, 50vh); }
}
.stick.guided {
  border-color: #ff9a2e;
  box-shadow: 0 0 0 2px #ff9a2e44, 0 0 18px #ff9a2e55;
}
.stick.speedOk {
  border-color: #5ee07e;
  background: #14362288;
  box-shadow: 0 0 0 2px #5ee07e44, 0 0 18px #5ee07e55;
}
.stick.speedHigh {
  border-color: #ff5c5c;
  background: #3a141488;
  box-shadow: 0 0 0 2px #ff5c5c44, 0 0 18px #ff5c5c55;
}
.stick.speedHigh .guide.warn { stroke: #ff7a7a; }
.stick.speedHigh .guide.warn .ghost { fill: #ff5c5c99; }
.guide {
  position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none;
  fill: none; stroke: #ffaa44; stroke-width: 4.5; stroke-linecap: round; stroke-linejoin: round;
}
.guide .ghost { fill: #ff9a2e88; stroke: none; }
.guide.horizontal .ghost { animation: slide-h 1.4s ease-in-out infinite; }
.guide.vertical .ghost { animation: slide-v 1.4s ease-in-out infinite; }
.guide.right .ghost { animation: slide-r 1.2s ease-out infinite; }
.guide.left .ghost { animation: slide-l 1.2s ease-out infinite; }
.guide.up .ghost { animation: slide-u 1.2s ease-out infinite; }
.guide.down .ghost { animation: slide-d 1.2s ease-out infinite; }
@keyframes slide-h { 0%, 100% { transform: translateX(-22px); } 50% { transform: translateX(22px); } }
@keyframes slide-v { 0%, 100% { transform: translateY(-22px); } 50% { transform: translateY(22px); } }
@keyframes slide-r { 0% { transform: translateX(0); opacity: 0.9; } 100% { transform: translateX(26px); opacity: 0; } }
@keyframes slide-l { 0% { transform: translateX(0); opacity: 0.9; } 100% { transform: translateX(-26px); opacity: 0; } }
@keyframes slide-u { 0% { transform: translateY(10px); opacity: 0.9; } 100% { transform: translateY(-26px); opacity: 0; } }
@keyframes slide-d { 0% { transform: translateY(-10px); opacity: 0.9; } 100% { transform: translateY(26px); opacity: 0; } }
kbd.active { color: #ffaa44; border-color: #ffaa44; opacity: 1; background: #ff9a2e22; }
.stick::before, .stick::after { content: ''; position: absolute; background: #fff3; pointer-events: none; }
.stick::before { left: 50%; top: 0; bottom: 0; width: 1px; }
.stick::after { top: 50%; left: 0; right: 0; height: 1px; }
.knob {
  position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px;
  border-radius: 50%; background: #fffc; pointer-events: none;
}
/* A phone on its side: a little smaller, to hide less of the view. */
@media (orientation: landscape) and (max-height: 500px) {
  .stick.touchable { width: min(38vw, 184px, 46vh); }
  .knob { width: 40px; height: 40px; margin: -20px 0 0 -20px; }
}
/* With a mouse the sticks are mostly a display: smaller, to hide less of the view. */
@media (pointer: fine) {
  .stick { width: 96px; border-radius: 10px; }
  .knob { width: 22px; height: 22px; margin: -11px 0 0 -11px; }
}
/* On an upright phone two of them with their keys were wider than the screen: half of it each, less the sides, the keys' room and the border. */
@media (pointer: coarse) {
  .keyed .stick, .keyed .stick.touchable { width: min(38vw, 160px, 50vw - 78px); }
}
kbd { position: absolute; margin: 0; color: #fff; text-shadow: 0 1px 2px #000; font-size: 10px; }
.up { top: 0; left: 50%; transform: translateX(-50%); }
.down { bottom: 0; left: 50%; transform: translateX(-50%); }
.left { left: 0; top: 50%; transform: translateY(-50%); }
.right { right: 0; top: 50%; transform: translateY(-50%); }
</style>
