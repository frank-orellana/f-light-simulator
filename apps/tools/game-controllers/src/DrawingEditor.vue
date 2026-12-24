<script setup lang="ts">
// The drawing editor: drag each input to where it is on the controller, give it a short name,
// or take it off the drawing. Nothing is saved until Save; each changed input is saved once.
import { computed, reactive, ref } from 'vue';
import { DRAWING, controllerSvg, drawnLabel } from '@f-light/core/controllers/drawing';
import type { KnownInput } from '@f-light/core/controllers/db';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import type { ControllerType } from '@f-light/core/profile';
import { t } from './i18n';
import Modal from './Modal.vue';

const props = defineProps<{ type: ControllerType; modelName: string; inputs: KnownInput[]; busy: boolean }>();
const emit = defineEmits<{ saveMany: [list: [RecordKind, AnyRecord][]]; close: [] }>();
const tr = t.controllerDb;
const ux = tr.ux;

/** Changes not saved yet, by input id: its place (null: off the drawing) and short name. */
const draft = reactive(new Map<string, { at?: { x: number; y: number } | null; short?: string }>());
const edited = computed(() => props.inputs.map((i) => {
  const d = draft.get(i.id);
  if (!d) return i;
  const at = d.at === undefined ? i.at : d.at ?? undefined;
  const short = d.short === undefined ? i.short : d.short.trim() || undefined;
  return { ...i, at, short };
}));
const changed = computed(() => edited.value.filter((i, n) => {
  const was = props.inputs[n]!;
  return i.at?.x !== was.at?.x || i.at?.y !== was.at?.y || (i.short ?? '') !== (was.short ?? '');
}));
const selected = ref<string>();
const svg = computed(() => controllerSvg(props.type, edited.value, { selected: selected.value, style: false }));
const change = (id: string, part: { at?: { x: number; y: number } | null; short?: string }) => draft.set(id, { ...draft.get(id), ...part });

// Dragging: the point under the pointer in the drawing's own units, whole numbers inside its box.
const box = ref<HTMLDivElement>();
let dragging: { ids: string[]; moved: boolean } | null = null;
function toDrawing(e: PointerEvent) {
  const el = box.value?.querySelector('svg');
  const m = el?.getScreenCTM();
  if (!el || !m) return null;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
  return { x: Math.round(p.x), y: Math.round(p.y) };
}
function down(e: PointerEvent) {
  const id = (e.target as Element).closest('[data-input]')?.getAttribute('data-input');
  if (!id) { selected.value = undefined; return; }
  selected.value = id;
  const input = edited.value.find((i) => i.id === id);
  // Both axes of a stick are one mark: they move together.
  const ids = input?.kind === 'stick' && input.at
    ? edited.value.filter((i) => i.kind === 'stick' && i.at?.x === input.at!.x && i.at?.y === input.at!.y).map((i) => i.id) : [id];
  dragging = { ids, moved: false };
  box.value?.setPointerCapture(e.pointerId);
  e.preventDefault();
}
function move(e: PointerEvent) {
  if (!dragging) return;
  const p = toDrawing(e);
  if (!p) return;
  dragging.moved = true;
  // Dropped under the drawing: off it again, back in the row of inputs with no place.
  const at = p.y > DRAWING.height + 6 ? null : { x: Math.min(DRAWING.width, Math.max(0, p.x)), y: Math.min(DRAWING.height, Math.max(0, p.y)) };
  for (const id of dragging.ids) change(id, { at });
}
function up(e: PointerEvent) {
  if (box.value?.hasPointerCapture(e.pointerId)) box.value.releasePointerCapture(e.pointerId);
  dragging = null;
}
/** Arrow keys nudge the selected input by one, or ten with Shift. */
function nudge(e: KeyboardEvent) {
  const i = edited.value.find((x) => x.id === selected.value);
  const step = e.shiftKey ? 10 : 1;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (!i?.at || !d) return;
  e.preventDefault();
  change(i.id, { at: { x: Math.min(DRAWING.width, Math.max(0, i.at.x + d[0]!)), y: Math.min(DRAWING.height, Math.max(0, i.at.y + d[1]!)) } });
}

const modal = ref<InstanceType<typeof Modal>>();
function save() {
  emit('saveMany', changed.value.map((i) => ['input', i]));
  modal.value?.close();
}
</script>

<template>
  <Modal ref="modal" :title="ux.drawingEditor" :subtitle="modelName" wide @close="emit('close')">
    <p class="small muted">{{ ux.drawingEditorHelp }}</p>
    <div ref="box" class="drawing editor" tabindex="0" :aria-label="ux.drawingEditor"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @keydown="nudge" v-html="svg" />
    <ul class="channel-list editor-list">
      <li v-for="i in edited" :key="i.id" :class="{ sel: selected === i.id }" @click="selected = i.id">
        <strong class="grow">{{ i.label }}</strong>
        <span class="small muted">{{ tr.kinds[i.kind] }}</span>
        <input :value="draft.get(i.id)?.short ?? i.short ?? ''" maxlength="8" :placeholder="drawnLabel({ ...i, short: undefined })"
          :aria-label="ux.shortName" :title="tr.tips.shortName" style="width: 80px" @input="change(i.id, { short: ($event.target as HTMLInputElement).value })">
        <span v-if="!i.at" class="pill plain" :title="ux.notOnDrawingTip">{{ ux.notOnDrawing }}</span>
        <button v-else type="button" class="sm ghost" :title="tr.tips.offDrawing" @click.stop="change(i.id, { at: null })">{{ ux.offDrawing }}</button>
      </li>
    </ul>
    <template #footer>
      <span class="small muted grow">{{ ux.changedCount(changed.length) }}</span>
      <button type="button" :title="tr.tips.cancel" @click="modal?.close()">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="!changed.length || busy" :title="tr.tips.saveDrawing" @click="save">{{ ux.saveDrawing }}</button>
    </template>
  </Modal>
</template>
