<script setup lang="ts">
// Known issues: what goes wrong with a controller in a given browser, version, OS, platform
// or connection, open or fixed (docs/CONTROLLER_DB.md). Setup shows the open ones that apply.
import { computed, reactive, ref } from 'vue';
import { CONNECTION_KINDS, FACT_STATUSES, PLATFORMS, type ControllerDb, type FactStatus, type KnownIssue } from '@f-light/core/controllers/db';
import { newId, type AnyRecord, type RecordKind } from '@f-light/core/controllers/edit';
import { issuesFor } from '@f-light/core/controllers/match';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { t } from '@web/i18n';
import { ownerSource } from './records';

const props = defineProps<{ db: ControllerDb; sys: SystemInfo; busy: boolean }>();
const emit = defineEmits<{ save: [kind: RecordKind, record: AnyRecord]; remove: [kind: RecordKind, id: string] }>();
const tr = t.controllerDb;
const HAND: FactStatus[] = ['guessed', 'looked_up'];

const filter = ref<'all' | 'open' | 'here'>('all');
const here = computed(() => new Set(issuesFor(props.db, null, props.sys).map((i) => i.id)));
const hereAny = computed(() => {
  const ids = new Set(here.value);
  for (const m of props.db.models) for (const i of issuesFor(props.db, m.id, props.sys)) ids.add(i.id);
  return ids;
});
const list = computed(() => props.db.issues
  .filter((i) => filter.value === 'all' || (filter.value === 'open' ? i.state === 'open' : hereAny.value.has(i.id)))
  .sort((a, b) => (a.state === b.state ? a.title.localeCompare(b.title) : a.state === 'open' ? -1 : 1)));
const modelName = (id: string) => props.db.models.find((m) => m.id === id)?.name ?? id;
const scope = (i: KnownIssue) => [
  i.modelIds.length ? i.modelIds.map(modelName).join(', ') : tr.anyController,
  i.browser, i.minVersion || i.maxVersion ? `${i.minVersion ?? ''}–${i.maxVersion ?? ''}` : '', i.os, i.platform,
  i.connection && tr.connectionKinds[i.connection],
].filter(Boolean).join(' · ');

const editing = ref<string | null>(null);
const blank = () => ({ title: '', details: '', modelIds: [] as string[], browser: '', minVersion: '', maxVersion: '', os: '', platform: '',
  connection: '', state: 'open' as KnownIssue['state'], url: '', status: 'guessed' as FactStatus });
const form = reactive(blank());
function edit(i: KnownIssue | null) {
  editing.value = i?.id ?? 'new';
  Object.assign(form, blank(), i && {
    title: i.title, details: i.details ?? '', modelIds: [...i.modelIds], browser: i.browser ?? '', minVersion: i.minVersion?.toString() ?? '',
    maxVersion: i.maxVersion?.toString() ?? '', os: i.os ?? '', platform: i.platform ?? '', connection: i.connection ?? '', state: i.state,
    url: i.url ?? '', status: i.status,
  });
}
const num = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Math.round(Number(s)) : undefined);
function save() {
  const old = props.db.issues.find((i) => i.id === editing.value);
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
  emit('save', 'issue', issue);
  editing.value = null;
}
const toggle = (i: KnownIssue) => emit('save', 'issue', { ...i, state: i.state === 'open' ? 'fixed' : 'open' });
/** Shipped issues go into the game with the shipped layouts (docs/CONTROLLER_DB.md, "Shipping"). */
const ship = (i: KnownIssue, on: boolean) => emit('save', 'issue', {
  ...i, status: on ? 'shipped' : i.tested ? 'tested' : i.sources.some((s) => s.url) ? 'looked_up' : 'guessed',
});
</script>

