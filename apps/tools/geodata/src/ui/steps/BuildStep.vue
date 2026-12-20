<script setup lang="ts">
// Build: a summary of what the next build makes (with what changed), three rarely needed
// switches, then the build's progress while it runs.
import { computed, onMounted, ref, watch } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import IntermediateZooms from '../parts/IntermediateZooms.vue';
import StepPanel from '../parts/StepPanel.vue';
import { startedBuild, store } from '../store.ts';
import type { PlaceDetail } from '../types.ts';
import { go, mb, when } from '../util.ts';
import { useView } from '../view.ts';

/** Bytes the next build will likely be (placesApi.ts estimateNextBuild). */
const estimated = computed(() => props.detail.estimate.files.reduce((n, f) => n + f.bytes, 0));

const props = defineProps<{ detail: PlaceDetail; nextSource: string | null }>();
const emit = defineEmits<{ reload: [] }>();
const view = useView();
const world = ref(true);
const noCache = ref(false);
const clean = ref(false);
const savingZooms = ref(false);
const error = ref('');
const s = computed(() => props.detail.settings);
const pl = computed(() => props.detail.poi.place);
const rec = computed(() => props.detail.poi.recommendedBuild);
const job = computed(() => (store.build?.slug === s.value.slug ? store.build : null));
const running = computed(() => job.value?.status === 'running');
const busyElsewhere = computed(() => (store.build?.status === 'running' && !running.value) || store.batch?.status === 'running');
const name = (id: string | null | undefined) => (id ? store.sources.find((x) => x.id === id)?.name ?? id : t.steps.sum.noPhotos);

/** The next build's rings and zone: the builder's plan with this place's settings on top. */
const next = computed(() => {
  if (!rec.value) return null;
  const rings = rec.value.rings.map((r) => ({ ...r, half: s.value.rings?.[r.name as 'pilot'] ?? r.half }));
  const dz = rec.value.detailZone;
  const zone = dz ? { ...dz, ...(s.value.detailZone ?? {}) } : null;
  const world_m = (s.value.worldReach_km ?? props.detail.defaultWorld_km) * 1000;
  if (s.value.sharpAreas?.length) return { rings: [], zone: null, world_m };
  return { rings, zone: zone && zone.radius_m > 0 ? zone : null, world_m };
});
onMounted(() => { view.next = next.value; });
watch(next, (n) => { view.next = n; });

const changes = computed(() => {
  const b = pl.value;
  if (!b) return {} as Record<string, string>;
  const out: Record<string, string> = {};
  const inUse = b.imagery?.rings[0]?.sourceId ?? b.tileSourceId ?? null;
  if ((props.nextSource ?? null) !== inUse) out.photos = t.build.wasSource(name(inUse));
  const builtRings = b.imagery?.rings ?? [];
  if (next.value?.rings.some((r) => builtRings.find((x) => x.name === r.name)?.half_m !== r.half)) out.areas = t.build.ringsChanged;
  const z0 = b.detailZones[0];
  if (s.value.sharpAreas?.length) {
    const bundled = new Set(b.files.filter(f => f.path.startsWith('tiles/')).map(f => f.path));
    const planned = props.detail.estimate.files.filter(f => f.path.startsWith('tiles/'));
    if (planned.length !== bundled.size || planned.some(f => !bundled.has(f.path)) || b.imagery?.rings.length) out.areas = t.build.zoneChanged;
  } else if (next.value && (z0?.radius_m ?? 0) !== (next.value.zone?.radius_m ?? 0)) out.areas = t.build.zoneChanged;
  if (next.value && b.worldReach_m && b.worldReach_m !== next.value.world_m) out.world = t.build.wasKm(b.worldReach_m / 1000);
  if (b.needsRebuild) out.builder = t.build.builderChange(b.builderVersion, b.currentBuilderVersion);
  return out;
});

