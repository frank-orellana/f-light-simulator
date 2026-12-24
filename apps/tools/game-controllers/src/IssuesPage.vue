<script setup lang="ts">
// Known issues: what goes wrong with a controller in a given browser, version, OS, platform
// or connection, open or fixed (docs/CONTROLLER_DB.md). Setup shows the open ones that apply.
import { computed, ref } from 'vue';
import type { ControllerDb, KnownIssue } from '@f-light/core/controllers/db';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import { issuesFor } from '@f-light/core/controllers/match';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { t } from './i18n';
import IssueDialog from './IssueDialog.vue';
import StatusPill from './StatusPill.vue';
import { systemText } from './ui';

const props = defineProps<{ db: ControllerDb; sys: SystemInfo; busy: boolean }>();
const emit = defineEmits<{ save: [kind: RecordKind, record: AnyRecord]; remove: [kind: RecordKind, id: string] }>();
const tr = t.controllerDb;
const ux = tr.ux;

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
  i.browser || i.os || i.platform ? systemText(i) : '', i.minVersion || i.maxVersion ? `${i.minVersion ?? ''}–${i.maxVersion ?? ''}` : '',
  i.connection && tr.connectionKinds[i.connection],
].filter(Boolean).join(' · ');

const editing = ref<KnownIssue | 'new' | null>(null);
function saved(issue: KnownIssue) {
  emit('save', 'issue', issue);
  editing.value = null;
}
const toggle = (i: KnownIssue) => emit('save', 'issue', { ...i, state: i.state === 'open' ? 'fixed' : 'open' });
const remove = (i: KnownIssue) => { if (window.confirm(ux.removeIssue(i.title))) emit('remove', 'issue', i.id); };
/** Shipped issues go into the game with the shipped layouts (docs/CONTROLLER_DB.md, "Shipping"). */
const ship = (i: KnownIssue, on: boolean) => emit('save', 'issue', {
  ...i, status: on ? 'shipped' : i.tested ? 'tested' : i.sources.some((s) => s.url) ? 'looked_up' : 'guessed',
});
</script>

<template>
  <div class="issues">
    <header class="page-head">
      <div>
        <h1>{{ tr.issuesTitle(db.issues.length) }}</h1>
        <p class="lede">{{ ux.issuesLede }}</p>
      </div>
      <button type="button" class="primary" :title="tr.tips.addIssue" @click="editing = 'new'">＋ {{ tr.addIssue }}</button>
    </header>

    <div class="seg" role="group" :aria-label="tr.show" :title="tr.tips.filter" style="margin-bottom: 14px">
      <button v-for="f in (['all', 'open', 'here'] as const)" :key="f" type="button" :class="{ on: filter === f }" :aria-pressed="filter === f" @click="filter = f">
        {{ f === 'all' ? tr.showAll : f === 'open' ? tr.showOpen : tr.showHere }}</button>
    </div>

    <div v-if="!list.length" class="empty"><p>{{ tr.noIssues }}</p></div>
    <div class="grid">
      <article v-for="i in list" :key="i.id" class="card">
        <div class="spread">
          <span class="title" :class="{ fixed: i.state === 'fixed' }">{{ i.title }}</span>
          <span class="row">
            <span :class="['pill', i.state === 'open' ? 'close' : 'exact']" :title="ux.issueStateTips[i.state]">{{ tr.issueStates[i.state] }}</span>
            <StatusPill :status="i.status" :sources="i.sources" />
            <span v-if="hereAny.has(i.id)" class="pill here" :title="ux.appliesHereTip">{{ tr.appliesHere }}</span>
          </span>
        </div>
        <div class="muted small">{{ scope(i) }}</div>
        <p v-if="i.details" class="small">{{ i.details }}</p>
        <div v-if="i.sources.length" class="muted small">
          <span v-for="(s, k) in i.sources" :key="k">
            <a v-if="s.url" :href="s.url" target="_blank" rel="noopener noreferrer">{{ s.title ?? s.url }}</a><span v-else>{{ s.title ?? s.note ?? s.kind }}</span> ({{ s.at }})<span v-if="k < i.sources.length - 1"> · </span>
          </span>
        </div>
        <div class="foot row">
          <button type="button" class="sm" :title="tr.tips.editIssue" @click="editing = i">{{ tr.edit }}</button>
          <button type="button" class="sm ghost" :title="tr.tips.markFixed" @click="toggle(i)">{{ i.state === 'open' ? tr.markFixed : tr.markOpen }}</button>
          <button type="button" class="sm ghost" :title="tr.tips.shipIssue" @click="ship(i, i.status !== 'shipped')">{{ i.status === 'shipped' ? tr.unship : tr.ship }}</button>
          <span class="grow" />
          <button type="button" class="sm ghost danger" :title="tr.tips.removeIssue" @click="remove(i)">{{ tr.remove }}</button>
        </div>
      </article>
    </div>

    <IssueDialog v-if="editing" :db="db" :busy="busy" :issue="editing === 'new' ? null : editing" :sys="sys"
      @save="saved" @close="editing = null" />
  </div>
</template>
