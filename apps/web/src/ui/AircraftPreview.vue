<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AircraftSpec } from '@f-light/core/aircraft';
import { createPreview, type Preview } from '../render/preview';
import { t } from '../i18n';

/** The aircraft on a turntable: drag to turn it, or the buttons (keyboard). */
const props = defineProps<{ aircraft: AircraftSpec; name: string }>();

const canvas = ref<HTMLCanvasElement>();
const loading = ref(true);
let preview: Preview | undefined;
let observer: ResizeObserver | undefined;
let drag: { x: number; y: number } | undefined;

onMounted(() => {
  preview = createPreview(canvas.value!, (on) => { loading.value = on; });
  preview.show(props.aircraft);
  observer = new ResizeObserver(() => preview?.resize());
  observer.observe(canvas.value!);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  preview?.dispose();
});
watch(() => props.aircraft, (a) => preview?.show(a));

function down(e: PointerEvent) {
  drag = { x: e.clientX, y: e.clientY };
  preview?.hold(true);
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function move(e: PointerEvent) {
  if (!drag) return;
  preview?.turn((e.clientX - drag.x) * 0.012, (e.clientY - drag.y) * 0.01);
  drag = { x: e.clientX, y: e.clientY };
}
function up() {
  if (!drag) return;
  drag = undefined;
  preview?.hold(false);
}
</script>

<template>
  <div class="stage">
    <canvas
      ref="canvas" role="img" :aria-label="t.previewLabel(name)"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up"
    />
    <div v-if="loading" class="loading" role="status">
      <span class="spinner" aria-hidden="true" />{{ t.loadingModel }}
    </div>
    <span v-else class="drag">{{ t.dragToRotate }}</span>
    <div class="turn">
      <button :aria-label="t.rotateLeft" :title="t.rotateLeft" @click="preview?.turn(-0.5, 0)">↺</button>
      <button :aria-label="t.rotateRight" :title="t.rotateRight" @click="preview?.turn(0.5, 0)">↻</button>
    </div>
  </div>
</template>

<style scoped>
.stage {
  position: relative; flex: 1 0 220px; border-radius: 14px;
  background: radial-gradient(ellipse at 50% 60%, #22364a, #101a24 70%);
}
canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: grab; }
canvas:active { cursor: grabbing; }
.drag { position: absolute; left: 12px; top: 10px; font-size: 13px; color: #a9bac9; pointer-events: none; }
.loading {
  position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 10px; font-size: 13px; color: #a9bac9; pointer-events: none;
}
.spinner {
  width: 28px; height: 28px; border-radius: 50%; border: 3px solid #2c3d4e; border-top-color: #ff8a3d;
  animation: spin 0.9s linear infinite;
}
@keyframes spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 3s; } }
.turn { position: absolute; right: 8px; bottom: 8px; display: flex; gap: 6px; }
.turn button {
  width: 44px; min-height: 44px; font: inherit; font-size: 20px; color: inherit; cursor: pointer;
  border: 1px solid #2c3d4e; background: #17222ecc; border-radius: 10px;
}
</style>
