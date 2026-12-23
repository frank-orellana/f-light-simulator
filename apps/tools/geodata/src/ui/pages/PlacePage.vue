<script setup lang="ts">
// A place, worked through in steps left to right; each step is a panel beside the place's map.
import { computed, onBeforeUnmount, provide, ref, watch } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import PlaceMap from '../parts/PlaceMap.vue';
import StatusChip from '../parts/StatusChip.vue';
import AreasStep from '../steps/AreasStep.vue';
import BuildStep from '../steps/BuildStep.vue';
import OverviewStep from '../steps/OverviewStep.vue';
import PhotosStep from '../steps/PhotosStep.vue';
import ReleaseStep from '../steps/ReleaseStep.vue';
import SceneryStep from '../steps/SceneryStep.vue';
import SpotsStep from '../steps/SpotsStep.vue';
import { flyUrl, onBuildsDone, previewUrl, store } from '../store.ts';
import type { PlaceDetail } from '../types.ts';
import { go, STEPS, type Step } from '../util.ts';
import { layersFor, newView, VIEW } from '../view.ts';

const props = defineProps<{ slug: string; step: Step }>();
const detail = ref<PlaceDetail | null>(null);
const error = ref('');
const view = newView();
provide(VIEW, view);

async function load(): Promise<void> {
  try {
    detail.value = await api.place(props.slug);
    error.value = '';
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
load().catch(console.error);
const stop = onBuildsDone(() => { load().catch(console.error); });
onBeforeUnmount(stop);
watch(() => props.step, (s) => layersFor(view, s), { immediate: true });

const kindIcon = { airport: '✈', nature: '⛰', city: '🏙', field: '⌖' } as const;
const sub = computed(() => {
  const d = detail.value;
  if (!d) return '';
  const p = d.poi, s = d.settings;
  return [`${kindIcon[s.kind]} ${t.kinds[s.kind]}`, [p.city, p.region ?? p.country].filter(Boolean).join(', '),
    p.elevation_ft != null ? `${Math.round(p.elevation_ft).toLocaleString()} ft` : '',
    p.faa?.runways.length ? t.place.runwaysList(p.faa.runways.map((r) => r.id).join(', ')) : ''].filter(Boolean).join(' · ');
});
const built = computed(() => detail.value?.poi.place ?? null);
const sourceName = (id: string | null | undefined) => (id ? store.sources.find((s) => s.id === id)?.name ?? id : '');
/** What the next build bakes as photos: the one picked; none on Default (the game streams world photos). */
const nextSource = computed(() => detail.value?.settings.imagerySourceId ?? null);
const building = computed(() => store.build?.status === 'running' && store.build.slug === props.slug);

const summaries = computed<Record<Step, string>>(() => {
  const d = detail.value;
  if (!d) return Object.fromEntries(STEPS.map((s) => [s, ''])) as Record<Step, string>;
  const b = built.value;
  return {
    overview: b ? t.steps.sum.version(b.version, b.needsRebuild) : t.steps.sum.notBuilt,
    photos: sourceName(nextSource.value) || t.steps.sum.worldPhotos,
    areas: t.tiers[d.settings.tier ?? 'high'],
    spots: d.poi.recommendedBuild?.spots || b?.spots ? t.steps.sum.spots : t.steps.sum.noSpots,
    scenery: !b
      ? (d.settings.features !== false && d.poi.regionalFeatures?.hasFeatures ? t.steps.sum.sceneryNext : t.steps.sum.noScenery)
      : Object.entries(b.features ?? {}).filter(([, v]) => v).map(([k]) => t.scenery.short[k as 'trees'] ?? k).join(', ') || t.steps.sum.noScenery,
    build: building.value ? t.steps.sum.building : !b ? t.steps.sum.notBuilt : b.needsRebuild ? t.steps.sum.rebuild : t.steps.sum.built,
    release: b?.bundledVersion != null ? t.steps.sum.inApp(b.bundledVersion) : t.steps.sum.notReleased,
  };
});
const attention = computed<Partial<Record<Step, boolean>>>(() => ({
  build: !built.value || built.value.needsRebuild,
  release: detail.value?.status === 'newer',
}));
const unpublished = computed(() => detail.value?.tracks.filter((tr) => tr.draft).length ?? 0);
const idx = computed(() => STEPS.indexOf(props.step));
const goStep = (step: Step) => go({ page: 'place', slug: props.slug, step });
</script>

<template>
  <div class="ws">
    <div class="ws-hd">
      <a class="back" :data-tip="t.place.backTip" @click="go({ page: 'places' })">← {{ t.top.places }}</a>
      <template v-if="detail">
        <div class="title"><b>{{ detail.settings.code && detail.settings.code !== detail.settings.name ? `${detail.settings.code} · ` : '' }}{{ detail.settings.name }}</b><span>{{ sub }}</span></div>
        <StatusChip :status="detail.status" :row="built ? { builderVersion: built.builderVersion, version: built.version, bundledVersion: built.bundledVersion } : undefined" />
      </template>
      <div class="sp"></div>
      <a v-if="detail" class="btn" :data-tip="t.place.releasesTip" @click="go({ page: 'releases', focus: `place:${slug}` })">{{ t.place.races(detail.tracks.length, unpublished) }}</a>
      <a v-if="built" class="btn" :class="{ 'is-off': !store.gameUp }" :href="previewUrl(slug)" target="_blank" :data-tip="store.gameUp ? t.place.open3dTip : t.place.gameDownTip">{{ t.place.open3d }}</a>
      <a v-if="built" class="btn" :class="{ 'is-off': !store.gameUp }" :href="flyUrl(slug, !!detail?.online)" target="_blank" :data-tip="store.gameUp ? (detail?.online ? t.place.flyTip : t.place.flyDraftTip) : t.place.gameDownTip">{{ t.place.fly }}</a>
    </div>
    <div class="steps">
      <button v-for="(s, i) in STEPS" :key="s" class="step" :class="{ done: i < idx, cur: i === idx, attn: i > idx && attention[s] }" :data-tip="t.steps.tips[s]" @click="goStep(s)">
        <span class="n">{{ i < idx ? '✓' : i + 1 }}</span>
        <span>{{ t.steps.names[s] }}<br><small>{{ summaries[s] }}</small></span>
      </button>
    </div>
    <div v-if="error" class="home"><div class="notice err">{{ error }}</div></div>
    <div v-else-if="detail" class="ws-body">
      <OverviewStep v-if="step === 'overview'" :detail="detail" @reload="load" />
      <PhotosStep v-else-if="step === 'photos'" :detail="detail" @reload="load" />
      <AreasStep v-else-if="step === 'areas'" :detail="detail" @reload="load" />
      <SpotsStep v-else-if="step === 'spots'" :detail="detail" @reload="load" />
      <SceneryStep v-else-if="step === 'scenery'" :detail="detail" @reload="load" />
      <BuildStep v-else-if="step === 'build'" :detail="detail" :next-source="nextSource" @reload="load" />
      <ReleaseStep v-else-if="step === 'release'" :detail="detail" @reload="load" />
      <PlaceMap :scenery="step === 'scenery'" :detail="detail">
        <template #bar><div id="map-bar"></div></template>
        <template #hint><div id="map-hint"></div></template>
      </PlaceMap>
    </div>
    <div v-else class="home muted">{{ t.common.loading }}</div>
  </div>
</template>
