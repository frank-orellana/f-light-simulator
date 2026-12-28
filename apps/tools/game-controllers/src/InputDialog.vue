<script setup lang="ts">
// One input of a controller: its name, kind, positions, place and what it does in the game. The same
// in every layout and mapping of the controller; which channel it arrives on is each mapping's
// (ChannelDialog.vue).
import { computed, reactive, ref, watch } from 'vue';
import { FACT_STATUSES, INPUT_KINDS, type FactStatus, type KnownInput } from '@f-light/core/controllers/db';
import { drawnLabel } from '@f-light/core/controllers/drawing';
import type { GamepadPart } from '@f-light/core/controllers/gamepadParts';
import { t } from './i18n';
import { withAction } from './records';
import Modal from './Modal.vue';
import ActionChip from './ActionChip.vue';
import AddAction from './AddAction.vue';
import type { PickedAction } from './ui';

const props = defineProps<{
  input: KnownInput; modelName: string; busy: boolean;
  /** How many mappings, in how many layouts, a change here applies to. */
  mappings: number; layouts: number;
  /** Which part of a gamepad it is (gamepadParts). */
  part?: GamepadPart;
  /** It is the first or the last in the list. */
  first: boolean; last: boolean;
}>();
const emit = defineEmits<{
  save: [input: KnownInput];
  move: [by: -1 | 1];
  remove: [];
  close: [];
}>();
const tr = t.controllerDb;
const ux = tr.ux;
const HAND: FactStatus[] = ['guessed', 'looked_up'];

// --- Its default actions: saved at once, as in the table.
const addAction = (action: PickedAction) => emit('save', withAction(props.input, action));
const dropAction = (name: string) => emit('save', { ...props.input, actions: props.input.actions.filter((a) => a.name !== name) });

// --- The control itself.
const letGoOf = (i: KnownInput): '' | 'back' | 'stays' => {
  const v = i.kind === 'stick' ? i.selfCentring : i.momentary;
  return v === undefined ? '' : v ? 'back' : 'stays';
};
const form = reactive({ label: '', short: '', kind: 'button' as KnownInput['kind'], positions: 2, where: '', x: '', y: '', status: 'guessed' as FactStatus, stick: '', axis: '', letGo: '' as '' | 'back' | 'stays' });
const formSnapshot = (i: KnownInput) => ({
  label: i.label, short: i.short?.trim() ?? '', kind: i.kind,
  positions: i.positions ?? 2, where: i.where ?? '', x: i.at ? String(i.at.x) : '', y: i.at ? String(i.at.y) : '',
  status: i.status, stick: i.stick ?? '', axis: i.axis ?? '', letGo: letGoOf(i),
});
const savedForm = ref('');
watch(() => props.input, (i) => {
  const next = formSnapshot(i);
  const snapshot = JSON.stringify(next);
  if (snapshot === savedForm.value) return;
  Object.assign(form, next);
  savedForm.value = snapshot;
}, { immediate: true });
const hasUnsavedChanges = computed(() => JSON.stringify({ ...form }) !== savedForm.value);
const confirmClose = () => !hasUnsavedChanges.value || window.confirm(tr.discardUnsavedInput);
function saveInput(closeAfter = false) {
  const i = props.input;
  const x = Number(form.x), y = Number(form.y);
  const at = form.x !== '' && form.y !== '' && Number.isFinite(x) && Number.isFinite(y)
    ? { x: Math.min(200, Math.max(0, x)), y: Math.min(120, Math.max(0, y)) } : undefined;
  const v = form.letGo === '' ? undefined : form.letGo === 'back';
  emit('save', {
    ...i, label: form.label.trim().slice(0, 200) || i.label, short: form.short.trim().slice(0, 8) || undefined, kind: form.kind,
    positions: form.kind === 'switch' && form.positions >= 2 ? form.positions : undefined,
    where: form.where.trim() || undefined, at, status: HAND.includes(form.status) ? form.status : i.status,
    stick: form.kind === 'stick' ? (form.stick || undefined) as KnownInput['stick'] : undefined,
    axis: form.kind === 'stick' ? (form.axis || undefined) as KnownInput['axis'] : undefined,
    ...(form.kind === 'stick' ? { selfCentring: v, momentary: undefined } : { momentary: v, selfCentring: undefined }),
  });
  if (closeAfter) emit('close');
}
</script>

