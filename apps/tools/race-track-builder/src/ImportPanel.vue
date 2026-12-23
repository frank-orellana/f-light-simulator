<script setup lang="ts">
// Brings in an outside model: its file, and where it came from, which its licence asks to keep.
import { computed, ref } from 'vue';
import { MODEL_LICENCES, MODEL_ORIGINS, type ModelSource } from '@f-light/core/model/model';
import { t } from './i18n';

defineProps<{ busy: boolean }>();
const emit = defineEmits<{ bring: [id: string, file: File, about: Record<string, string>] }>();
const tm = computed(() => t.model);

const file = ref<File>();
const id = ref('');
const longest = ref<number | ''>('');
const origin = ref<ModelSource['origin']>('kenney');
const licence = ref<ModelSource['licence']>('CC0-1.0');
const about = ref({ title: '', author: '', url: '' });
const LICENCES = { 'CC0-1.0': 'CC0', 'CC-BY-3.0': 'CC BY 3.0', 'CC-BY-4.0': 'CC BY 4.0' } as const;

function choose(e: Event) {
  file.value = (e.target as HTMLInputElement).files?.[0];
  // A first name from the file's: letters and digits, the first a small letter.
  const words = file.value?.name.replace(/\.glb$/i, '').split(/[^A-Za-z0-9]+/).filter(Boolean) ?? [];
  if (!id.value) id.value = words.map((w, i) => (i ? w[0].toUpperCase() : w[0].toLowerCase()) + w.slice(1)).join('').replace(/^\d+/, '');
}
function bring() {
  if (!file.value) return;
  const typed = Object.fromEntries(Object.entries(about.value).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  emit('bring', id.value.trim(), file.value, { origin: origin.value, licence: licence.value, ...typed, ...(longest.value ? { longest: String(longest.value) } : {}) });
}
</script>

<template>
  <details>
    <summary :title="tm.tips.importMore">{{ tm.importModel }}</summary>
    <label :title="tm.tips.importFile">{{ tm.importFields.file }}<input type="file" accept=".glb" @change="choose"></label>
    <label :title="tm.tips.newModelId">{{ tm.newModelId }}<input v-model="id" spellcheck="false"></label>
    <label :title="tm.tips.longest">{{ tm.importFields.longest }}<input v-model="longest" type="number" min="0" step="0.1"></label>
    <label :title="tm.tips.origin">{{ tm.importFields.origin }}
      <select v-model="origin"><option v-for="o in MODEL_ORIGINS" :key="o" :value="o">{{ tm.origins[o] }}</option></select>
    </label>
    <label :title="tm.tips.licence">{{ tm.importFields.licence }}
      <select v-model="licence"><option v-for="l in MODEL_LICENCES" :key="l" :value="l">{{ l === 'own' ? tm.ownLicence : LICENCES[l] }}</option></select>
    </label>
    <label v-for="(_, k) in about" :key="k" :title="tm.tips[k]">{{ tm.importFields[k] }}<input v-model="about[k]" spellcheck="false"></label>
    <button :disabled="busy || !file" :title="tm.tips.bring" @click="bring">{{ tm.bring }}</button>
  </details>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
summary { cursor: pointer; margin: 8px 0; }
</style>
