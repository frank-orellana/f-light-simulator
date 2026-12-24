<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AircraftSpec } from '@f-light/core/aircraft';
import { putOn, turntable, type Turntable } from './turntable';
import { t } from '../i18n';
import { reportError } from '../platform/telemetry';
import { describeError } from '../platform/errors';
import { afterSeen } from '../platform/seen';

/** The aircraft on a turntable, turning slowly by itself: drag to turn it. The slot: buttons over it. */
const props = defineProps<{ aircraft: AircraftSpec; name: string }>();
/** loading: an aircraft is on its way (true), or is in and drawn, or will not be: no 3D here, or closed before (false). */
const emit = defineEmits<{ loading: [on: boolean, aircraft?: AircraftSpec] }>();

const holder = ref<HTMLElement>();
const loading = ref(true);
const failed = ref(false);
/** Still loading after STUCK_MS on screen (hidden, a page draws nothing, so nothing gets in): something hangs (a stale cache, a browser bug); a reload is offered. */
const STUCK_MS = 30_000;
const stuck = ref(false);
let stopTimer: (() => void) | undefined;
watch(loading, (on) => {
  stopTimer?.();
  stopTimer = undefined;
  stuck.value = false;
  if (on) stopTimer = afterSeen(STUCK_MS, () => {
    stuck.value = true;
    reportError({ level: 'error', code: 'load_stuck', message: `aircraft preview ${props.aircraft.id}: waits for ${table?.preview.waitsFor() ?? 'its page'}`, source: 'preview' });
  });
}, { immediate: true });
const reload = () => location.reload();
let table: Turntable | undefined;
let observer: ResizeObserver | undefined;
let drag: { x: number; y: number } | undefined;

onMounted(() => {
  try {
    table = turntable();
  } catch (e) {
    failed.value = true;
    loading.value = false;
    emit('loading', false);
    reportError({ level: 'error', code: 'webgl_unavailable', message: describeError(e), source: 'preview' });
    return;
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
  stopTimer?.();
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
  if (!table) return;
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
      <template v-if="stuck">
        <span>{{ t.loadingStuck }}</span>
        <button type="button" class="reload" @click="reload">{{ t.reload }}</button>
      </template>
    </div>
    <div v-else-if="failed" class="loading" role="alert">
      <span>{{ t.graphicsError }}</span>
      <button type="button" class="reload" @click="reload">{{ t.reload }}</button>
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
.reload {
  pointer-events: auto; padding: 8px 16px; border-radius: 10px; border: 1px solid #2c3d4e;
  background: #1b2a39; color: #e8eef4; font: inherit; font-weight: 600; cursor: pointer;
}
.spinner {
  width: 28px; height: 28px; border-radius: 50%; border: 3px solid #2c3d4e; border-top-color: #ff8a3d;
  animation: spin 0.9s linear infinite;
}
@keyframes spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 3s; } }
</style>
