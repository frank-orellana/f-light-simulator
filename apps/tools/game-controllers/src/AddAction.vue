<script setup lang="ts">
// The "add an action" dropdown of an input. A component of its own, so its long list of options
// is written again only when the input's actions change, not each time an input lights up or
// the pointer moves over the table (@web/ui/Dropdown.vue says why that matters).
import { computed } from 'vue';
import type { KnownInput } from '@f-light/core/controllers/db';
import type { GamepadPart } from '@f-light/core/controllers/gamepadParts';
import { t } from './i18n';
import { actionGroupName, actionOptions, actionValue, pickedAction, type PickedAction } from './ui';

/** part: which part of a gamepad the input is, for the way its actions move a control. */
const props = defineProps<{ input: KnownInput; part?: GamepadPart; label: string; disabled?: boolean }>();
const emit = defineEmits<{ add: [action: PickedAction] }>();
const tr = t.controllerDb;
const groups = computed(() => actionOptions(props.input));
const had = computed(() => new Set(props.input.actions.map((a) => actionValue(props.input, a, props.part))));
function picked(e: Event) {
  const el = e.target as HTMLSelectElement;
  if (el.value) emit('add', pickedAction(el.value));
  el.value = '';
}
</script>

<template>
  <select class="add-chip" :aria-label="tr.addAction" :title="tr.tips.addAction" :disabled="disabled" @change="picked">
    <option value="">{{ label }}</option>
    <optgroup v-for="g in groups" :key="g.key" :label="actionGroupName(g.key)">
      <option v-for="o in g.options" :key="o.value" :value="o.value" :disabled="had.has(o.value)">{{ o.text }}</option>
    </optgroup>
  </select>
</template>
