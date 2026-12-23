<script setup lang="ts">
// Releases: every place, map scenery and race in one list, with what the game has, what is waiting
// and what stands in the way (docs/CONTENT_RELEASES.md). Edit build targets here. A place is released from
// its Release step. Race and map scenery reviews open in the builder.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n/index.ts';
import { filterContent, type ContentFilter, type ContentRow, type ContentState, type ContentType } from '../../contentCatalogue.ts';
import { api } from '../api.ts';
import { builderUrl, onBuildsDone, store } from '../store.ts';
import { bytes, go } from '../util.ts';

const props = defineProps<{ focus: string }>();
const rows = ref<ContentRow[]>([]);
const loaded = ref(false);
const error = ref('');
const show = ref<ContentFilter['show']>('all');
const type = ref<ContentType | ''>('');
const target = ref<ContentFilter['target']>('');
const query = ref('');
const SHOW: ContentFilter['show'][] = ['all', 'unpublished', 'released', 'blocked'];
const TYPES: ContentType[] = ['place', 'scenery', 'race'];
const TARGETS = ['web', 'android', 'ios', 'desktop', 'steam', 'quest'] as const;

const editing = ref<ContentRow>();
const picked = ref<string[]>([]);
const saving = ref(false);
const failed = ref(false);
function choose(row: ContentRow) {
  editing.value = row;
  picked.value = [...(row.requested ?? [])];
  failed.value = false;
}
async function saveTargets() {
  const row = editing.value;
  if (!row?.revision || saving.value) return;
  saving.value = true;
  try {
    await api.setTargets(row.key, picked.value, row.revision);
    editing.value = undefined;
    await load();
  } catch {
    failed.value = true;
  } finally {
    saving.value = false;
  }
}
async function load(): Promise<void> {
  try {
    rows.value = await api.content();
    error.value = '';
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    loaded.value = true;
  }
}
/** Drafts are saved in the builder's own tab: back here, the list is read again. */
const onFocus = () => { load().catch(console.error); };
const stop = onBuildsDone(onFocus);
onMounted(() => {
  onFocus();
  window.addEventListener('focus', onFocus);
});
onBeforeUnmount(() => {
  stop();
  window.removeEventListener('focus', onFocus);
});

const filter = computed(() => ({ type: type.value, target: target.value, query: query.value, focus: props.focus }));
const shown = computed(() => filterContent(rows.value, { ...filter.value, show: show.value }));
/** Each chip counts what it would show with the other filters as they are. */
const counts = computed(() => Object.fromEntries(SHOW.map((s) => [s, filterContent(rows.value, { ...filter.value, show: s }).length])) as Record<ContentFilter['show'], number>);
const nameOf = (row: Pick<ContentRow, 'name' | 'handMade'>) => (row.handMade ? t.releases.maps[row.name as 'town'] ?? row.name : row.name);
const label = (key: string) => {
  const row = rows.value.find((r) => r.key === key);
  return row ? `${t.releases.types[row.type]} · ${nameOf(row)}` : key;
};
/** What a race and its map's scenery go out with, when something moved between them. */
const tiedTo = (row: ContentRow) => (row.type === 'scenery' ? row.paired && `${t.releases.types.race} · ${row.paired}`
  : row.type === 'race' && rows.value.some((r) => r.paired === row.id) ? t.releases.types.scenery : '');
/** The builder's words for a race and map scenery: a draft is a draft, released before or not. */
function stateOf(row: ContentRow): { text: string; tip: string } {
  const { states, stateTips, raceState, raceTips, sceneryTips } = t.releases;
  if (row.type === 'place' || row.state === 'notBuilt') return { text: states[row.state], tip: stateTips[row.state] };
  return row.type === 'race' ? { text: raceState[row.state], tip: raceTips[row.state] }
    : { text: states[row.state === 'released' ? 'released' : 'draft'], tip: sceneryTips[row.state] };
}
/** The builder's review, with this row's part ticked. */
const reviewUrl = (row: ContentRow) => builderUrl(row.type === 'race' || row.paired ? { track: row.paired ?? row.id } : { map: row.id, panel: 'scenery' })
  + '&review=' + row.type;
