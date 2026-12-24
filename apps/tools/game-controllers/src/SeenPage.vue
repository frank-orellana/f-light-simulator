<script setup lang="ts">
// The controllers players connected, from telemetry: searched, filtered and sorted, with
// everything known about each before adding it. One controller can call itself several things:
// the ids that match one controller of the database share its card. An id many controllers
// share (Firefox says "xinput" for every Xbox-like pad) always has a card of its own.
import { computed, ref, watch } from 'vue';
import { isSharedKey } from '@f-light/core/controllerInfo';
import type { ControllerDb } from '@f-light/core/controllers/db';
import { isInputName } from '@f-light/core/input';
import { CONTROLLER_TYPES, type ControllerType } from '@f-light/core/profile';
import type { Seen } from './api';
import { t } from './i18n';
import Modal from './Modal.vue';
import { actionName, TYPE_ICON } from './ui';

const props = defineProps<{ db: ControllerDb; rows: Seen[] | null }>();
const emit = defineEmits<{ open: [modelId: string]; add: [row: Seen]; reload: [] }>();
const tr = t.controllerDb;
const ux = tr.ux;
const sp = ux.seenPage;

/** Ids shown on a card; the details list them all. */
const SHORT = 4;

const uniq = (list: (string | null | undefined)[]) => [...new Set(list.filter((x): x is string => !!x))];
const namesOf = (row: Seen) => uniq(row.saved.flatMap((s) => s.names ?? []));
/** When it was last connected or saved. */
const lastOf = (row: Seen) => Math.max(row.lastAt, ...row.saved.map((s) => s.lastAt ?? 0));

const groups = computed(() => {
  const by = new Map<string, Seen[]>();
  for (const row of props.rows ?? []) {
    const k = isSharedKey(row.key) || !row.modelId ? `key:${row.key}` : row.modelId;
    by.set(k, [...(by.get(k) ?? []), row]);
  }
  return [...by].map(([id, rows]) => {
    const shared = isSharedKey(rows[0].key);
    const model = props.db.models.find((m) => m.id === rows[0].modelId) ?? null;
    const names = uniq(rows.flatMap(namesOf));
    const ids = uniq(rows.flatMap((r) => [r.key, ...r.ids]));
    const browsers = uniq(rows.flatMap((r) => r.saved.map((s) => s.browser)));
    const type = (model?.type ?? rows.flatMap((r) => r.saved)[0]?.controllerType ?? rows.find((r) => r.detectedType)?.detectedType ?? null) as ControllerType | null;
    return {
      id, rows, shared, model, names, ids, browsers, type, title: (shared ? sp.xboxStyle : model?.name ?? names[0]) ?? rows[0].ids[0] ?? rows[0].key,
      // One player can be behind several ids: the most any has, not their sum.
      installs: Math.max(...rows.map((r) => r.installs)), setups: rows.reduce((n, r) => n + r.saved.length, 0),
      lastAt: Math.max(...rows.map(lastOf)),
    };
  });
});
type Group = (typeof groups.value)[number];

const query = ref('');
const where = ref<'all' | 'new' | 'known'>('all');
const type = ref<ControllerType | ''>('');
const SORTS = {
  last: (a: Group, b: Group) => b.lastAt - a.lastAt,
  installs: (a: Group, b: Group) => b.installs - a.installs,
  setups: (a: Group, b: Group) => b.setups - a.setups,
  name: (a: Group, b: Group) => a.title.localeCompare(b.title),
};
const sort = ref<keyof typeof SORTS>('last');
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean);
  return groups.value.filter((g) => {
    if (where.value !== 'all' && (where.value === 'known') !== !!g.model) return false;
    if (type.value && g.type !== type.value) return false;
    const text = [g.title, g.model?.maker, ...g.names, ...g.ids, ...g.browsers].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  }).sort((a, b) => SORTS[sort.value](a, b) || a.title.localeCompare(b.title));
});

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const when = (at: number | undefined) => (at ? date.format(at) : sp.unknown);

const openId = ref<string | null>(null);
const details = computed(() => groups.value.find((g) => g.id === openId.value) ?? null);
watch(details, (d) => { if (!d) openId.value = null; });
const modal = ref<InstanceType<typeof Modal>>();
const newestFirst = (row: Seen) => [...row.saved].sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0));
/** "Roll: Axis 1 (inverted)" for each action of a saved setup, by channel. */
function mapped(s: Seen['saved'][number]) {
  return Object.entries(s.layout ?? {}).sort(([, a], [, b]) => a.channel - b.channel).map(([name, b]) => {
    const channel = s.axes !== undefined && b.channel >= s.axes ? t.inputNames.button(b.channel - s.axes + 1) : t.inputNames.axis(b.channel + 1);
    return { name, action: isInputName(name) ? actionName(name) : name, channel: b.hat ? `${channel} ${b.hat}` : channel, inverted: b.sign === -1 };
  });
}
</script>

