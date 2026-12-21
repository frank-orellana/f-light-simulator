<script setup lang="ts">
// Home: every place, one plain status each and the next thing to do; batch actions on ticked rows.
import { computed, ref } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import NewPlaceDialog from '../parts/NewPlaceDialog.vue';
import StatusChip from '../parts/StatusChip.vue';
import { loadPlaces, startedBatch, store } from '../store.ts';
import type { PlaceKind, PlaceRow } from '../types.ts';
import { bytes, day, go } from '../util.ts';

type Filter = 'all' | 'bundled' | 'attention' | 'notReleased' | 'notBuilt';
const filter = ref<Filter>('all');
const kind = ref<PlaceKind | ''>('');
const query = ref('');
const picked = ref(new Set<string>());
const menu = ref('');
const busy = ref(false);
const message = ref('');
const showNew = ref(false);

const needsAttention = (p: PlaceRow) => p.status === 'oldBuilder' || p.status === 'newer';
const counts = computed(() => ({
  all: store.places.length,
  bundled: store.places.filter((p) => p.bundledVersion != null).length,
  attention: store.places.filter(needsAttention).length,
  notReleased: store.places.filter((p) => p.status === 'notReleased').length,
  notBuilt: store.places.filter((p) => p.status === 'notBuilt').length,
}));
const old = computed(() => store.places.filter((p) => p.status === 'oldBuilder'));
const newer = computed(() => store.places.filter((p) => p.status === 'newer'));

const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  return store.places.filter((p) => {
    if (filter.value === 'bundled' && p.bundledVersion == null) return false;
    if (filter.value === 'attention' && !needsAttention(p)) return false;
    if (filter.value === 'notReleased' && p.status !== 'notReleased') return false;
    if (filter.value === 'notBuilt' && p.status !== 'notBuilt') return false;
    if (kind.value && p.kind !== kind.value) return false;
    return !q || `${p.code ?? ''} ${p.slug} ${p.name} ${p.imagerySource ?? ''}`.toLowerCase().includes(q);
  });
});
const allPicked = computed(() => shown.value.length > 0 && shown.value.every((p) => picked.value.has(p.slug)));
const pickedRows = computed(() => store.places.filter((p) => picked.value.has(p.slug)));
const running = computed(() => store.batch?.status === 'running' || store.build?.status === 'running');

function toggle(slug: string): void {
  const s = new Set(picked.value);
  if (s.has(slug)) s.delete(slug);
  else s.add(slug);
  picked.value = s;
}
function toggleAll(): void {
  picked.value = allPicked.value ? new Set() : new Set(shown.value.map((p) => p.slug));
}
const open = (p: PlaceRow, step: 'overview' | 'photos' | 'release' = 'overview') => go({ page: 'place', slug: p.slug, step });

