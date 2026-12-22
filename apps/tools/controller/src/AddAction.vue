<script setup lang="ts">
// The "add an action" dropdown of an input. A component of its own, so its long list of options
// is written again only when the input's actions change, not each time an input lights up or
// the pointer moves over the table (@web/ui/Dropdown.vue says why that matters).
import type { InputName } from '@f-light/core/input';
import { t } from './i18n';
import { ACTION_GROUPS, actionGroupName, actionName } from './ui';

defineProps<{ actions: readonly { name: InputName }[]; label: string; disabled?: boolean }>();
const emit = defineEmits<{ add: [name: string] }>();
const tr = t.controllerDb;
function picked(e: Event) {
  const el = e.target as HTMLSelectElement;
  emit('add', el.value);
  el.value = '';
}
</script>

<template>
  <select class="add-chip" :aria-label="tr.addAction" :title="tr.tips.addAction" :disabled="disabled" @change="picked">
    <option value="">{{ label }}</option>
    <optgroup v-for="g in ACTION_GROUPS" :key="g.key" :label="actionGroupName(g.key)">
      <option v-for="n in g.names" :key="n" :value="n" :disabled="actions.some((a) => a.name === n)">{{ actionName(n) }}</option>
    </optgroup>
  </select>
</template>