const placeOf = (row: ContentRow) => t.releases.maps[row.placeName as 'town'] ?? row.placeName;
const cls: Record<ContentState, string> = { draft: 'mute', changes: 'info', released: 'ok', notBuilt: 'mute' };
const icon: Record<ContentType, string> = { place: '⛰', scenery: '⛲', race: '🏁' };
const filtered = computed(() => show.value !== 'all' || !!type.value || !!target.value || !!query.value || !!props.focus);
function clear(): void {
  show.value = 'all';
  type.value = target.value = query.value = '';
  if (props.focus) go({ page: 'releases', focus: '' });
}
</script>

<template>
  <div class="home">
    <div class="home-hd">
      <div>
        <h1>{{ t.releases.title }}</h1>
        <div class="muted">{{ t.releases.lead }}</div>
      </div>
    </div>
    <div v-if="error" class="notice err">{{ t.common.serverError(error) }}</div>
    <div v-if="focus" class="notice row">
      <span>{{ t.releases.only(label(focus)) }}</span>
      <button class="btn sm" :data-tip="t.releases.showAllTip" @click="go({ page: 'releases', focus: '' })">{{ t.releases.showAll }}</button>
    </div>

    <section v-if="editing" class="notice" :data-tip="t.releases.packTip">
      <b :data-tip="t.releases.packTip">{{ t.releases.pack }} · {{ editing.id }}</b>
      <p :data-tip="t.releases.packTip">{{ t.releases.packHelp }}</p>
      <div class="filters" :data-tip="t.releases.packTip">
        <label v-for="targetName in TARGETS" :key="targetName" :data-tip="t.releases.packTip">
          <input v-model="picked" type="checkbox" :value="targetName" :disabled="saving" :title="t.releases.packTip">
          {{ t.release.targets[targetName] }}
        </label>
        <button class="btn sm" :disabled="saving" :data-tip="t.releases.cancelPackTip" @click="editing = undefined">{{ t.releases.cancelPack }}</button>
        <button class="btn sm" :disabled="saving" :data-tip="t.releases.savePackTip" @click="saveTargets">{{ t.releases.savePack }}</button>
      </div>
      <p v-if="failed" class="notice err" :data-tip="t.releases.savePackTip">{{ t.releases.packFailed }}</p>
    </section>
    <div class="filters">
      <button v-for="f in SHOW" :key="f" class="f" :class="{ on: show === f }" :aria-pressed="show === f" :data-tip="t.releases.showTips[f]" @click="show = f">{{ t.releases.show[f] }} {{ counts[f] }}</button>
      <select v-model="type" class="f" :aria-label="t.releases.typeTip" :data-tip="t.releases.typeTip">
        <option value="">{{ t.releases.anyType }}</option>
        <option v-for="k in TYPES" :key="k" :value="k">{{ t.releases.types[k] }}</option>
      </select>
      <select v-model="target" class="f" :aria-label="t.releases.targetTip" :data-tip="t.releases.targetTip">
        <option value="">{{ t.releases.anyTarget }}</option>
        <option v-for="k in TARGETS" :key="k" :value="k">{{ t.release.targets[k] }}</option>
      </select>
      <input v-model="query" type="search" :aria-label="t.releases.findTip" :placeholder="t.releases.find" :data-tip="t.releases.findTip">
    </div>

    <div v-if="!loaded" class="muted">{{ t.common.loading }}</div>
    <div v-else-if="!shown.length && !error" class="empty">
      <b>{{ t.releases.none }}</b>
      <div v-if="filtered"><button class="btn sm" :data-tip="t.releases.showAllTip" @click="clear">{{ t.releases.showAll }}</button></div>
    </div>
    <div v-else-if="shown.length" class="wide">
      <table class="pl">
        <thead>
          <tr>
            <th>{{ t.releases.cols.item }}</th>
            <th>{{ t.releases.cols.place }}</th>
            <th :data-tip="t.releases.cols.stateTip">{{ t.releases.cols.state }}</th>
            <th :data-tip="t.releases.cols.bundledTip">{{ t.releases.cols.bundled }}</th>
            <th :data-tip="t.releases.cols.sizeTip">{{ t.releases.cols.size }}</th>
            <th :data-tip="t.releases.cols.blockersTip">{{ t.releases.cols.blockers }}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in shown" :key="row.key">
            <td class="pname">
              <b>{{ icon[row.type] }} {{ nameOf(row) }}</b>
              <span>{{ t.releases.types[row.type] }}<template v-if="row.objects"> · {{ row.type === 'race' ? t.scenery.raceObjects(row.objects) : t.releases.objects(row.objects) }}</template></span>
              <span v-if="row.models?.length" :data-tip="t.releases.modelsTip(row.models.join(', '))">{{ t.releases.models(row.models.length) }}</span>
            </td>
            <td>{{ row.type === 'place' ? '—' : placeOf(row) }}</td>
            <td>
              <span class="chip" :class="cls[row.state]" :data-tip="stateOf(row).tip">{{ stateOf(row).text }}</span>
              <div v-if="tiedTo(row)" class="small muted" :data-tip="t.releases.tiedTip">{{ t.releases.tied(tiedTo(row)!) }}</div>
              <div v-if="row.released !== null || row.working !== null" class="small muted">{{ t.releases.versions(row.released, row.working) }}</div>
            </td>
            <td>
              <span v-if="!row.bundleIn" class="muted" :data-tip="row.handMade ? t.releases.bundledCode : t.releases.bundledRace">{{ row.handMade ? t.releases.everyBuild : '—' }}</span>
              <span v-else-if="!row.bundleIn.length" class="small muted" :data-tip="t.releases.downloadOnlyTip">{{ t.releases.downloadOnly }}</span>
              <span v-else-if="row.bundleIn.length === TARGETS.length" class="small">{{ t.releases.everyBuild }}</span>
              <span v-else class="small">{{ row.bundleIn.map((k) => t.release.targets[k]).join(', ') }}</span>
            </td>
            <td class="small">{{ row.bytes === null ? '—' : bytes(row.bytes) }}</td>
            <td>
              <div v-for="b in row.blockers" :key="b.code"><span class="tag old" :data-tip="b.detail ?? t.releases.blockerTips[b.code]">{{ t.releases.blockers[b.code] }}</span></div>
              <span v-if="!row.blockers.length" class="muted">—</span>
            </td>
            <td class="acts">
              <button v-if="row.requested" class="btn sm" :disabled="saving" :data-tip="t.releases.packTip" @click="choose(row)">{{ t.releases.pack }}</button>
              <a v-if="row.type !== 'place' && row.state !== 'released' && !row.blockers.length" class="btn sm"
                :class="{ 'is-off': !store.builderUp }" target="_blank"
                :href="reviewUrl(row)"
                :data-tip="store.builderUp ? t.releases.reviewTip : t.overview.builderDownTip">{{ t.releases.review }} ↗</a>
              <a v-if="row.type === 'race'" class="btn sm" :class="{ 'is-off': !store.builderUp }" :href="builderUrl({ track: row.id })" target="_blank"
                :data-tip="store.builderUp ? t.releases.openRaceTip : t.overview.builderDownTip">{{ t.releases.openRace }} ↗</a>
              <a v-else-if="row.handMade || row.type === 'scenery'" class="btn sm" :class="{ 'is-off': !store.builderUp }" :href="builderUrl({ map: row.id, panel: 'scenery' })" target="_blank"
                :data-tip="store.builderUp ? t.releases.viewMapTip : t.overview.builderDownTip">{{ t.releases.viewMap }} ↗</a>
              <button v-else class="btn sm" :data-tip="t.releases.openPlaceTip" @click="go({ page: 'place', slug: row.id, step: 'release' })">{{ t.places.release }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