async function act(fn: () => Promise<unknown>, done?: string): Promise<void> {
  busy.value = true;
  message.value = '';
  try {
    await fn();
    if (done) message.value = done;
  } catch (e) {
    message.value = `${t.common.failed}: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    busy.value = false;
    menu.value = '';
    await loadPlaces();
  }
}

/** Rebuilds with each place's own settings, then releases again where it already was. */
const rebuild = (slugs: string[]) => act(async () => startedBatch(await api.batch({ mode: 'slugs', slugs, autoSync: true })));
/** Releases newer builds where they already are (the app's bundle today). */
const rerelease = (rows: PlaceRow[]) => act(async () => {
  for (const p of rows.filter((r) => r.status === 'newer')) await api.bundle(p.slug);
}, t.places.released);
const fixAll = () => act(async () => {
  for (const p of newer.value) await api.bundle(p.slug);
  if (old.value.length) startedBatch(await api.batch({ mode: 'slugs', slugs: old.value.map((p) => p.slug), autoSync: true }));
});
function deleteBuild(p: PlaceRow): void {
  if (!confirm(t.place.confirmDeleteBuild(p.name))) return;
  act(() => api.deleteBuild(p.slug), t.place.buildDeleted).catch(console.error);
}
function deleteEverything(p: PlaceRow): void {
  if (!confirm(t.place.confirmDeleteAll(p.name))) return;
  act(() => api.deleteEverything(p.slug), t.place.allDeleted).catch(console.error);
}
const kindIcon: Record<PlaceKind, string> = { airport: '✈', nature: '⛰', city: '🏙', field: '⌖' };
function sizePct(p: PlaceRow): number {
  return p.budget_mb ? Math.min(100, (p.totalBytes / 1e6 / p.budget_mb) * 100) : 0;
}
</script>

<template>
  <div class="home" @click="menu = ''">
    <div class="home-hd">
      <div>
        <h1>{{ t.places.title }}</h1>
        <div class="muted">{{ t.places.summary(counts.all, counts.bundled) }}</div>
      </div>
      <button class="btn pri big" :data-tip="t.places.newTip" @click="showNew = true">＋ {{ t.places.new }}</button>
    </div>

    <div v-if="store.error" class="notice err">{{ t.common.serverError(store.error) }}</div>
    <div v-if="message" class="notice">{{ message }}</div>

    <div v-if="old.length || newer.length" class="attn">
      <div style="font-size:22px">⚠</div>
      <div class="t">
        <b>{{ t.places.attention(old.length + newer.length) }}</b>
        <div class="small muted">{{ t.places.attentionWhy(old.length, newer.length) }}</div>
      </div>
      <button class="btn" @click="filter = 'attention'">{{ t.places.showThem }}</button>
      <button class="btn pri" :disabled="busy || running" :data-tip="t.places.fixAllTip" @click="fixAll">{{ t.places.fixAll(old.length, newer.length) }}</button>
    </div>

    <div v-if="store.batch" class="notice">
      <div class="row" style="justify-content:space-between">
        <b>{{ store.batch.status === 'running' ? t.places.batchRunning : t.places.batchDone(store.batch.status) }}</b>
        <span class="small muted">{{ store.batch.stage }}</span>
        <button v-if="store.batch.status === 'running'" class="btn sm danger" @click="act(api.cancelBatch)">{{ t.common.stop }}</button>
      </div>
      <div class="prog"><i :style="{ width: `${store.batch.progress}%` }"></i></div>
      <details><summary class="small">{{ t.common.log }}</summary><pre class="log">{{ store.batch.log.slice(-40).join('\n') }}</pre></details>
    </div>

    <div class="filters">
      <button v-for="f in (['all', 'bundled', 'attention', 'notReleased', 'notBuilt'] as Filter[])" :key="f" class="f" :class="{ on: filter === f }"
        :data-tip="t.places.filterTips[f]" @click="filter = f">{{ t.places.filters[f] }} {{ counts[f] }}</button>
      <select v-model="kind" class="f" :data-tip="t.places.kindTip">
        <option value="">{{ t.places.anyKind }}</option>
        <option v-for="k in (['airport', 'nature', 'city', 'field'] as PlaceKind[])" :key="k" :value="k">{{ t.kinds[k] }}</option>
      </select>
      <input v-model="query" type="search" :placeholder="t.places.find" :data-tip="t.places.findTip">
    </div>

    <div v-if="!store.places.length" class="empty">
      <b>{{ t.places.none }}</b>
      <div class="small">{{ t.places.noneHint }}</div>
    </div>
    <table v-else class="pl">
      <tbody>
      <tr>
        <th style="width:28px"><input type="checkbox" :checked="allPicked" :data-tip="t.places.selectAll" @change="toggleAll"></th>
        <th>{{ t.places.cols.place }}</th>
        <th :data-tip="t.places.cols.buildTip">{{ t.places.cols.build }}</th>
        <th :data-tip="t.places.cols.detailTip">{{ t.places.cols.detail }}</th>
        <th :data-tip="t.places.cols.availableTip">{{ t.places.cols.available }}</th>
        <th :data-tip="t.places.cols.sizeTip">{{ t.places.cols.size }}</th>
        <th>{{ t.places.cols.updated }}</th>
        <th></th>
      </tr>
      <tr v-for="p in shown" :key="p.slug" class="click" :class="{ sel: picked.has(p.slug) }" @click="open(p)">
        <td @click.stop><input type="checkbox" :checked="picked.has(p.slug)" @change="toggle(p.slug)"></td>
        <td class="pname">
          <b>{{ p.code && p.code !== p.name ? `${p.code} · ` : '' }}{{ p.name }}</b>
          <span>{{ kindIcon[p.kind] }} {{ t.kinds[p.kind] }} · {{ p.imagerySource ?? t.places.noPhotos }}</span>
        </td>
        <td><StatusChip :status="p.status" :row="p" /></td>
        <td><span class="tag" :class="{ star: p.tier === 'hero' }">{{ t.tiers[p.tier] }}</span></td>
        <td>
          <span class="tag" :class="p.online ? 'b' : 'off'" :data-tip="p.online ? t.places.online : t.places.notOnline">{{ t.release.online }}</span>
          <span v-if="p.bundledVersion == null" class="tag off" :data-tip="t.places.notInApp">{{ t.release.app }}</span>
          <span v-else-if="p.bundledVersion === p.version && p.status !== 'newer'" class="tag b" :data-tip="t.places.inApp">{{ t.release.app }}</span>
          <span v-else class="tag old" :data-tip="t.places.olderInApp(p.bundledVersion, p.version ?? 0)">{{ t.release.app }} v{{ p.bundledVersion }}</span>
        </td>
        <td>
          <template v-if="p.totalBytes">
            <div class="small">{{ bytes(p.totalBytes) }}</div>
            <div class="prog" style="height:5px;margin:2px 0;width:90px"><i :style="{ width: `${sizePct(p)}%`, background: sizePct(p) >= 100 ? '#f59e0b' : undefined }"></i></div>
          </template>
          <span v-else class="muted">—</span>
        </td>
        <td class="small muted">{{ day(p.updated) }}</td>
        <td class="acts" @click.stop>
          <button class="btn sm ghost" :data-tip="t.places.openTip" @click="open(p)">{{ t.places.open }}</button>
          <button v-if="p.status === 'oldBuilder'" class="btn sm pri" :disabled="busy || running" :data-tip="t.places.rebuildTip" @click="rebuild([p.slug])">{{ t.places.rebuild }}</button>
          <button v-else-if="p.status === 'newer'" class="btn sm pri" :data-tip="t.places.releaseNewerTip" @click="open(p, 'release')">{{ t.places.releaseV(p.version ?? 0) }}</button>
          <button v-else-if="p.status === 'notReleased'" class="btn sm" :data-tip="t.places.releaseTip" @click="open(p, 'release')">{{ t.places.release }}</button>
          <button v-else-if="p.status === 'notBuilt'" class="btn sm" :data-tip="t.places.continueTip" @click="open(p, 'photos')">{{ t.places.continue }}</button>
          <span class="menu">
            <button class="btn sm ghost" :data-tip="t.places.moreTip" @click="menu = menu === p.slug ? '' : p.slug">⋯</button>
            <div v-if="menu === p.slug" class="pop">
              <button :disabled="p.status === 'notBuilt' || busy" @click="deleteBuild(p)">{{ t.place.deleteBuild }}</button>
              <button class="danger" :disabled="busy || p.bundledVersion != null" :data-tip="p.bundledVersion != null ? t.place.unbundleFirst : ''" @click="deleteEverything(p)">{{ t.place.deleteAll }}</button>
            </div>
          </span>
        </td>
      </tr>
      </tbody>
    </table>

    <div v-if="picked.size" class="selbar">
      <b>{{ t.places.selected(picked.size) }}</b>
      <span class="small" style="color:#94a3b8">{{ pickedRows.map((p) => p.code ?? p.name).join(', ') }}</span>
      <span style="flex:1"></span>
      <button class="btn sm" @click="picked = new Set()">{{ t.common.clear }}</button>
      <button class="btn sm" :disabled="busy || !pickedRows.some((p) => p.status === 'newer')" :data-tip="t.places.releaseSelectedTip" @click="rerelease(pickedRows)">{{ t.places.release }}</button>
      <button class="btn sm pri" :disabled="busy || running || !pickedRows.some((p) => p.buildable && p.status !== 'notBuilt')" :data-tip="t.places.rebuildSelectedTip"
        @click="rebuild(pickedRows.filter((p) => p.buildable && p.status !== 'notBuilt').map((p) => p.slug))">{{ t.places.rebuildN(pickedRows.filter((p) => p.buildable && p.status !== 'notBuilt').length) }}</button>
    </div>
    <NewPlaceDialog v-if="showNew" @close="showNew = false" />
  </div>
</template>
