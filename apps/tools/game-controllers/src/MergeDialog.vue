<script setup lang="ts">
// Two entries for one controller made into one (core controllers/merge.ts): pick the one to
// keep, check which input is which, and everything of this one moves there.
import { computed, reactive, ref, watch } from 'vue';
import { inputsOf, type ControllerDb } from '@f-light/core/controllers/db';
import { mappingsOf, resolvedChannels } from '@f-light/core/controllers/layouts';
import { isXboxStyle } from '@f-light/core/controllers/gamepadParts';
import { canBeOne, isSharedModel, likelyDuplicates, matchInputs, mergeModels } from '@f-light/core/controllers/merge';
import { t } from './i18n';
import Modal from './Modal.vue';
import { ownerSource } from './records';
import { mappingLabel } from './ui';

const props = defineProps<{ db: ControllerDb; modelId: string; busy: boolean }>();
const emit = defineEmits<{ done: [into: string, inputs: Record<string, string | null>, mappingsFrom?: string]; close: [] }>();
const tr = t.controllerDb;
const g = tr.ux.merge;
const modal = ref<InstanceType<typeof Modal>>();

const model = props.db.models.find((m) => m.id === props.modelId)!;
const likely = likelyDuplicates(props.db, props.modelId);
const alike = (id: string) => isXboxStyle(props.db, props.modelId) && isXboxStyle(props.db, id);
/** The probable duplicates first, then the ones laid out alike, then the same type. */
const others = props.db.models.filter((m) => m.id !== props.modelId).sort((a, b) =>
  Number(likely.includes(b.id)) - Number(likely.includes(a.id)) || Number(alike(b.id)) - Number(alike(a.id)) || Number(b.type === model.type) - Number(a.type === model.type) || a.name.localeCompare(b.name));
const into = ref(likely[0] ?? '');
const inputs = inputsOf(props.db, props.modelId);
const theirs = computed(() => inputsOf(props.db, into.value));
/** This controller's input id to the other's; '' adds it as a new one. */
const map = reactive<Record<string, string>>({});
watch(into, (id) => { for (const [k, v] of Object.entries(matchInputs(props.db, props.modelId, id))) map[k] = v ?? ''; }, { immediate: true });
/** Another input is that one already, and the two are different controls. */
const takenBy = (id: string, self: string) => inputs.some((i) => i.id !== self && map[i.id] === id && !canBeOne(props.db, i.id, self));
/** One of the two stands for every Xbox-style controller in Firefox: say what merging it means. */
const shared = computed(() => isSharedModel(props.db, props.modelId) || (!!into.value && isSharedModel(props.db, into.value)));

const chosen = () => Object.fromEntries(inputs.map((i) => [i.id, map[i.id] || null]));
// Whether the mappings that lack a channel get it from another: asked, with how many each would add.
const mappingsFrom = ref('');
watch(into, () => { mappingsFrom.value = ''; });
const sources = computed(() => {
  if (!into.value) return [];
  const own = props.db.layouts.filter((l) => l.modelId === props.modelId || l.modelId === into.value);
  const channels = (list: ReturnType<typeof mergeModels>) => new Map(list.flatMap((e) => ('channels' in e.value ? [[e.value.id, e.value.channels.length] as const] : [])));
  const plain = channels(mergeModels(props.db, props.modelId, into.value, chosen()));
  const size = (id: string) => plain.get(id) ?? props.db.mappings.find((m) => m.id === id)?.channels.length ?? 0;
  return own.flatMap((l) => mappingsOf(props.db, l.id).filter((m) => resolvedChannels(props.db, m).length).map((m) => {
    const filled = channels(mergeModels(props.db, props.modelId, into.value, chosen(), { mapping: m.id, note: ownerSource() }));
    const adds = [...filled].reduce((n, [id, count]) => n + count - size(id), 0);
    return { id: m.id, adds, text: g.fromMapping(props.db.models.find((x) => x.id === l.modelId)?.name ?? l.modelId, mappingLabel(l, m), adds) };
  })).filter((s) => s.adds > 0);
});

function done() {
  if (!into.value) return;
  emit('done', into.value, chosen(), sources.value.some((s) => s.id === mappingsFrom.value) ? mappingsFrom.value : undefined);
  modal.value?.close();
}
</script>

<template>
  <Modal ref="modal" :title="g.title(model.name)" :subtitle="g.help" wide @close="emit('close')">
    <div class="stack">
      <label class="field" :title="g.intoTip">{{ g.into }}
        <select v-model="into">
          <option value="" disabled>{{ g.pick }}</option>
          <option v-for="m in others" :key="m.id" :value="m.id">{{ likely.includes(m.id) ? g.likely(m.name) : m.name }}</option>
        </select>
      </label>
      <p v-if="into && shared" class="callout info small">{{ g.shared }}</p>
      <label v-if="sources.length" class="field" :title="g.mappingsHelp">{{ g.mappings }}
        <select v-model="mappingsFrom">
          <option value="">{{ g.keepMappings }}</option>
          <option v-for="s in sources" :key="s.id" :value="s.id">{{ s.text }}</option>
        </select>
        <span class="small muted">{{ g.mappingsHelp }}</span>
      </label>
      <p v-else-if="into" class="small muted">{{ g.mappingsFull }}</p>
      <template v-if="into && inputs.length">
        <p class="small muted">{{ g.inputsHelp }}</p>
        <div class="fields">
          <label v-for="i in inputs" :key="i.id" class="field" :title="g.inputsHelp">{{ i.label }}
            <select v-model="map[i.id]">
              <option value="">{{ g.addNew }}</option>
              <option v-for="x in theirs" :key="x.id" :value="x.id" :disabled="takenBy(x.id, i.id)">{{ x.label }}</option>
            </select>
          </label>
        </div>
      </template>
    </div>
    <template #footer>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="modal?.close()">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="busy || !into" :title="g.help" @click="done">{{ g.submit }}</button>
    </template>
  </Modal>
</template>
