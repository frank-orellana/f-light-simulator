<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AircraftSpec } from '@f-light/core/aircraft';
import { putOn, turntable, type Turntable } from './turntable';
import { t } from '../i18n';

/** The aircraft on a turntable, turning slowly by itself: drag to turn it. The slot: buttons over it. */
const props = defineProps<{ aircraft: AircraftSpec; name: string }>();
/** loading: an aircraft is on its way (true), or is in and drawn, or will not be: no 3D here, or closed before (false). */
const emit = defineEmits<{ loading: [on: boolean, aircraft?: AircraftSpec] }>();

const holder = ref<HTMLElement>();
const loading = ref(true);
let table: Turntable | undefined;
let observer: ResizeObserver | undefined;
let drag: { x: number; y: number } | undefined;

onMounted(() => {
  try {
    table = turntable();
  } catch (e) {
    emit('loading', false);
    throw e;
  }
  holder.value!.append(table.canvas);
  table.onLoading = (on) => {
    loading.value = on;
    emit('loading', on, props.aircraft);
  };
  putOn(table, props.aircraft);
  table.onLoading(table.loading);
  table.preview.setShown(true);
  observer = new ResizeObserver(() => table?.preview.resize());
  observer.observe(holder.value!);
});
onBeforeUnmount(() => {
  if (loading.value) emit('loading', false);
  observer?.disconnect();
  // Another screen's turntable may have taken it over already: then it is not ours to stop.
  if (!table || table.canvas.parentElement !== holder.value) return;
  table.onLoading = undefined;
  table.preview.setShown(false);
  table.canvas.remove();
});
watch(() => props.aircraft, (a) => { if (table) putOn(table, a); });

function down(e: PointerEvent) {
  drag = { x: e.clientX, y: e.clientY };
  table?.preview.hold(true);
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function move(e: PointerEvent) {
  if (!drag) return;
  table?.preview.turn((e.clientX - drag.x) * 0.012, (e.clientY - drag.y) * 0.01);
  drag = { x: e.clientX, y: e.clientY };
}
function up() {
  if (!drag) return;
  drag = undefined;
  table?.preview.hold(false);
}
</script>

<template>
  <div class="stage">
    <div
      ref="holder" class="holder" role="img" :aria-label="t.previewLabel(name)"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up"
    />
    <div v-if="loading" class="loading" role="status">
      <span class="spinner" aria-hidden="true" />{{ t.loadingModel }}
    </div>
    <span v-else class="drag">{{ t.dragToRotate }}</span>
    <slot />
  </div>
</template>

<style scoped>
.stage {
  position: relative; flex: 1 0 220px; border-radius: 14px;
  background: radial-gradient(ellipse at 50% 60%, #22364a, #101a24 70%);
}
.holder { position: absolute; inset: 0; touch-action: none; cursor: grab; }
.holder:active { cursor: grabbing; }
.holder :deep(canvas) { width: 100%; height: 100%; display: block; }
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
</style>
