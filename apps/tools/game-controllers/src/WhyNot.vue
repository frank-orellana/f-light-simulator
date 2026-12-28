<script setup lang="ts">
// Why something can't be checked: a reason from a list, so that a controller alone can give one, and more
// in words for whoever has a keyboard.
import { ref } from 'vue';
import { t } from './i18n';

const emit = defineEmits<{ done: [reason: string]; cancel: [] }>();
const cx = t.controllerDb.checks;
const reason = ref(cx.reasons[0]);
const more = ref('');
const done = () => emit('done', [reason.value, more.value.trim()].filter(Boolean).join(': ').slice(0, 1000));
</script>

<template>
  <label class="field" :title="cx.reasonTip">{{ cx.reason }}
    <select v-model="reason"><option v-for="r in cx.reasons" :key="r" :value="r">{{ r }}</option></select></label>
  <label class="field">{{ cx.more }} <input v-model="more" maxlength="500"></label>
  <div class="row">
    <button type="button" class="primary" :title="cx.cannotTip" @click="done">{{ cx.cannot }}</button>
    <button type="button" :title="t.controllerDb.tips.cancel" @click="emit('cancel')">{{ t.controllerDb.cancel }}</button>
  </div>
</template>
