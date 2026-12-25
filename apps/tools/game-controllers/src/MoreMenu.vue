<script setup lang="ts">
// What is seldom needed, behind one button: its slot holds buttons, and picking one closes it. The
// list is a popover, over everything, as a table that scrolls would cut it off.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from './i18n';

/** label: said to who cannot see it, when the button is only the dots. */
defineProps<{ label?: string }>();
const box = ref<HTMLDetailsElement>();
const list = ref<HTMLElement>();
function close() {
  if (list.value?.matches(':popover-open')) list.value.hidePopover();
  if (box.value) box.value.open = false;
}
function toggled() {
  const el = list.value;
  if (!el) return;
  if (!box.value?.open) { close(); return; }
  el.showPopover();
  // Under its button, its right edge on the button's, and inside the window.
  const at = box.value.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(at.right - el.offsetWidth, window.innerWidth - el.offsetWidth - 8))}px`;
  el.style.top = `${Math.max(8, Math.min(at.bottom + 6, window.innerHeight - el.offsetHeight - 8))}px`;
}
const outside = (e: Event) => { if (box.value?.open && !box.value.contains(e.target as Node)) close(); };
/** Esc closes it, and no more: the page behind would go back. */
function escape(e: KeyboardEvent) {
  if (!box.value?.open) return;
  e.stopPropagation();
  close();
  box.value.querySelector('summary')?.focus();
}
onMounted(() => { document.addEventListener('pointerdown', outside); document.addEventListener('scroll', outside, true); });
onBeforeUnmount(() => { document.removeEventListener('pointerdown', outside); document.removeEventListener('scroll', outside, true); });
</script>

<template>
  <details ref="box" class="more" @toggle="toggled" @keydown.esc="escape">
    <summary :aria-label="label" :title="label">⋯<template v-if="!label"> {{ t.controllerDb.ux.more }}</template></summary>
    <div ref="list" popover="manual" class="more-list" @click="close"><slot /></div>
  </details>
</template>
