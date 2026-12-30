<script setup lang="ts">
// A saved flight played again (App.vue, replay): play and pause, a bar to look for a moment, and two
// handles round the piece to keep, as when cutting a video before sending it. The bar shows how high
// it flew, and where it crashed.
import { computed, ref } from 'vue';
import { RECORDING_STRIDE, recordingSpan, type FlightRecording } from '@f-light/core/flightRecording';
import { t } from '../i18n';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)
const props = defineProps<{ recording: FlightRecording }>();
/** The moment shown, and the piece's ends: on the recording's clock, s. */
const at = defineModel<number>('at', { required: true });
const from = defineModel<number>('from', { required: true });
const to = defineModel<number>('to', { required: true });
const playing = defineModel<boolean>('playing', { required: true });
const emit = defineEmits<{ save: []; close: [] }>();

/** The shortest piece, and how far an arrow key moves, s. */
const LEAST = 1, KEY_STEP = 0.5;
const span = computed(() => recordingSpan(props.recording));
const share = (time: number) => 100 * (time - span.value[0]) / (span.value[1] - span.value[0]);
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const whole = computed(() => from.value <= span.value[0] && to.value >= span.value[1]);

/** Its height along the bar, as a shape 100 wide and 100 tall. */
const heights = computed(() => {
  const s = props.recording.samples, count = s.length / RECORDING_STRIDE, points = 150;
  const list = Array.from({ length: points + 1 }, (_, i) => {
    const k = Math.round(i / points * (count - 1)) * RECORDING_STRIDE;
    return [share(s[k]), s[k + 2]];
  });
  const low = Math.min(...list.map(([, y]) => y)), tall = Math.max(5, Math.max(...list.map(([, y]) => y)) - low);
  return `M0 100 ${list.map(([x, y]) => `L${x.toFixed(2)} ${(92 - 80 * (y - low) / tall).toFixed(1)}`).join(' ')} L100 100Z`;
});

type Part = 'at' | 'from' | 'to';
const bar = ref<HTMLElement>();
let held: Part | undefined;
/** Moves one of the three; the moment shown goes with an end that is moved, so that it is seen. */
function move(part: Part, time: number) {
  const [first, last] = span.value;
  if (part === 'from') at.value = from.value = Math.max(first, Math.min(to.value - LEAST, time));
  else if (part === 'to') at.value = to.value = Math.min(last, Math.max(from.value + LEAST, time));
  else at.value = Math.max(from.value, Math.min(to.value, time));
}
function drag(e: PointerEvent) {
  if (!held || !bar.value) return;
  const { left, width } = bar.value.getBoundingClientRect(), [first, last] = span.value;
  move(held, first + (last - first) * Math.max(0, Math.min(1, (e.clientX - left) / width)));
}
function hold(part: Part, e: PointerEvent) {
  held = part;
  playing.value = false;
  bar.value?.setPointerCapture(e.pointerId);
  if (part === 'at') drag(e);
}
function key(part: Part, e: KeyboardEvent) {
  const way = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
  if (!way) return;
  e.preventDefault();
  e.stopPropagation(); // the arrows fly too
  playing.value = false;
  move(part, { at, from, to }[part].value + way * KEY_STEP);
}
function toggle() {
  if (!playing.value && at.value >= to.value) at.value = from.value;
  playing.value = !playing.value;
}
</script>

