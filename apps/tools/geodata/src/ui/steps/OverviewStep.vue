<script setup lang="ts">
// Overview: what the current build has, where it is available, and the airport, for reference.
import { computed, ref, watch } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import RaceChip from '../parts/RaceChip.vue';
import SizeBar from '../parts/SizeBar.vue';
import StepPanel from '../parts/StepPanel.vue';
import { builderUrl, loadPlaces, startedBatch, store } from '../store.ts';
import type { PlaceDetail, PlaceKind } from '../types.ts';
import { bytes, ftToM, go, when } from '../util.ts';

const props = defineProps<{ detail: PlaceDetail }>();
const emit = defineEmits<{ reload: [] }>();
const busy = ref(false);
const msg = ref('');
const pl = computed(() => props.detail.poi.place);
/** In the dev places index (Online or bundled): the track builder only sees those. */
const listed = computed(() => Boolean(pl.value) && props.detail.online);
const poi = computed(() => props.detail.poi);
const s = computed(() => props.detail.settings);
const budget = computed(() => s.value.budget_mb ?? props.detail.defaultBudget_mb);
const sourceName = (id: string | undefined) => (id ? store.sources.find((x) => x.id === id)?.name ?? id : '—');
const tileCount = computed(() => pl.value?.files.filter(f => f.path.startsWith('tiles/imagery/')).length ?? 0);
const ringsText = computed(() => (pl.value?.imagery?.rings ?? []).map((r) => t.overview.ring(t.areas.ringNames[r.name as 'far'] ?? r.name, r.half_m)).join(' · ') || '—');
const zoneText = computed(() => (pl.value?.detailZones ?? []).map((z) => t.overview.zone(z.radius_m, z.maxZoom)).join(' · ') || t.overview.noZone);
const features = computed(() => Object.entries(pl.value?.features ?? {}).filter(([, v]) => v).map(([k, v]) => `${t.scenery.short[k as 'trees'] ?? k} (${sourceName(v!.sourceId)})`).join(', ') || '—');
const credited = computed(() => (pl.value?.sources ?? []).length);
const slugOf = computed(() => s.value.slug);

