<script setup lang="ts">
// Two entries for one controller made into one (core controllers/merge.ts): pick the one to
// keep, check which input is which, and everything of this one moves there.
import { computed, reactive, ref, watch } from 'vue';
import type { ControllerDb } from '@f-light/core/controllers/db';
import { inputsOf } from '@f-light/core/controllers/match';
import { isSharedModel, likelyDuplicates, matchInputs } from '@f-light/core/controllers/merge';
import { t } from './i18n';
import Modal from './Modal.vue';

const props = defineProps<{ db: ControllerDb; modelId: string; busy: boolean }>();
const emit = defineEmits<{ done: [into: string, inputs: Record<string, string | null>]; close: [] }>();
const tr = t.controllerDb;
const g = tr.ux.merge;
const modal = ref<InstanceType<typeof Modal>>();

const model = props.db.models.find((m) => m.id === props.modelId)!;
const likely = likelyDuplicates(props.db, props.modelId);
/** The probable duplicates first, then the same type. */
const others = props.db.models.filter((m) => m.id !== props.modelId && !isSharedModel(props.db, m.id)).sort((a, b) =>
  Number(likely.includes(b.id)) - Number(likely.includes(a.id)) || Number(b.type === model.type) - Number(a.type === model.type) || a.name.localeCompare(b.name));
const into = ref(likely[0] ?? '');
const inputs = inputsOf(props.db, props.modelId);
const theirs = computed(() => inputsOf(props.db, into.value));
/** This controller's input id to the other's; '' adds it as a new one. */
const map = reactive<Record<string, string>>({});
watch(into, (id) => { for (const [k, v] of Object.entries(matchInputs(props.db, props.modelId, id))) map[k] = v ?? ''; }, { immediate: true });
const takenBy = (id: string, self: string) => inputs.some((i) => i.id !== self && map[i.id] === id);

function done() {
  if (!into.value) return;
  emit('done', into.value, Object.fromEntries(inputs.map((i) => [i.id, map[i.id] || null])));
  modal.value?.close();
}
</script>

<template>
  <Modal ref="modal" :title="g.title(model.name)" :subtitle="g.help" wide @close="emit('close')">
    <div class="stack">
      <label class="field">{{ g.into }}
        <select v-model="into">
          <option value="" disabled>{{ g.pick }}</option>
          <option v-for="m in others" :key="m.id" :value="m.id">{{ likely.includes(m.id) ? g.likely(m.name) : m.name }}</option>
        </select>
      </label>
      <template v-if="into && inputs.length">
        <p class="small muted">{{ g.inputsHelp }}</p>
        <div class="fields">
          <label v-for="i in inputs" :key="i.id" class="field">{{ i.label }}
            <select v-model="map[i.id]">
              <option value="">{{ g.addNew }}</option>
              <option v-for="x in theirs" :key="x.id" :value="x.id" :disabled="takenBy(x.id, i.id)">{{ x.label }}</option>
            </select>
          </label>
        </div>
      </template>
    </div>
    <template #footer>
      <button type="button" class="ghost" @click="modal?.close()">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="busy || !into" @click="done">{{ g.submit }}</button>
    </template>
  </Modal>
</template>
