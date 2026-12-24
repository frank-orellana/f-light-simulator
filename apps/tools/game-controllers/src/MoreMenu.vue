<script setup lang="ts">
// What is seldom needed, behind one button: its slot holds buttons, and picking one closes it.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from './i18n';

const box = ref<HTMLDetailsElement>();
const close = () => { if (box.value) box.value.open = false; };
const outside = (e: PointerEvent) => { if (!box.value?.contains(e.target as Node)) close(); };
/** Esc closes it, and no more: the page behind would go back. */
function escape(e: KeyboardEvent) {
  if (!box.value?.open) return;
  e.stopPropagation();
  close();
  box.value.querySelector('summary')?.focus();
}
onMounted(() => document.addEventListener('pointerdown', outside));
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside));
</script>

<template>
  <details ref="box" class="more" @keydown.esc="escape">
    <summary>⋯ {{ t.controllerDb.ux.more }}</summary>
    <div class="more-list" @click="close"><slot /></div>
  </details>
</template>
