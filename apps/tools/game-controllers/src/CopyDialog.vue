<script setup lang="ts">
// Everything a controller can be started from, in one place: another controller's inputs, and
// the mappings of another layout of its own.
import { computed, ref } from 'vue';
import type { ControllerDb, KnownInput, KnownLayout } from '@f-light/core/controllers/db';
import { inputsToCopy } from '@f-light/core/controllers/merge';
import { t } from './i18n';
import Modal from './Modal.vue';
import { ownerSource } from './records';

const props = defineProps<{
  db: ControllerDb; modelId: string; busy: boolean;
  /** The layout shown, which mappings are copied into, and the others of this controller. */
  target: { layout: KnownLayout; text: string } | null;
  others: { layout: KnownLayout; text: string }[];
}>();
const emit = defineEmits<{ inputs: [list: KnownInput[]]; mappings: [layout: KnownLayout]; close: [] }>();
const tr = t.controllerDb;
const ux = tr.ux;
const modal = ref<InstanceType<typeof Modal>>();

const from = ref('');
const list = computed(() => {
  const m = props.db.models.find((x) => x.id === from.value);
  return m ? inputsToCopy(props.db, m.id, props.modelId, ownerSource(`copied from ${m.name}`)) : [];
});
function copyInputs() {
  emit('inputs', list.value);
  modal.value?.close();
}

const fromLayout = ref('');
function copyMappings() {
  const to = props.target;
  const source = props.others.find((o) => o.layout.id === fromLayout.value);
  if (!to || !source) return;
  if ((to.layout.channels.length || to.layout.status === 'shipped') && !window.confirm(tr.copyMappingsConfirm(to.text, source.text))) return;
  const note = ownerSource(`copied mappings from ${source.layout.id}`);
  emit('mappings', {
    ...to.layout,
    channels: source.layout.channels.map((c) => ({ ...c, status: 'guessed' as const, tested: undefined, sources: [...c.sources, note].slice(-20) })),
    status: 'guessed', tested: undefined, sources: [...to.layout.sources, note].slice(-20),
  });
  modal.value?.close();
}
</script>

<template>
  <Modal ref="modal" :title="ux.copyTitle" @close="emit('close')">
    <div class="part">
      <h4>{{ ux.copyInputsTitle }}</h4>
      <p class="small muted">{{ tr.tips.copyInputs }}</p>
      <div class="row">
        <select v-model="from" class="grow" :aria-label="tr.copyFrom" :title="tr.tips.copyInputs">
          <option value="">{{ tr.copyFrom }}</option>
          <option v-for="m in db.models.filter((x) => x.id !== modelId)" :key="m.id" :value="m.id">{{ m.name }}</option>
        </select>
        <button type="button" class="primary" :disabled="busy || !list.length" :title="tr.tips.copyInputs" @click="copyInputs">{{ ux.copyInputsButton(list.length) }}</button>
      </div>
      <p v-if="from && !list.length" class="small muted" role="status">{{ ux.copyNone }}</p>
    </div>
    <div class="part">
      <h4>{{ ux.copyMappings }}</h4>
      <template v-if="target && others.length">
        <p class="small muted">{{ ux.copyMappingsInto(target.text) }}</p>
        <div class="row">
          <select v-model="fromLayout" class="grow" :aria-label="ux.copyMappings" :title="tr.tips.copyMappings">
            <option value="">{{ ux.chooseLayout }}</option>
            <option v-for="o in others" :key="o.layout.id" :value="o.layout.id">{{ o.text }}</option>
          </select>
          <button type="button" class="primary" :disabled="busy || !fromLayout" :title="tr.tips.copyMappings" @click="copyMappings">{{ ux.copyMappingsButton }}</button>
        </div>
      </template>
      <p v-else class="small muted">{{ ux.copyMappingsNone }}</p>
    </div>
    <template #footer>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="modal?.close()">{{ tr.cancel }}</button>
    </template>
  </Modal>
</template>