<template>
  <Modal :title="input.label" :subtitle="`${modelName} · ${tr.kinds[input.kind]}`" :before-close="confirmClose" wide @close="emit('close')">
    <p class="callout info small">{{ ux.everyMapping(mappings, layouts) }}</p>
    <section class="part">
      <div class="spread">
        <h3 :title="tr.tips.addAction">{{ tr.actions }}</h3>
      </div>
      <div class="row" style="gap: 4px">
        <ActionChip v-for="a in input.actions" :key="a.name" :input="input" :action="a" :part="part" :disabled="busy" @change="addAction" @drop="dropAction(a.name)" />
        <AddAction :input="input" :part="part" :label="`＋ ${tr.addAction}`" :disabled="busy" @add="addAction" />
      </div>
    </section>

    <section class="part">
      <div class="spread">
        <h3>{{ tr.controlTitle(modelName) }}</h3>
      </div>
      <div class="fields">
        <label class="field" :title="ux.colInputNameTip">{{ ux.colInputName }} <input v-model="form.label" maxlength="200"></label>
        <label class="field" :title="tr.tips.shortName">{{ ux.shortName }} <input v-model="form.short" maxlength="8" :placeholder="drawnLabel({ ...input, label: form.label || input.label, short: undefined })" style="width: 90px"></label>
        <label class="field" :title="tr.kindTips[form.kind]">{{ tr.kind }}
          <select v-model="form.kind"><option v-for="k in INPUT_KINDS" :key="k" :value="k" :title="tr.kindTips[k]">{{ tr.kinds[k] }}</option></select></label>
        <label class="field" :title="tr.tips.letGo">{{ tr.whenLetGo }}
          <select v-model="form.letGo"><option value="">{{ tr.notSet }}</option><option value="back">{{ tr.springsBack }}</option><option value="stays">{{ tr.staysPut }}</option></select></label>
        <label v-if="form.kind === 'switch'" class="field" :title="tr.tips.positions">{{ tr.positions }} <input v-model.number="form.positions" type="number" min="2" max="6"></label>
        <label v-if="form.kind === 'stick'" class="field" :title="tr.tips.stick">{{ tr.stickSide }} <select v-model="form.stick"><option value="" /><option value="left">{{ tr.left }}</option><option value="right">{{ tr.right }}</option></select></label>
        <label v-if="form.kind === 'stick'" class="field" :title="tr.tips.stickAxis">{{ tr.stickAxis }} <select v-model="form.axis"><option value="" /><option value="x">{{ ux.record.ways.x }}</option><option value="y">{{ ux.record.ways.y }}</option></select></label>
        <p class="callout small full">{{ tr.kindTips[form.kind] }}</p>
        <label class="field">{{ tr.where }} <input v-model="form.where" maxlength="200"></label>
        <label class="field" :title="tr.tips.place">{{ tr.place }} <span class="row"><input v-model="form.x" size="3" inputmode="numeric" aria-label="x" style="width: 64px"> <input v-model="form.y" size="3" inputmode="numeric" aria-label="y" style="width: 64px"></span></label>
        <label class="field" :title="tr.tips.status">{{ tr.statusLabel }}
          <select v-model="form.status"><option v-for="s in FACT_STATUSES" :key="s" :value="s" :disabled="!HAND.includes(s) && s !== input.status">{{ tr.status[s] }}</option></select><span class="small muted">{{ ux.statusHand }}</span></label>
      </div>
      <div class="spread">
        <div class="row">
          <button type="button" class="icon" :disabled="busy || first" :title="ux.moveUpTip" :aria-label="ux.moveUp" @click="emit('move', -1)">↑</button>
          <button type="button" class="icon" :disabled="busy || last" :title="ux.moveDownTip" :aria-label="ux.moveDown" @click="emit('move', 1)">↓</button>
          <button type="button" class="icon danger" :disabled="busy" :title="tr.tips.removeInput" :aria-label="tr.remove" @click="emit('remove')">🗑</button>
        </div>
        <div class="row">
          <button type="button" :disabled="busy" :title="tr.tips.saveControl" @click="saveInput()">{{ tr.saveControl }}</button>
          <button type="button" class="primary" :disabled="busy" :title="tr.tips.saveAndExit" @click="saveInput(true)">{{ tr.saveAndExit }}</button>
        </div>
      </div>
    </section>
  </Modal>
</template>
