<script setup lang="ts">
// Adding or editing one known issue (docs/CONTROLLER_DB.md), from the issues page or a controller's page.
import { reactive } from 'vue';
import { CONNECTION_KINDS, FACT_STATUSES, PLATFORMS, type ControllerDb, type FactStatus, type KnownIssue } from '@f-light/core/controllers/db';
import { newId } from '@f-light/core/controllers/edit';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { t } from './i18n';
import { ownerSource } from './records';
import Modal from './Modal.vue';

const props = defineProps<{
  db: ControllerDb; busy: boolean;
  /** The issue to edit; null adds one. */
  issue: KnownIssue | null;
  /** For a new issue: the controller it is about, and the browser, OS and platform here as a start. */
  modelId?: string; sys?: SystemInfo;
}>();
const emit = defineEmits<{ save: [issue: KnownIssue]; close: [] }>();
const tr = t.controllerDb;
const ux = tr.ux;
const HAND: FactStatus[] = ['guessed', 'looked_up'];

const i = props.issue;
const s = props.sys;
const form = reactive(i ? {
  title: i.title, details: i.details ?? '', modelIds: [...i.modelIds], browser: i.browser ?? '', minVersion: i.minVersion?.toString() ?? '',
  maxVersion: i.maxVersion?.toString() ?? '', os: i.os ?? '', platform: i.platform ?? '', connection: i.connection ?? '', state: i.state,
  url: i.url ?? '', status: i.status,
} : {
  title: '', details: '', modelIds: props.modelId ? [props.modelId] : [] as string[],
  browser: s ? (s.engine === 'other' ? s.browser : s.engine) : '', minVersion: '', maxVersion: '', os: s?.os ?? '',
  platform: s?.platform ?? '', connection: '', state: 'open' as KnownIssue['state'], url: '', status: 'guessed' as FactStatus,
});

const num = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Math.round(Number(v)) : undefined);
function save() {
  const old = props.issue;
  const url = form.url.trim();
  if (url && !/^https:\/\//.test(url)) { alert(tr.badUrl); return; }
  const issue: KnownIssue = {
    ...(old ?? { id: newId(form.title || 'issue'), sources: [ownerSource()], editedBy: 'owner' as const, updatedAt: 0 }),
    title: form.title.trim().slice(0, 200), details: form.details.trim() || undefined, modelIds: form.modelIds,
    browser: form.browser.trim().toLowerCase() || undefined, minVersion: num(form.minVersion), maxVersion: num(form.maxVersion),
    os: form.os.trim().toLowerCase() || undefined, platform: (form.platform || undefined) as KnownIssue['platform'],
    connection: (form.connection || undefined) as KnownIssue['connection'], state: form.state, url: url || undefined,
    status: old && !HAND.includes(old.status) && form.status === old.status ? old.status : HAND.includes(form.status) ? form.status : 'guessed',
  };
  if (!issue.title) return;
  emit('save', issue);
}
</script>

<template>
  <Modal :title="issue ? form.title || tr.edit : tr.addIssue" wide @close="emit('close')">
    <div class="fields">
      <label class="field full">{{ tr.issueTitle }} <input v-model="form.title" maxlength="200"></label>
      <label class="field full">{{ tr.details }} <textarea v-model="form.details" rows="3" maxlength="4000" /></label>
      <label class="field full" :title="ux.issueTips.models">{{ tr.models }}
        <select v-model="form.modelIds" multiple size="5"><option v-for="m in db.models" :key="m.id" :value="m.id">{{ m.name }}</option></select>
        <span class="small muted">{{ tr.modelsHelp }}</span>
      </label>
      <label class="field" :title="ux.issueTips.browser">{{ tr.browser }} <input v-model="form.browser" maxlength="200" placeholder="chromium, gecko, webkit"></label>
      <label class="field" :title="ux.issueTips.browser">{{ tr.os }} <input v-model="form.os" maxlength="200" placeholder="windows, android, macos"></label>
      <label class="field">{{ tr.fromVersion }} <input v-model="form.minVersion" size="5" inputmode="numeric"></label>
      <label class="field">{{ tr.toVersion }} <input v-model="form.maxVersion" size="5" inputmode="numeric"></label>
      <label class="field" :title="ux.issueTips.platform">{{ tr.platform }} <select v-model="form.platform"><option value="" /><option v-for="p in PLATFORMS" :key="p" :value="p">{{ p }}</option></select></label>
      <label class="field" :title="ux.issueTips.connection">{{ tr.connection }} <select v-model="form.connection"><option value="" /><option v-for="c in CONNECTION_KINDS" :key="c" :value="c">{{ tr.connectionKinds[c] }}</option></select></label>
      <label class="field" :title="ux.issueTips.state">{{ tr.state }} <select v-model="form.state"><option value="open">{{ tr.issueStates.open }}</option><option value="fixed">{{ tr.issueStates.fixed }}</option></select></label>
      <label class="field" :title="tr.tips.status">{{ tr.statusLabel }} <select v-model="form.status"><option v-for="st in FACT_STATUSES" :key="st" :value="st" :disabled="!HAND.includes(st)">{{ tr.status[st] }}</option></select><span class="small muted">{{ ux.statusHand }}</span></label>
      <label class="field full">{{ tr.link }} <input v-model="form.url" maxlength="500" placeholder="https://"></label>
    </div>
    <template #footer>
      <button type="button" class="ghost" :title="tr.tips.cancel" @click="emit('close')">{{ tr.cancel }}</button>
      <button type="button" class="primary" :disabled="busy || !form.title.trim()" :title="tr.tips.saveIssue" @click="save">{{ tr.save }}</button>
    </template>
  </Modal>
</template>