<template>
  <section class="replay" data-covers :aria-label="t.recording.replay">
    <button class="play" :aria-label="playing ? t.recording.pause : t.recording.play" @click="toggle">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="playing ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5l11 7-11 7z'" /></svg>
    </button>
    <div
      ref="bar" class="bar" @pointerdown="hold('at', $event)" @pointermove="drag" @pointerup="held = undefined" @pointercancel="held = undefined"
    >
      <svg class="heights" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path :d="heights" /></svg>
      <i v-for="e in recording.events.filter((e) => e.kind === 'crash')" :key="e.t" class="crash" :style="{ left: `${share(e.t)}%` }" :title="t.recording.crash" />
      <div class="off" :style="{ left: 0, width: `${share(from)}%` }" />
      <div class="off" :style="{ right: 0, width: `${100 - share(to)}%` }" />
      <div class="piece" :style="{ left: `${share(from)}%`, right: `${100 - share(to)}%` }" />
      <div
        class="now" role="slider" tabindex="0" :style="{ left: `${share(at)}%` }" :aria-label="t.recording.moment"
        :aria-valuemin="0" :aria-valuemax="span[1] - span[0]" :aria-valuenow="at - span[0]" :aria-valuetext="clock(at - span[0])" @keydown="key('at', $event)"
      />
      <div
        v-for="end in (['from', 'to'] as const)" :key="end" class="end" :class="end" role="slider" tabindex="0"
        :style="{ left: `${share(end === 'from' ? from : to)}%` }" :aria-label="t.recording[end]" :aria-valuemin="0" :aria-valuemax="span[1] - span[0]"
        :aria-valuenow="(end === 'from' ? from : to) - span[0]" :aria-valuetext="clock((end === 'from' ? from : to) - span[0])"
        @pointerdown.stop="hold(end, $event)" @keydown="key(end, $event)"
      />
    </div>
    <span class="time">{{ clock(at - from) }} / {{ clock(to - from) }}</span>
    <button @click="emit('save')">{{ whole ? t.recording.save : t.recording.savePiece }}</button>
    <button :aria-label="t.recording.close" :title="t.recording.close" @click="emit('close')">✕</button>
  </section>
</template>

<style scoped>
.replay {
  position: fixed; z-index: 8; left: 50%; bottom: max(12px, env(safe-area-inset-bottom)); transform: translateX(-50%);
  display: flex; align-items: center; gap: 10px; width: min(860px, calc(100% - 24px)); box-sizing: border-box; padding: 10px 12px;
  border-radius: 12px; background: #0b1016e6; color: #eef3f7; font: 600 14px/1.2 system-ui, sans-serif;
}
button {
  flex: none; min-width: 40px; min-height: 40px; padding: 0 12px; font: inherit; color: inherit; background: #17222e;
  border: 1px solid #ffffff40; border-radius: 8px; cursor: pointer;
}
.play { padding: 0; }
.play svg { display: block; width: 24px; margin: auto; fill: currentColor; }
.time { flex: none; font-variant-numeric: tabular-nums; }
.bar { position: relative; flex: 1; min-width: 0; height: 44px; margin: 0 12px; border-radius: 6px; background: #17222e; touch-action: none; cursor: pointer; }
.heights { position: absolute; inset: 0; width: 100%; height: 100%; }
.heights path { fill: #4f83a6; }
.off { position: absolute; top: 0; bottom: 0; background: #0b1016c0; }
.piece { position: absolute; top: 0; bottom: 0; box-sizing: border-box; border: solid #ffd166; border-width: 3px 0; pointer-events: none; }
.crash { position: absolute; top: 0; bottom: 0; width: 3px; margin-left: -1px; background: #ff5a4d; }
.now { position: absolute; top: -4px; bottom: -4px; width: 3px; margin-left: -1px; border-radius: 2px; background: #fff; pointer-events: none; }
/* Wider to hold than they look. */
.end { position: absolute; top: 0; bottom: 0; width: 14px; background: #ffd166; cursor: ew-resize; touch-action: none; }
.end.from { transform: translateX(-100%); border-radius: 6px 0 0 6px; }
.end.to { border-radius: 0 6px 6px 0; }
.end::before { content: ''; position: absolute; inset: -8px -12px; }
.end::after { content: ''; position: absolute; left: 6px; top: 32%; bottom: 32%; width: 2px; background: #0b1016; }
@media (max-width: 620px) {
  .replay { flex-wrap: wrap; justify-content: space-between; }
  .bar { order: -1; flex: 1 0 calc(100% - 28px); margin: 0 14px; }
}
</style>
