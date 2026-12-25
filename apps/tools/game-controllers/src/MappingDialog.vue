<script setup lang="ts">
// Which browsers, systems and counts a mapping is for: a new one's, or one being changed.
import { computed, reactive, ref } from 'vue';
import { PLATFORMS, type BrowserMapping, type MappingFor, type Platform } from '@f-light/core/controllers/db';
import { sameBrowsers } from '@f-light/core/controllers/layouts';
import { t } from './i18n';
import Modal from './Modal.vue';
import { whenText } from './ui';

const props = defineProps<{
  title: string; subtitle: string; busy: boolean;
  /** What it starts from. */
  when: MappingFor;
  /** The layout's other mappings: two for the same browsers would be one too many. */
  others: BrowserMapping[];
}>();
const emit = defineEmits<{ save: [when: MappingFor]; close: [] }>();
const tr = t.controllerDb;
const g = tr.ux.mappingFor;
const modal = ref<InstanceType<typeof Modal>>();

const ENGINES = ['chromium', 'gecko', 'webkit'], FAMILIES = ['chrome', 'edge', 'opera', 'firefox', 'safari', 'quest'];
const names = (list: Record<string, string>, keys: string[], own?: string) =>
  [...new Set([...keys, ...(own ? [own] : [])])].map((k) => ({ k, text: list[k] ?? k }));
const form = reactive({
  browser: props.when.browser ?? '', os: props.when.os ?? '', platform: props.when.platform ?? '' as Platform | '',
  min: props.when.minVersion ?? '' as number | '', max: props.when.maxVersion ?? '' as number | '',
  axes: props.when.axes ?? '' as number | '', buttons: props.when.buttons ?? '' as number | '',
  standard: props.when.standard === undefined ? '' : props.when.standard ? 'yes' : 'no',
});
const known = [...ENGINES, ...FAMILIES];
const own = props.when.browser && !known.includes(props.when.browser) ? props.when.browser : undefined;
const count = (v: number | '') => (typeof v === 'number' && v >= 0 ? Math.round(v) : undefined);
const next = computed<MappingFor>(() => {
  const w: MappingFor = {
    browser: form.browser || undefined, minVersion: form.browser ? count(form.min) : undefined, maxVersion: form.browser ? count(form.max) : undefined,
    os: form.os || undefined, platform: form.platform || undefined,
    standard: form.standard === '' ? undefined : form.standard === 'yes', axes: count(form.axes), buttons: count(form.buttons),
  };
  return Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined));
});
const twin = computed(() => props.others.find((m) => sameBrowsers(m.when, next.value)));
function save() {
  if (twin.value) return;
  emit('save', next.value);
  modal.value?.close();
}
</script>

<template>
  <Modal ref="modal" :title="title" :subtitle="subtitle" @close="emit('close')">
    <p class="small muted">{{ g.help }}</p>
    <div class="fields">
      <label class="field" :title="g.browserTip">{{ tr.browser }}
        <select v-model="form.browser">
          <option value="">{{ g.any }}</option>
          <option v-for="b in names(tr.systems.browsers, ENGINES, own)" :key="b.k" :value="b.k">{{ b.text }}</option>
          <optgroup :label="g.oneBrowser"><option v-for="b in names(tr.systems.browsers, FAMILIES)" :key="b.k" :value="b.k">{{ b.text }}</option></optgroup>
        </select>
      </label>
      <label class="field" :title="g.osTip">{{ tr.os }}
        <select v-model="form.os"><option value="">{{ g.any }}</option><option v-for="o in names(tr.systems.oses, Object.keys(tr.systems.oses), when.os)" :key="o.k" :value="o.k">{{ o.text }}</option></select></label>
      <label class="field" :title="g.platformTip">{{ tr.platform }}
        <select v-model="form.platform"><option value="">{{ g.any }}</option><option v-for="p in PLATFORMS" :key="p" :value="p">{{ g.platforms[p] }}</option></select></label>
      <template v-if="form.browser">
        <label class="field" :title="g.versionTip">{{ tr.fromVersion }} <input v-model.number="form.min" type="number" min="0"></label>
        <label class="field" :title="g.versionTip">{{ tr.toVersion }} <input v-model.number="form.max" type="number" min="0"></label>
      </template>
      <label class="field" :title="g.countsTip">{{ tr.axesGroup }} <input v-model.number="form.axes" type="number" min="0" max="64"></label>
      <label class="field" :title="g.countsTip">{{ tr.buttonsGroup }} <input v-model.number="form.buttons" type="number" min="0" max="128"></label>
      <label class="field" :title="g.standardTip">{{ g.standard }}
        <select v-model="form.standard"><option value="">{{ g.any }}</option><option value="yes">{{ tr.standard }}</option><option value="no">{{ tr.notStandard }}</option></select></label>
    </div>
    <p v-if="twin" class="callout warn small" role="alert">{{ g.taken(whenText(twin.when)) }}</p>
    <template #footer>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="modal?.close()">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="busy || !!twin" :title="g.saveTip" @click="save">{{ tr.save }}</button>
    </template>
  </Modal>
</template>