async function build(): Promise<void> {
  error.value = '';
  if (clean.value && pl.value && !confirm(t.build.confirmClean(pl.value.dir))) return;
  try {
    startedBuild(await api.build(s.value.slug, { world: world.value, noCache: noCache.value, clean: clean.value }));
    clean.value = false;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
async function stop(): Promise<void> {
  if (job.value) store.build = await api.cancelBuild(job.value.id);
}
watch(() => job.value?.status, (st, was) => { if (was === 'running' && st !== 'running') emit('reload'); });
const elapsed = (a: string, b?: string) => Math.max(0, Math.round(((b ? +new Date(b) : Date.now()) - +new Date(a)) / 1000));
</script>

<template>
  <StepPanel step="build">
    <div v-if="error" class="notice err">{{ error }}</div>
    <template v-if="job && (running || job.status !== 'done')">
      <div class="row" style="justify-content:space-between">
        <b style="font-size:16px">{{ running ? t.build.building(s.code ?? s.name) : t.build.ended[job.status] }}</b>
        <span class="muted small">{{ t.build.elapsed(elapsed(job.startedAt, job.finishedAt)) }}</span>
      </div>
      <div class="prog"><i :style="{ width: `${job.progress}%` }"></i></div>
      <ul class="stages">
        <li v-for="(st, i) in job.steps" :key="i">
          <span class="s" :class="i < job.steps.length - 1 || !running ? (job.status === 'failed' && i === job.steps.length - 1 ? 'w' : 'd') : 'r'">{{ i < job.steps.length - 1 || job.status === 'done' ? '✓' : '' }}</span>
          <span class="t">{{ st.name }}</span>
          <span class="x">{{ t.build.seconds(elapsed(st.at, job.steps[i + 1]?.at ?? job.finishedAt)) }}</span>
        </li>
        <li v-if="!job.steps.length"><span class="s r"></span><span class="t">{{ t.build.starting }}</span></li>
      </ul>
      <div v-if="job.error" class="small err-text" style="margin-top:8px">{{ job.error }}</div>
      <details class="adv" style="margin-top:14px" :open="job.status === 'failed'">
        <summary>{{ t.common.log }}</summary>
        <pre class="log">{{ job.log.slice(-80).join('\n') }}</pre>
      </details>
    </template>
    <template v-else>
      <div v-if="job?.status === 'done'" class="notice">{{ t.build.done(when(job.finishedAt)) }} <a @click="go({ page: 'place', slug: s.slug, step: 'release' })">{{ t.build.toRelease }}</a></div>
      <p class="lead">{{ t.build.lead(s.code ?? s.name) }}</p>
      <div v-if="s.kind === 'airport' && !s.code" class="notice err">{{ t.build.noCode }}</div>
      <div class="sum">
        <div class="li"><span class="k">{{ t.steps.names.photos }}</span><span class="v">{{ name(nextSource) }}</span><span v-if="changes.photos" class="chg" :data-tip="changes.photos">{{ t.build.changed }}</span></div>
        <div class="li"><span class="k">{{ t.areas.tier }}</span><span class="v">{{ t.tiers[s.tier ?? 'high'] }}</span></div>
        <div class="li"><span class="k">{{ t.areas.sharp }}</span>
          <span v-if="s.sharpAreas?.length" class="v">{{ s.sharpAreas.map(a => t.areas[a.shape] + ' z' + Math.min(a.zoom, detail.tierCap, a.bundled ? detail.native ?? 19 : 19)).join(' · ') }}</span>
          <span v-else class="v">{{ (next?.rings ?? []).map((r) => t.overview.ring(t.areas.ringNames[r.name as 'far'] ?? r.name, r.half)).join(' · ') }}<template v-if="next?.zone"> · {{ t.overview.zone(next.zone.radius_m, next.zone.maxZoom) }}</template></span>
          <span v-if="changes.areas" class="chg" :data-tip="changes.areas">{{ t.build.changed }}</span></div>
        <div class="li"><span class="k">{{ t.areas.world }}</span><span class="v">{{ world ? `${(next?.world_m ?? 10000) / 1000} km` : t.build.noWorld }}</span><span v-if="changes.world" class="chg" :data-tip="changes.world">{{ t.build.changed }}</span></div>
        <div class="li"><span class="k">{{ t.steps.names.scenery }}</span><span class="v">{{ s.features === false ? t.build.noScenery : t.build.scenery }}<span v-if="s.features !== false && s.sceneryFixes?.length"> · {{ t.scenery.drawFixes }} ({{ s.sceneryFixes.length }})</span></span></div>
        <div class="li"><span class="k" :data-tip="t.areas.estimateTip">{{ t.build.size }}</span><span class="v">{{ t.build.sizeEstimate(mb(estimated)) }}</span></div>
        <div class="li"><span class="k">{{ t.overview.builder }}</span><span class="v">v{{ store.builderVersion }}</span><span v-if="changes.builder" class="chg" :data-tip="changes.builder">{{ t.build.changed }}</span></div>
      </div>
      <IntermediateZooms :detail="detail" @reload="emit('reload')" @saving="savingZooms = $event" />
      <details class="adv">
        <summary :data-tip="t.build.advancedTip">{{ t.build.advanced }}</summary>
        <label class="check"><input v-model="world" type="checkbox"><span :data-tip="t.build.worldTip">{{ t.build.world }}<br><span class="small muted">{{ t.build.worldHint }}</span></span></label>
        <label class="check"><input v-model="noCache" type="checkbox"><span :data-tip="t.build.noCacheTip">{{ t.build.noCache }}<br><span class="small muted">{{ t.build.noCacheHint }}</span></span></label>
        <label v-if="pl" class="check"><input v-model="clean" type="checkbox"><span :data-tip="t.build.cleanTip">{{ t.build.clean }}<br><span class="small muted">{{ t.build.cleanHint }}</span></span></label>
      </details>
    </template>
    <template #primary>
      <button v-if="running" class="btn danger" :data-tip="t.build.stopTip" @click="stop">{{ t.common.stop }}</button>
      <button v-else class="btn pri big" :disabled="savingZooms || busyElsewhere || (s.kind === 'airport' && !s.code)" :data-tip="busyElsewhere ? t.build.busy : t.build.buildTip" @click="build">
        {{ pl ? t.places.rebuild : t.build.build }}
      </button>
    </template>
  </StepPanel>
</template>
