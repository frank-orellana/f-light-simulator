<script setup lang="ts">
// How a controller is connected: only the owner knows (the browser cannot tell).
import { ref } from 'vue';
import { CONNECTION_KINDS, type ConnectionKind } from '@f-light/core/controllers/db';
import { t } from '@web/i18n';

defineProps<{ label: string }>();
const emit = defineEmits<{ pick: [kind: ConnectionKind, via: string | undefined]; cancel: [] }>();
const tr = t.controllerDb;
const kind = ref<ConnectionKind>('usb');
const via = ref('');
</script>

<template>
  <div class="form row">
    <label :title="tr.tips.connection">{{ tr.connection }}
      <select v-model="kind"><option v-for="k in CONNECTION_KINDS" :key="k" :value="k">{{ tr.connectionKinds[k] }}</option></select>
    </label>
    <label v-if="kind === 'other'">{{ tr.via }} <input v-model="via" maxlength="200" :placeholder="tr.viaExample"></label>
    <button type="button" @click="emit('pick', kind, via.trim() || undefined)">{{ label }}</button>
    <button type="button" @click="emit('cancel')">{{ tr.cancel }}</button>
  </div>
</template>
