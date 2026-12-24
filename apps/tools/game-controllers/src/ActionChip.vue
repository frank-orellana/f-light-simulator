<script setup lang="ts">
// One default action of an input: what it does, a button to turn it the other way where a button
// moves its control one way only (look left, look right), and one to remove it.
import { computed } from 'vue';
import type { InputAction, KnownInput } from '@f-light/core/controllers/db';
import type { GamepadPart } from '@f-light/core/controllers/gamepadParts';
import { t } from './i18n';
import { actionGroup, actionGroupName, actionText, wayOf, type PickedAction } from './ui';

const props = defineProps<{ input: KnownInput; action: InputAction; part?: GamepadPart; disabled?: boolean }>();
const emit = defineEmits<{ change: [action: PickedAction]; drop: [] }>();
const tr = t.controllerDb;
const text = computed(() => actionText(props.input, props.action, props.part));
const other = computed<PickedAction | null>(() => {
  const way = wayOf(props.input, props.action, props.part);
  return way ? { name: props.action.name, way: way === 1 ? -1 : 1 } : null;
});
const otherText = computed(() => (other.value ? tr.ux.otherWay(actionText(props.input, other.value)) : ''));
</script>

<template>
  <span :class="['chip', action.status]">
    {{ text }}<span v-if="actionGroup(action.name) !== 'sticks'" class="tag">{{ actionGroupName(actionGroup(action.name)) }}</span>
    <button v-if="other" type="button" :disabled="disabled" :aria-label="otherText" :title="otherText" @click="emit('change', other)">⇄</button>
    <button type="button" :disabled="disabled" :aria-label="tr.removeAction(text)" :title="tr.removeAction(text)" @click="emit('drop')">✕</button>
  </span>
</template>
