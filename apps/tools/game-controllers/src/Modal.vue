<script setup lang="ts">
// A dialog over the page (native <dialog>, so focus stays inside and Esc requests closing). The page
// under it never moves. Shown while mounted: put a v-if on it.
import { onMounted, ref } from 'vue';
import { t } from './i18n';

const props = withDefaults(
  defineProps<{ title: string; subtitle?: string; wide?: boolean; beforeClose?: () => boolean }>(),
  { subtitle: undefined, wide: false, beforeClose: undefined },
);
const emit = defineEmits<{ close: [] }>();
const tr = t.controllerDb;
const dlg = ref<HTMLDialogElement>();
onMounted(() => dlg.value?.showModal());
const close = () => {
  if (props.beforeClose?.() === false) return;
  dlg.value?.close();
};
// A click on the page around it closes it, but only one that also began there: selecting text
// and letting go outside the dialog is a click on the backdrop too.
let pressedOutside = false;
const onPress = (e: PointerEvent) => { pressedOutside = e.target === dlg.value; };
const onBackdrop = () => { if (pressedOutside) close(); };
defineExpose({ close });
</script>

<template>
  <dialog ref="dlg" :class="['dlg', { wide }]" :aria-label="title" @close="emit('close')" @cancel.prevent="close" @pointerdown="onPress" @click.self="onBackdrop">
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