<template>
  <section class="issues">
    <h2>{{ tr.issuesTitle(db.issues.length) }}</h2>
    <div class="row">
      <select v-model="filter" :aria-label="tr.show" :title="tr.tips.filter">
        <option value="all">{{ tr.showAll }}</option><option value="open">{{ tr.showOpen }}</option><option value="here">{{ tr.showHere }}</option>
      </select>
      <button type="button" :title="tr.tips.addIssue" @click="edit(null)">{{ tr.addIssue }}</button>
    </div>

    <div v-if="editing" class="card form">
      <label class="wide">{{ tr.issueTitle }} <input v-model="form.title" maxlength="200"></label>
      <label class="wide">{{ tr.details }} <textarea v-model="form.details" rows="3" maxlength="4000" /></label>
      <label class="wide">{{ tr.models }}
        <select v-model="form.modelIds" multiple size="5"><option v-for="m in db.models" :key="m.id" :value="m.id">{{ m.name }}</option></select>
      </label>
      <p class="muted small">{{ tr.modelsHelp }}</p>
      <label>{{ tr.browser }} <input v-model="form.browser" maxlength="200" placeholder="chromium, firefox, safari"></label>
      <label>{{ tr.fromVersion }} <input v-model="form.minVersion" size="5" inputmode="numeric"></label>
      <label>{{ tr.toVersion }} <input v-model="form.maxVersion" size="5" inputmode="numeric"></label>
      <label>{{ tr.os }} <input v-model="form.os" maxlength="200" placeholder="windows, android, macos"></label>
      <label>{{ tr.platform }} <select v-model="form.platform"><option value="" /><option v-for="p in PLATFORMS" :key="p" :value="p">{{ p }}</option></select></label>
      <label>{{ tr.connection }} <select v-model="form.connection"><option value="" /><option v-for="c in CONNECTION_KINDS" :key="c" :value="c">{{ tr.connectionKinds[c] }}</option></select></label>
      <label>{{ tr.state }} <select v-model="form.state"><option value="open">{{ tr.issueStates.open }}</option><option value="fixed">{{ tr.issueStates.fixed }}</option></select></label>
      <label>{{ tr.statusLabel }} <select v-model="form.status"><option v-for="s in FACT_STATUSES" :key="s" :value="s" :disabled="!HAND.includes(s)">{{ tr.status[s] }}</option></select></label>
      <label class="wide">{{ tr.link }} <input v-model="form.url" maxlength="500" placeholder="https://"></label>
      <div class="row">
        <button type="button" :disabled="busy || !form.title.trim()" @click="save">{{ tr.save }}</button>
        <button type="button" @click="editing = null">{{ tr.cancel }}</button>
      </div>
    </div>

    <p v-if="!list.length" class="muted">{{ tr.noIssues }}</p>
    <div v-for="i in list" :key="i.id" class="card">
      <div>
        <strong :class="{ fixed: i.state === 'fixed' }">{{ i.title }}</strong>
        <span class="muted"> · {{ tr.issueStates[i.state] }}</span>
        <span :class="['status', i.status]">{{ tr.status[i.status] }}</span>
        <span v-if="hereAny.has(i.id)" class="badge">{{ tr.appliesHere }}</span>
      </div>
      <div class="muted small">{{ scope(i) }}</div>
      <p v-if="i.details">{{ i.details }}</p>
      <div class="muted small">
        <span v-for="(s, k) in i.sources" :key="k">
          <a v-if="s.url" :href="s.url" target="_blank" rel="noopener noreferrer">{{ s.title ?? s.url }}</a><span v-else>{{ s.title ?? s.note ?? s.kind }}</span> ({{ s.at }})<span v-if="k < i.sources.length - 1"> · </span>
        </span>
      </div>
      <div class="row">
        <button type="button" @click="edit(i)">{{ tr.edit }}</button>
        <button type="button" :title="tr.tips.markFixed" @click="toggle(i)">{{ i.state === 'open' ? tr.markFixed : tr.markOpen }}</button>
        <button type="button" :title="tr.tips.shipIssue" @click="ship(i, i.status !== 'shipped')">{{ i.status === 'shipped' ? tr.unship : tr.ship }}</button>
        <button type="button" class="danger" @click="emit('remove', 'issue', i.id)">{{ tr.remove }}</button>
      </div>
    </div>
  </section>
</template>
