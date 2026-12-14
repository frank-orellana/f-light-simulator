<script setup lang="ts">
// A dialog over the page (native <dialog>, so focus stays inside and Esc closes it). The page
// under it never moves. Shown while mounted: put a v-if on it.
import { onMounted, ref } from 'vue';
import { t } from '@web/i18n';

withDefaults(defineProps<{ title: string; subtitle?: string; wide?: boolean }>(), { subtitle: undefined, wide: false });
const emit = defineEmits<{ close: [] }>();
const tr = t.controllerDb;
const dlg = ref<HTMLDialogElement>();
onMounted(() => dlg.value?.showModal());
const close = () => dlg.value?.close();
defineExpose({ close });
</script>

<template>
  <dialog ref="dlg" :class="['dlg', { wide }]" :aria-label="title" @close="emit('close')" @click.self="close">
    <div class="dlg-in">
      <header class="dlg-head">
        <div>
          <h2>{{ title }}</h2>
          <p v-if="subtitle" class="muted small">{{ subtitle }}</p>
        </div>
        <button type="button" class="icon" :title="tr.tips.closeDialog" :aria-label="tr.closeDialog" @click="close">✕</button>
      </header>
      <div class="dlg-body"><slot /></div>
      <footer v-if="$slots.footer" class="dlg-foot"><slot name="footer" /></footer>
    </div>
  </dialog>
</template>
