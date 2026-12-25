<script setup lang="ts">
// Starting from what is known elsewhere: another controller's inputs, or into one mapping (target)
// the channels of another mapping of this controller.
import { computed, ref } from 'vue';
import type { BrowserMapping, ControllerDb, KnownInput } from '@f-light/core/controllers/db';
import { resolvedChannels } from '@f-light/core/controllers/layouts';
import { inputsToCopy } from '@f-light/core/controllers/merge';
import { t } from './i18n';
import Modal from './Modal.vue';
import { copiedChannels, ownerSource } from './records';

interface Named { mapping: BrowserMapping; text: string }
const props = defineProps<{ db: ControllerDb; modelId: string; busy: boolean; target: Named | null; others: Named[] }>();
const emit = defineEmits<{ inputs: [list: KnownInput[]]; mapping: [mapping: BrowserMapping]; close: [] }>();
const tr = t.controllerDb;
const ux = tr.ux;
const modal = ref<InstanceType<typeof Modal>>();

const from = ref('');
const list = computed(() => {
  const m = props.db.models.find((x) => x.id === from.value);
  return m && !props.target ? inputsToCopy(props.db, m.id, props.modelId, ownerSource(`copied from ${m.name}`)) : [];
});
function copyInputs() {
  emit('inputs', list.value);
  modal.value?.close();
}
function copyMapping() {
  const to = props.target;
  const source = props.others.find((o) => o.mapping.id === from.value);
  if (!to || !source) return;
  const m = to.mapping;
  if ((m.channels.length || m.status === 'shipped') && !window.confirm(tr.copyMappingsConfirm(to.text, source.text))) return;
  const note = ownerSource(`copied from ${source.mapping.id}`);
  emit('mapping', {
    ...m, channels: copiedChannels(resolvedChannels(props.db, source.mapping), source.mapping.when, m.when, note), absent: source.mapping.absent,
    status: 'guessed', tested: undefined, sources: [...m.sources, note].slice(-20),
  });
  modal.value?.close();
}
</script>

<template>
  <Modal v-if="target" ref="modal" :title="ux.copyMappings" :subtitle="ux.copyMappingsInto(target.text)" @close="emit('close')">
    <p class="small muted">{{ others.length ? tr.tips.copyMappings : ux.copyMappingsNone }}</p>
    <select v-if="others.length" v-model="from" :aria-label="ux.copyMappings" :title="tr.tips.copyMappings">
      <option value="">{{ ux.chooseMapping }}</option>
      <option v-for="o in others" :key="o.mapping.id" :value="o.mapping.id">{{ o.text }}</option>
    </select>
    <template #footer>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="modal?.close()">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="busy || !from" :title="tr.tips.copyMappings" @click="copyMapping">{{ ux.copyMappingsButton }}</button>
    </template>
  </Modal>
  <Modal v-else ref="modal" :title="ux.copyInputsTitle" @close="emit('close')">
    <p class="small muted">{{ tr.tips.copyInputs }}</p>
    <select v-model="from" :aria-label="tr.copyFrom" :title="tr.tips.copyInputs">
      <option value="">{{ tr.copyFrom }}</option>
      <option v-for="m in db.models.filter((x) => x.id !== modelId)" :key="m.id" :value="m.id">{{ m.name }}</option>
    </select>
    <p v-if="from && !list.length" class="small muted" role="status">{{ ux.copyNone }}</p>
    <template #footer>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="modal?.close()">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="busy || !list.length" :title="tr.tips.copyInputs" @click="copyInputs">{{ ux.copyInputsButton(list.length) }}</button>
    </template>
  </Modal>
</template>
