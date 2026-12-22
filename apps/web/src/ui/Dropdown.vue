<script setup lang="ts" generic="T extends string | number">
// A dropdown that writes to the page only when its choice or its options change. Vue sets every
// option again each time a component renders, and Firefox answers that by rebuilding the open
// list: next to values that change every frame it flickers and loads the computer. v-memo skips
// the options that are the same, however often the screen around it renders. Components that read
// live values use this instead of <select> (test/liveDropdowns.test.ts).
import { nextTick, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  value: T | undefined; options: readonly { value: T; text: string; disabled?: boolean }[];
}>();
/** The option picked. The dropdown goes on showing value until the parent changes it. */
const emit = defineEmits<{ change: [value: T] }>();

const el = ref<HTMLSelectElement>();
function show() {
  const i = props.options.findIndex((o) => o.value === props.value);
  if (el.value && el.value.selectedIndex !== i) el.value.selectedIndex = i;
}
onMounted(show);
watch([() => props.value, () => props.options], show, { flush: 'post' });

async function picked() {
  const o = props.options[el.value!.selectedIndex];
  if (o) emit('change', o.value);
  await nextTick();
  show();
}
</script>

<template>
  <select ref="el" @change="picked">
    <option v-for="o in options" :key="o.value" v-memo="[o.text, o.disabled]" :value="o.value" :disabled="o.disabled">{{ o.text }}</option>
  </select>
</template>
