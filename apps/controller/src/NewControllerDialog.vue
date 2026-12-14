<script setup lang="ts">
// Adding a controller: from a connected one, from the telemetry, or by hand. Asks only what
// the browser cannot tell: its name and type, and how it is connected.
import { reactive, ref } from 'vue';
import { CONNECTION_KINDS, type ConnectionKind } from '@f-light/core/controllers/db';
import { CONTROLLER_TYPES, type ControllerType } from '@f-light/core/profile';
import { t } from '@web/i18n';
import Modal from './Modal.vue';
import { TYPE_ICON } from './ui';

const props = defineProps<{
  title: string; subtitle?: string; submit: string; busy: boolean;
  name?: string; type?: ControllerType; askName?: boolean; askConnection?: boolean;
}>();
const emit = defineEmits<{ done: [v: { name: string; type: ControllerType; kind: ConnectionKind; via?: string }]; close: [] }>();
const tr = t.controllerDb;
const ux = tr.ux;
const modal = ref<InstanceType<typeof Modal>>();
const form = reactive({ name: props.name ?? '', type: props.type ?? 'gamepad' as ControllerType, kind: 'usb' as ConnectionKind, via: '' });
const ok = () => !props.askName || !!form.name.trim();
function done() {
  if (!ok()) return;
  emit('done', { name: form.name.trim(), type: form.type, kind: form.kind, via: form.kind === 'other' ? form.via.trim() || undefined : undefined });
  modal.value?.close();
}
</script>

<template>
  <Modal ref="modal" :title="title" :subtitle="subtitle" @close="emit('close')">
    <form class="stack" @submit.prevent="done">
      <template v-if="askName">
        <label class="field">{{ tr.name }}
          <input v-model="form.name" maxlength="200" :placeholder="ux.namePlaceholder" autofocus>
        </label>
        <div class="field">{{ tr.type }}
          <div class="seg" role="radiogroup" :aria-label="tr.type">
            <button v-for="ty in CONTROLLER_TYPES" :key="ty" type="button" role="radio" :aria-checked="form.type === ty"
              :class="{ on: form.type === ty }" @click="form.type = ty">{{ TYPE_ICON[ty] }} {{ t.controllerTypes[ty] }}</button>
          </div>
        </div>
      </template>
      <template v-if="askConnection">
        <div class="field">{{ tr.connection }}
          <div class="seg" role="radiogroup" :aria-label="tr.connection">
            <button v-for="k in CONNECTION_KINDS" :key="k" type="button" role="radio" :aria-checked="form.kind === k"
              :class="{ on: form.kind === k }" @click="form.kind = k">{{ tr.connectionKinds[k] }}</button>
          </div>
          <span class="hint">{{ tr.tips.connection }}</span>
        </div>
        <label v-if="form.kind === 'other'" class="field">{{ tr.via }} <input v-model="form.via" maxlength="200" :placeholder="tr.viaExample"></label>
      </template>
      <button type="submit" hidden />
    </form>
    <template #footer>
      <button type="button" class="ghost" @click="modal?.close()">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="busy || !ok()" @click="done">{{ submit }}</button>
    </template>
  </Modal>
</template>
