<script setup lang="ts">
const props = defineProps<{ x: number; y: number; springY: boolean; label: string }>();
const emit = defineEmits<{ move: [x: number, y: number] }>();
let pointer: number | null = null;

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

function track(e: PointerEvent) {
  if (e.pointerId !== pointer) return;
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  emit('move',
    clamp(((e.clientX - r.left) / r.width) * 2 - 1),
    clamp(1 - ((e.clientY - r.top) / r.height) * 2));
}
function down(e: PointerEvent) {
  if (pointer !== null) return;
  pointer = e.pointerId;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  track(e);
}
function up(e: PointerEvent) {
  if (e.pointerId !== pointer) return;
  pointer = null;
  emit('move', 0, props.springY ? 0 : props.y); // throttle stays where it was left
}
</script>

<template>
  <div
    class="stick" role="group" :aria-label="label"
    @pointerdown.prevent="down" @pointermove="track" @pointerup="up" @pointercancel="up"
  >
    <div class="knob" :style="{ left: `${(x + 1) * 50}%`, top: `${(1 - y) * 50}%` }" />
  </div>
</template>

<style scoped>
.stick {
  position: relative; width: min(38vw, 160px); aspect-ratio: 1; border-radius: 16px;
  background: #0006; border: 2px solid #fff8; touch-action: none; user-select: none;
}
.knob {
  position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px;
  border-radius: 50%; background: #fffc; pointer-events: none;
}
</style>