<template>
  <div class="page-head">
    <div><h1>{{ tr.seenTitle }}</h1><p class="lede">{{ tr.seenHelp }}</p></div>
    <button type="button" :title="tr.tips.reload" @click="emit('reload')">↻ {{ tr.reload }}</button>
  </div>
  <div v-if="rows && !rows.length" class="empty"><span class="big">📭</span><span>{{ tr.seenNone }}</span></div>
  <template v-else-if="rows">
    <div class="row seen-tools">
      <input v-model="query" type="search" class="search grow" :placeholder="sp.search" :aria-label="sp.search">
      <select v-model="where" :aria-label="sp.show" :title="sp.whereTip"><option v-for="(text, k) in sp.where" :key="k" :value="k">{{ text }}</option></select>
      <select v-model="type" :aria-label="tr.type" :title="sp.typeTip"><option value="">{{ sp.everyType }}</option><option v-for="k in CONTROLLER_TYPES" :key="k" :value="k">{{ t.controllerTypes[k] }}</option></select>
      <label class="row small muted" :title="sp.sortTip">{{ sp.sortBy }} <select v-model="sort"><option v-for="(text, k) in sp.sorts" :key="k" :value="k">{{ text }}</option></select></label>
    </div>
    <p v-if="!shown.length" class="muted">{{ sp.noneMatch }}</p>
    <div v-else class="grid">
      <div v-for="g in shown" :key="g.id" class="card">
        <div class="row">
          <span class="type-icon">{{ g.type ? TYPE_ICON[g.type] : '❔' }}</span>
          <div class="grow" style="min-width: 0">
            <div class="title">{{ g.title }}</div>
            <div class="small muted">{{ sp.lastSeen(when(g.lastAt)) }}</div>
          </div>
        </div>
        <div class="row">
          <span class="pill plain" :title="sp.installsTip">{{ tr.installs(g.installs) }}</span><span class="pill plain" :title="sp.setupsTip">{{ tr.setups(g.setups) }}</span>
          <span v-if="g.model" class="pill tested" :title="ux.inDbTip">{{ ux.inDb }}</span><span v-else class="pill guessed" :title="ux.notInDbTip">{{ ux.notInDb }}</span>
          <span v-if="g.shared" class="pill plain" :title="sp.xinput">{{ sp.shared }}</span>
        </div>
        <dl class="facts small">
          <dt>{{ sp.ids }}</dt><dd><code v-for="id in g.ids.slice(0, SHORT)" :key="id">{{ id }}</code><span v-if="g.ids.length > SHORT" class="muted">{{ sp.moreIds(g.ids.length - SHORT) }}</span></dd>
          <template v-if="g.names.length"><dt>{{ sp.names }}</dt><dd>{{ g.names.join(', ') }}</dd></template>
          <template v-if="g.browsers.length"><dt>{{ sp.browsers }}</dt><dd>{{ g.browsers.join(', ') }}</dd></template>
        </dl>
        <div class="row foot">
          <button v-if="g.model" type="button" :title="tr.tips.open" @click="emit('open', g.model.id)">{{ tr.open }}</button>
          <button v-else type="button" class="primary" :title="tr.tips.addThis" @click="emit('add', g.rows[0])">{{ ux.addController }}</button>
          <button type="button" :title="sp.detailsHelp" @click="openId = g.id">{{ sp.details }}</button>
        </div>
      </div>
    </div>
  </template>

  <Modal v-if="details" ref="modal" wide :title="details.title" :subtitle="sp.detailsHelp" @close="openId = null">
    <section v-for="row in details.rows" :key="row.key" class="stack seen-row">
      <h3><code>{{ row.key }}</code></h3>
      <p v-if="isSharedKey(row.key)" class="callout info small">{{ sp.xinput }}</p>
      <dl class="facts small">
        <dt>{{ sp.ids }}</dt><dd><code v-for="id in row.ids" :key="id">{{ id }}</code><span v-if="!row.ids.length">{{ sp.unknown }}</span></dd>
        <dt>{{ sp.detected }}</dt><dd>{{ row.detectedType ? t.controllerTypes[row.detectedType as ControllerType] ?? row.detectedType : sp.unknown }}</dd>
        <dt>{{ sp.seen }}</dt><dd>{{ when(lastOf(row)) }} · {{ tr.installs(row.installs) }}</dd>
      </dl>
      <h4>{{ ux.savedSetups }} ({{ row.saved.length }})</h4>
      <p class="small muted">{{ row.saved.length ? sp.setupsHelp : sp.noSetups }}</p>
      <details v-for="(s, i) in newestFirst(row)" :key="i" class="seen-setup">
        <summary>{{ [when(s.lastAt), s.names?.join(', '), s.browser, tr.installs(s.installs), sp.controls(Object.keys(s.layout ?? {}).length)].filter(Boolean).join(' · ') }}</summary>
        <p class="small muted">{{ t.controllerTypes[s.controllerType as ControllerType] ?? s.controllerType }}<template v-if="s.axes !== undefined"> · {{ tr.counts(!!s.standard, s.axes, s.buttons ?? 0) }}</template></p>
        <ul class="channel-list">
          <li v-for="m in mapped(s)" :key="m.name"><code>{{ m.channel }}</code><span>{{ m.action }}</span><span v-if="m.inverted" class="small muted">({{ tr.inverted }})</span></li>
        </ul>
      </details>
    </section>
    <template #footer>
      <button type="button" class="ghost" :title="tr.closeDialog" @click="modal?.close()">{{ tr.closeDialog }}</button>
      <button v-if="details.model" type="button" class="primary" :title="tr.tips.open" @click="emit('open', details.model.id)">{{ tr.open }}</button>
      <button v-else type="button" class="primary" :title="tr.tips.addThis" @click="emit('add', details.rows[0]); openId = null">{{ ux.addController }}</button>
    </template>
  </Modal>
</template>