async function act(fn: () => Promise<unknown>, done: string): Promise<void> {
  busy.value = true;
  msg.value = '';
  try {
    await fn();
    msg.value = done;
  } catch (e) {
    msg.value = `${t.common.failed}: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    busy.value = false;
    await loadPlaces();
    emit('reload');
  }
}
const rebuild = () => act(async () => startedBatch(await api.batch({ mode: 'slugs', slugs: [slugOf.value], autoSync: true })), t.overview.rebuildStarted);
function deleteBuild(): void {
  if (confirm(t.place.confirmDeleteBuild(s.value.name))) act(() => api.deleteBuild(slugOf.value), t.place.buildDeleted).catch(console.error);
}
function deleteAll(): void {
  if (!confirm(t.place.confirmDeleteAll(s.value.name))) return;
  act(() => api.deleteEverything(slugOf.value), t.place.allDeleted).then(() => go({ page: 'places' })).catch(console.error);
}
/** The name the player sees in the game's list; the slug (folder, links, tracks) stays. */
const name = ref(s.value.name);
watch(() => s.value.name, (n) => { name.value = n; });
const renamable = computed(() => !busy.value && name.value.trim() !== '' && name.value.trim() !== s.value.name && store.build?.status !== 'running' && store.batch?.status !== 'running');
function rename(): void {
  if (renamable.value) act(() => api.rename(slugOf.value, name.value.trim()), t.overview.renamed(name.value.trim(), pl.value != null && pl.value.bundledVersion != null)).catch(console.error);
}
async function setKind(kind: PlaceKind): Promise<void> {
  await api.saveSettings(slugOf.value, { kind });
  emit('reload');
}
</script>

<template>
  <StepPanel step="overview">
    <div v-if="msg" class="notice">{{ msg }}</div>
    <h3>{{ t.overview.currentBuild }}</h3>
    <div v-if="!pl" class="notice">{{ t.overview.notBuilt }} <a @click="go({ page: 'place', slug: slugOf, step: 'photos' })">{{ t.overview.startAtPhotos }}</a></div>
    <dl v-else class="kv">
      <dt :data-tip="t.overview.versionTip">{{ t.overview.version }}</dt>
      <dd>v{{ pl.version }} · {{ when(pl.built) }}</dd>
      <dt :data-tip="t.overview.builderTip(pl.currentBuilderVersion)">{{ t.overview.builder }}</dt>
      <dd>v{{ pl.builderVersion }} <span v-if="pl.needsRebuild" class="chip warn" :data-tip="t.status.oldBuilderTip(pl.builderVersion, pl.currentBuilderVersion)">{{ t.overview.old }}</span></dd>
      <dt>{{ t.overview.photos }}</dt><dd>{{ sourceName(pl.imagery?.rings[0]?.sourceId ?? pl.tileSourceId) }}</dd>
      <template v-if="tileCount || pl.detailPolygons.length || pl.detailTiles.length">
        <dt>{{ t.areas.sharp }}</dt><dd>{{ t.areas.tileCount(tileCount) }}</dd>
        <dt>{{ t.areas.circle }}</dt><dd>{{ zoneText }}</dd>
        <dt>{{ t.areas.polygon }}</dt><dd>{{ pl.detailPolygons.length }}</dd>
        <dt>{{ t.areas.paint }}</dt><dd>{{ pl.detailTiles.length }}</dd>
      </template>
      <template v-else>
        <dt :data-tip="t.overview.ringsTip">{{ t.overview.rings }}</dt><dd>{{ ringsText }}</dd>
        <dt :data-tip="t.overview.zoneTip">{{ t.overview.streamed }}</dt><dd>{{ zoneText }}</dd>
      </template>
      <dt>{{ t.overview.world }}</dt><dd>{{ pl.worldReach_m ? `${(pl.worldReach_m / 1000).toFixed(0)} km` : '—' }}</dd>
      <dt>{{ t.overview.range }}</dt><dd>{{ pl.flyingArea ? t.overview.rangeSet(pl.flyingArea.half_m) : t.overview.rangeDefault }}</dd>
      <dt>{{ t.overview.scenery }}</dt><dd>{{ features }}</dd>
      <dt>{{ t.overview.terrain }}</dt><dd>{{ pl.terrain ? sourceName(pl.terrain.sourceId) : '—' }}</dd>
    </dl>

    <template v-if="pl">
      <h3>{{ t.overview.size }}</h3>
      <SizeBar :files="pl.files" :budget-mb="budget" :overridden="s.budget_mb !== undefined" />

      <h3 :data-tip="t.overview.availableTip">{{ t.overview.available }}</h3>
      <dl class="kv">
        <dt :data-tip="t.release.appTip">{{ t.release.app }}</dt>
        <dd>
          <span v-if="pl.bundledVersion == null" class="tag off">{{ t.overview.notInApp }}</span>
          <span v-else-if="pl.syncState === 'synced'" class="tag b">v{{ pl.bundledVersion }}</span>
          <span v-else class="tag old">v{{ pl.bundledVersion }}</span>
        </dd>
        <dt :data-tip="t.release.onlineTip">{{ t.release.online }}</dt>
        <dd><span class="tag" :class="detail.online ? 'b' : 'off'">{{ detail.online ? t.overview.online(pl.version) : t.overview.notOnline }}</span></dd>
      </dl>
      <div v-if="detail.status === 'notReleased' || detail.status === 'newer'" class="small muted" style="margin-top:4px">
        {{ t.overview.notReleasedYet(pl.version) }} <a @click="go({ page: 'place', slug: slugOf, step: 'release' })">{{ t.overview.releaseIt }}</a>
      </div>

      <h3>{{ t.overview.licences }}</h3>
      <div class="small">
        <span class="chip" :class="pl.shippable ? 'ok' : 'err'" :data-tip="pl.shippable ? t.release.canShipTip : pl.reasons.join('\n')">{{ pl.shippable ? t.release.canShip : t.release.cannotShip }}</span>
        · {{ t.overview.sources(credited) }} · <a @click="go({ page: 'place', slug: slugOf, step: 'release' })">{{ t.overview.details }}</a>
      </div>
    </template>

    <h3 :data-tip="t.overview.tracksTip">{{ t.overview.tracks }}</h3>
    <div v-if="!detail.tracks.length" class="small muted">{{ t.overview.noTracks(slugOf) }}</div>
    <div v-for="tr in detail.tracks" :key="tr.id" class="tool">
      <span class="ic" style="background:#fee2e2">🏁</span>
      <div class="m"><b>{{ tr.id }} <RaceChip :track="tr" /></b><span>{{ t.overview.track(tr.gates, tr.length_m, tr.format ?? '') }}</span></div>
      <a class="btn sm" :class="{ 'is-off': !store.builderUp }" :href="builderUrl({ track: tr.id })" target="_blank" :data-tip="store.builderUp ? t.overview.editTrackTip : t.overview.builderDownTip">{{ t.overview.editTrack }} ↗</a>
    </div>
    <a v-if="listed" class="btn sm" :class="{ 'is-off': !store.builderUp }" style="margin-top:6px" :href="builderUrl({ map: slugOf })" target="_blank" :data-tip="store.builderUp ? t.overview.newTrackTip : t.overview.builderDownTip">{{ t.overview.newTrack }} ↗</a>
    <button v-else class="btn sm" style="margin-top:6px" disabled :data-tip="t.overview.newTrackNeedsOnline">{{ t.overview.newTrack }}</button>

    <h3 :data-tip="t.overview.nameTip">{{ t.overview.name }}</h3>
    <form class="row" @submit.prevent="rename">
      <input v-model="name" type="text" maxlength="100" style="flex:1" :aria-label="t.overview.name" :disabled="busy">
      <button class="btn sm" type="submit" :disabled="!renamable" :data-tip="t.overview.renameTip">{{ t.overview.rename }}</button>
    </form>
    <div class="hint">{{ t.overview.nameHint(slugOf) }}</div>

    <h3>{{ t.overview.kind }}</h3>
    <div class="seg2">
      <button v-for="k in (['airport', 'nature', 'city', 'field'] as PlaceKind[])" :key="k" :class="{ on: s.kind === k }" :disabled="k === 'airport' && !s.code" @click="setKind(k)">{{ t.kinds[k] }}</button>
    </div>
    <div class="hint">{{ t.overview.kindHint }}</div>

    <template v-if="s.kind === 'airport'">
      <h3>{{ t.overview.airport }}</h3>
      <dl class="kv">
        <dt>{{ t.overview.ids }}</dt><dd>{{ [poi.code, poi.iata && `IATA ${poi.iata}`, poi.local && poi.local !== poi.code && `FAA ${poi.local}`].filter(Boolean).join(' · ') || '—' }}</dd>
        <dt>{{ t.overview.elevation }}</dt>
        <dd>{{ poi.elevation_ft != null ? `${Math.round(poi.elevation_ft).toLocaleString()} ft (${ftToM(poi.elevation_ft)} m)` : '—' }}<template v-if="poi.faa?.pattern_altitude_ft"> · {{ t.overview.pattern(poi.faa.pattern_altitude_ft) }}</template></dd>
        <dt>{{ t.overview.runways }}</dt>
        <dd><div v-for="r in poi.faa?.runways ?? []" :key="r.id">{{ r.id }} · {{ r.length_ft?.toLocaleString() ?? '?' }} × {{ r.width_ft ?? '?' }} ft {{ r.surface ?? '' }}</div><span v-if="!poi.faa?.runways.length">—</span></dd>
        <dt>{{ t.overview.source }}</dt><dd class="small muted">{{ poi.faa?.cycle ? `FAA NASR ${poi.faa.cycle}` : '—' }}</dd>
        <dt>{{ t.overview.landmarks }}</dt><dd>{{ poi.nearbyLandmarks.slice(0, 4).map((l) => `${l.name} ${l.dist_km.toFixed(1)} km`).join(' · ') || '—' }}</dd>
      </dl>
    </template>

    <template v-if="pl">
      <h3>{{ t.overview.files }}</h3>
      <details class="adv">
        <summary>{{ t.overview.filesIn(pl.files.length + 1, pl.dir) }}</summary>
        <div class="files">
          <div><a :href="`/places/${slugOf}/place.json`" target="_blank">place.json</a></div>
          <div v-for="f in pl.files" :key="f.path"><a :href="`/places/${slugOf}/${f.path}`" target="_blank">{{ f.path }}</a><span class="muted">{{ bytes(f.bytes) }}</span></div>
        </div>
      </details>
    </template>

    <template #left>
      <button v-if="pl" class="btn" :disabled="busy" @click="act(() => api.openFolder(slugOf), '')">{{ t.overview.openFolder }}</button>
      <button v-if="pl" class="btn danger" :disabled="busy" :data-tip="t.place.deleteBuildTip" @click="deleteBuild">{{ t.place.deleteBuild }}…</button>
      <button class="btn danger" :disabled="busy || pl?.bundledVersion != null" :data-tip="pl?.bundledVersion != null ? t.place.unbundleFirst : t.place.deleteAllTip" @click="deleteAll">{{ t.place.deleteAll }}…</button>
    </template>
    <template #primary>
      <button v-if="pl" class="btn pri" :disabled="busy || store.build?.status === 'running' || store.batch?.status === 'running' || (s.kind === 'airport' && !s.code)" :data-tip="t.overview.rebuildTip(store.builderVersion)" @click="rebuild">{{ t.places.rebuild }}</button>
      <button v-else class="btn pri" @click="go({ page: 'place', slug: slugOf, step: 'photos' })">{{ t.steps.next(t.steps.names.photos) }} →</button>
    </template>
  </StepPanel>
</template>
