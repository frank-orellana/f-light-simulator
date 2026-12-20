<script setup lang="ts">
import { computed, ref } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import type { PlaceDetail } from '../types.ts';

const props = defineProps<{ detail: PlaceDetail; disabled?: boolean }>();
const emit = defineEmits<{ reload: []; saving: [value: boolean] }>();
const busy = ref(false);
const error = ref('');
const available = computed(() => props.detail.native && props.detail.settings.sharpAreas?.some(a => a.bundled));
const count = computed(() => props.detail.estimate.files.filter(f => f.path.startsWith('tiles/imagery/')).length);

async function toggle(event: Event) {
  const input = event.target as HTMLInputElement;
  const enabled = input.checked;
  error.value = '';
  busy.value = true;
  emit('saving', true);
  try {
    await api.saveSettings(props.detail.settings.slug, { includeIntermediateZooms: enabled || null });
    emit('reload');
  } catch (e) {
    input.checked = !enabled;
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = false;
    emit('saving', false);
  }
}
</script>

<template>
  <div class="notice">
    <label class="check">
      <input type="checkbox" :checked="!!detail.settings.includeIntermediateZooms"
        :disabled="!available || busy || disabled" @change="toggle">
      <b>{{ t.areas.intermediate }}</b>
    </label>
    <p v-if="!available" class="hint">{{ t.areas.intermediateNeedsArea }}</p>
    <p class="hint">{{ t.areas.selectedOnly }}</p>
    <p class="hint">{{ t.areas.intermediateHelp }}</p>
    <b v-if="available" class="small">{{ t.areas.tileCount(count) }}</b>
    <p v-if="error" class="err-text">{{ error }}</p>
  </div>
</template>
