<script setup lang="ts">
import { ref, type Component } from 'vue';
import {
  OSD_ITEMS, type Orientation, type OsdItem, type OsdPlacement, type OsdSettings,
} from '@f-light/core/settings';
import { t } from '../../i18n';
import { status } from '../live';
import { placementAt, placementOf, placementStyle, useCanRotate, useOrientation } from './layout';
import OsdAttitude from './OsdAttitude.vue';
import OsdFlightData from './OsdFlightData.vue';
import OsdPerformance from './OsdPerformance.vue';
import OsdSticks from './OsdSticks.vue';

/** editing: elements can be dragged; each drop emits move for the current window shape. */
const props = defineProps<{ osd: OsdSettings; editing: boolean }>();
const emit = defineEmits<{
  move: [orientation: Orientation, item: OsdItem, placement: OsdPlacement];
  reset: [orientation: Orientation];
  done: [];
}>();

const ELEMENTS: Record<OsdItem, Component> = {
  flightData: OsdFlightData, attitude: OsdAttitude, sticks: OsdSticks, performance: OsdPerformance,
};
const orientation = useOrientation();
const canRotate = useCanRotate(orientation);

const area = ref<HTMLElement>();
const dragged = ref<{ item: OsdItem; placement: OsdPlacement }>();
let grab: { el: HTMLElement; dx: number; dy: number; moved: boolean } | undefined;

const placement = (item: OsdItem) =>
  (dragged.value?.item === item ? dragged.value.placement : placementOf(props.osd, orientation.value, item));

function pick(item: OsdItem, e: PointerEvent) {
  if (!props.editing) return;
  const el = e.currentTarget as HTMLElement;
  const r = el.getBoundingClientRect();
  grab = { el, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
  el.setPointerCapture(e.pointerId);
  dragged.value = { item, placement: placement(item) };
}
function drag(e: PointerEvent) {
  if (!grab || !dragged.value) return;
  const box = area.value!.getBoundingClientRect();
  grab.moved = true;
  dragged.value = {
    item: dragged.value.item,
    placement: placementAt(e.clientX - grab.dx - box.left, e.clientY - grab.dy - box.top, grab.el.getBoundingClientRect(), box),
  };
}
function drop() {
  // A tap is not a move: only dragged elements leave the default layout.
  if (grab?.moved && dragged.value) emit('move', orientation.value, dragged.value.item, dragged.value.placement);
  grab = undefined;
  dragged.value = undefined;
}
</script>

<template>
  <div ref="area" class="osd" :class="{ editing }" :style="{ '--osd-bg': `rgba(0, 0, 0, ${osd.opacity})` }">
    <template v-for="item in OSD_ITEMS" :key="item">
      <div
        v-if="osd.show[item]" class="item" :style="placementStyle(placement(item))"
        @pointerdown="pick(item, $event)" @pointermove="drag" @pointerup="drop" @pointercancel="drop"
      >
        <component :is="ELEMENTS[item]" :osd="osd" />
      </div>
    </template>
    <div v-if="status.crashed && !editing" class="crash" role="alert">{{ t.crashed }}</div>

    <div v-if="editing" class="toolbar">
      <p>{{ t.osd.layoutHint }}</p>
      <p v-if="canRotate" class="orientation">{{ t.osd.editingLayout[orientation] }}</p>
      <div>
        <button @click="emit('reset', orientation)">{{ t.osd.resetLayout }}</button>
        <button class="done" @click="emit('done')">{{ t.osd.done }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.osd {
  position: fixed; pointer-events: none; z-index: 1;
  top: max(8px, env(safe-area-inset-top)); bottom: max(8px, env(safe-area-inset-bottom));
  left: max(8px, env(safe-area-inset-left)); right: max(8px, env(safe-area-inset-right));
  color: #fff; font: 13px/1.4 system-ui, sans-serif;
  text-shadow: 0 1px 2px #000; /* readable with a clear background */
}
.osd.editing { z-index: 6; }
.item { position: absolute; padding: 6px 8px; border-radius: 8px; background: var(--osd-bg); }
.editing .item {
  pointer-events: auto; touch-action: none; cursor: grab; user-select: none;
  outline: 2px dashed #6cf; outline-offset: 2px;
}
.editing .item:active { cursor: grabbing; }
.crash {
  position: absolute; left: 50%; top: 40%; transform: translate(-50%, -50%);
  padding: 8px 14px; border-radius: 8px; background: #000a; color: #ff8080;
  font-weight: 700; font-size: 16px;
}
.toolbar {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  pointer-events: auto; text-align: center; padding: 12px 16px; border-radius: 12px;
  background: #141a22e6; box-shadow: 0 8px 30px #0009; max-width: min(320px, 90%);
}
.toolbar p { margin: 0 0 8px; }
.orientation { color: #9ab; font-size: 12px; }
.toolbar div { display: flex; gap: 8px; justify-content: center; }
.toolbar button {
  font: inherit; color: inherit; cursor: pointer; min-height: 36px; padding: 0 14px;
  border-radius: 8px; border: 1px solid #fff3; background: #ffffff14;
}
.toolbar .done { border: 0; background: #2a8cff; font-weight: 600; }
</style>
