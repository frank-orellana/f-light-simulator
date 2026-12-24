<script setup lang="ts">
// Adding a controller: from a connected one, from the telemetry, or by hand. Asks only what
// the browser cannot tell: its name and type, and how it is connected.
import { reactive, ref } from 'vue';
import { CONNECTION_KINDS, type ConnectionKind, type ControllerModel } from '@f-light/core/controllers/db';
import { CONTROLLER_TYPES, type ControllerType } from '@f-light/core/profile';
import { t } from './i18n';
import Modal from './Modal.vue';
import { TYPE_ICON } from './ui';

const props = defineProps<{
  title: string; subtitle?: string; submit: string; busy: boolean;
  name?: string; type?: ControllerType; askName?: boolean; askConnection?: boolean;
  /** Known controllers it may be, instead of a new one; similar: those that look like it. */
  models?: ControllerModel[]; similar?: ControllerModel[];
  /** Said under the form, e.g. that no setup was saved to start from. */
  note?: string;
}>();
const emit = defineEmits<{ done: [v: { name: string; type: ControllerType; kind: ConnectionKind; via?: string; modelId?: string }]; close: [] }>();
const tr = t.controllerDb;
const ux = tr.ux;
const modal = ref<InstanceType<typeof Modal>>();
const form = reactive({ name: props.name ?? '', type: props.type ?? 'gamepad' as ControllerType, kind: 'usb' as ConnectionKind, via: '', modelId: '' });
const ok = () => !props.askName || !!form.modelId || !!form.name.trim();
function done() {
  if (!ok()) return;
  emit('done', { name: form.name.trim(), type: form.type, kind: form.kind, via: form.kind === 'other' ? form.via.trim() || undefined : undefined, modelId: form.modelId || undefined });
  modal.value?.close();
}
</script>

<template>
  <Modal ref="modal" :title="title" :subtitle="subtitle" @close="emit('close')">
    <form class="stack" @submit.prevent="done">
      <label v-if="models?.length" class="field" :title="ux.isKnownTip">{{ ux.isKnown }}
        <select v-model="form.modelId">
          <option value="">{{ ux.isNew }}</option>
          <option v-for="m in models" :key="m.id" :value="m.id">{{ m.name }}</option>
        </select>
        <span v-if="similar?.length" class="hint">{{ ux.looksLike(similar.slice(0, 2).map((m) => m.name).join(', ')) }}</span>
      </label>
      <template v-if="askName && !form.modelId">
        <label class="field">{{ tr.name }}
          <input v-model="form.name" maxlength="200" :placeholder="ux.namePlaceholder" autofocus>
        </label>
        <div class="field" :title="tr.tips.type">{{ tr.type }}
          <div class="seg" role="radiogroup" :aria-label="tr.type">
            <button v-for="ty in CONTROLLER_TYPES" :key="ty" type="button" role="radio" :aria-checked="form.type === ty"
              :class="{ on: form.type === ty }" @click="form.type = ty">{{ TYPE_ICON[ty] }} {{ t.controllerTypes[ty] }}</button>
          </div>
        </div>
      </template>
      <template v-if="askConnection">
        <div class="field" :title="tr.tips.connection">{{ tr.connection }}
          <div class="seg" role="radiogroup" :aria-label="tr.connection">
            <button v-for="k in CONNECTION_KINDS" :key="k" type="button" role="radio" :aria-checked="form.kind === k"
              :class="{ on: form.kind === k }" @click="form.kind = k">{{ tr.connectionKinds[k] }}</button>
          </div>
          <span class="hint">{{ tr.tips.connection }}</span>
        </div>
        <label v-if="form.kind === 'other'" class="field">{{ tr.via }} <input v-model="form.via" maxlength="200" :placeholder="tr.viaExample"></label>
      </template>
      <p v-if="note" class="small muted">{{ note }}</p>
      <button type="submit" hidden />
    </form>
    <template #footer>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="modal?.close()">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="busy || !ok()" :title="tr.tips.addSubmit" @click="done">{{ submit }}</button>
    </template>
  </Modal>
</template>
