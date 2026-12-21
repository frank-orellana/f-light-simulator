<script setup lang="ts">
// Photos: which aerial imagery the next build bakes into the place. Coverage is checked when the step
// opens; the selected row is used (no separate "Use" button). Default bakes none: the game streams
// world photos there, as it does for an airport that is not a place.
import { computed, onMounted, ref } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import StepPanel from '../parts/StepPanel.vue';
import { store } from '../store.ts';
import type { PlaceDetail, Source } from '../types.ts';
import { day, metresPerPixel, pixelText } from '../util.ts';
import { useView } from '../view.ts';

const props = defineProps<{ detail: PlaceDetail }>();
const emit = defineEmits<{ reload: [] }>();
const view = useView();
const checking = ref(false);
const showBlocked = ref(false);
const error = ref('');
const slug = computed(() => props.detail.settings.slug);
const lat = computed(() => props.detail.settings.lat);
const inUse = computed(() => props.detail.poi.place?.imagery?.rings[0]?.sourceId ?? props.detail.poi.place?.tileSourceId ?? null);
const selected = computed(() => props.detail.settings.imagerySourceId ?? null);
const probe = computed(() => store.probes[slug.value]);
const result = (id: string) => probe.value?.results.find((r) => r.id === id);

async function check(): Promise<void> {
  checking.value = true;
  error.value = '';
  try {
    store.probes[slug.value] = { at: Date.now(), results: await api.probe(props.detail.settings.lat, props.detail.settings.lon) };
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    checking.value = false;
  }
}
onMounted(() => {
  view.photoSource = selected.value;
  view.inUseSource = inUse.value;
  if (!probe.value || Date.now() - probe.value.at > 10 * 60_000) check().catch(console.error);
});

const photos = computed(() => store.sources.filter((s) => s.sourceKind === 'imagery' || (s.kind !== 'terrarium' && s.sourceKind !== 'dem')));
const res = (s: Source) => Number(/(\d+(?:\.\d+)?)/.exec(s.resolution_m)?.[1] ?? 999);
const sorted = (list: Source[]) => [...list].sort((a, b) => res(a) - res(b) || b.maxZoom - a.maxZoom || a.name.localeCompare(b.name));
const covered = computed(() => photos.value.filter((s) => result(s.id)?.covered || s.id === selected.value || s.id === inUse.value));
const canShip = computed(() => sorted(covered.value.filter((s) => s.recommended || s.id === selected.value)));
const blocked = computed(() => sorted(covered.value.filter((s) => !s.recommended && s.id !== selected.value)));
const silent = computed(() => photos.value.filter((s) => result(s.id)?.status === 'failed'));
const recommended = computed(() => canShip.value.find((s) => s.kind === 'xyz')?.id);
const whyNot = (s: Source) => (s.kind !== 'xyz' ? t.photos.notXyz : '');

async function pick(s: Source): Promise<void> {
  view.photoSource = s.id;
  if (whyNot(s) || s.id === selected.value) return;
  await api.saveSettings(slug.value, { imagerySourceId: s.id });
  emit('reload');
}
/** Back to Default: nothing baked; the next build removes the photo rings. */
async function pickDefault(): Promise<void> {
  view.photoSource = null;
  if (selected.value === null) return;
  await api.saveSettings(slug.value, { imagerySourceId: null });
  emit('reload');
}
</script>

<template>
  <StepPanel step="photos">
    <p class="lead">{{ t.photos.lead }}</p>
    <div v-if="error" class="notice err">{{ error }}</div>
    <button class="src" :class="{ sel: selected === null }" :data-tip="t.photos.defaultTip" @click="pickDefault">
      <span class="radio"></span>
      <span class="m">
        <b>{{ t.photos.defaultName }}</b>
        <span class="facts">
          <span class="tag auto">{{ t.common.default }}</span>
          <span v-if="inUse === null && props.detail.poi.place" class="tag" :data-tip="t.photos.inUseTip">{{ t.photos.inUseTag }}</span>
          <span>{{ t.photos.defaultText }}</span>
        </span>
      </span>
    </button>
    <div v-if="checking && !probe" class="small muted">{{ t.photos.checking }}</div>
    <button v-for="s in canShip" :key="s.id" class="src" :class="{ sel: s.id === selected, dim: !!whyNot(s) }"
      :data-tip="whyNot(s) || (s.id === selected ? t.photos.selectedTip : t.photos.pickTip)" @click="pick(s)">
      <span class="radio"></span>
      <span class="m">
        <b>{{ s.name }}</b>
        <span class="facts">
          <span>{{ s.region || t.photos.world }}</span>
          <span class="chip ok" :data-tip="s.licence">{{ s.attribution_text ? t.photos.canShipCredit : t.photos.canShip }}</span>
          <span v-if="s.id === recommended" class="tag star" :data-tip="t.photos.recommendedTip">{{ t.photos.recommended }}</span>
          <span v-if="s.id === inUse" class="tag" :data-tip="t.photos.inUseTip">{{ t.photos.inUseTag }}</span>
          <span v-if="whyNot(s)" class="tag old">{{ t.photos.cantBuild }}</span>
        </span>
      </span>
      <span class="res" :data-tip="t.photos.resTip(s.maxZoom)">{{ res(s) < 999 ? pixelText(res(s)) : pixelText(metresPerPixel(s.maxZoom, lat)) }}<small>{{ t.photos.perPixel }}</small></span>
    </button>
    <div v-if="probe && !canShip.length" class="notice">{{ t.photos.none }}</div>
    <template v-if="blocked.length">
      <button class="more" :data-tip="t.photos.blockedTip" @click="showBlocked = !showBlocked">{{ showBlocked ? t.photos.hideBlocked : t.photos.showBlocked(blocked.length) }}</button>
      <template v-if="showBlocked">
        <button v-for="s in blocked" :key="s.id" class="src dim" :data-tip="s.project_impact || s.licence" @click="view.photoSource = s.id">
          <span class="radio"></span>
          <span class="m"><b>{{ s.name }}</b><span class="facts"><span>{{ s.region }}</span><span class="chip err">{{ t.photos.cantShip }}</span><span class="tag">{{ t.photos.lookOnly }}</span></span></span>
          <span class="res">{{ res(s) < 999 ? pixelText(res(s)) : '' }}</span>
        </button>
      </template>
    </template>
    <button v-if="silent.length" class="more" style="border:0" :data-tip="t.photos.silentTip" @click="check">{{ t.photos.silent(silent.length) }}</button>
    <div class="hint" style="margin-top:12px">{{ t.photos.elevationAuto }}</div>
    <div class="hint">{{ t.photos.ownLater }}</div>

    <template #left>
      <span class="small muted" :data-tip="t.photos.checkedTip">{{ checking ? t.photos.checking : probe ? t.photos.checked(day(new Date(probe.at).toISOString())) : '' }}</span>
      <button class="btn sm ghost" :disabled="checking" @click="check">{{ t.photos.checkAgain }}</button>
    </template>
  </StepPanel>
  <Teleport defer to="#map-bar">
    <div class="seg">
      <button :class="{ on: view.mode === 'map' }" :data-tip="t.photos.modeMapTip" @click="view.mode = 'map'">{{ t.photos.modeMap }}</button>
      <button :class="{ on: view.mode === 'compare' }" :disabled="!inUse || inUse === view.photoSource" :data-tip="t.photos.modeCompareTip" @click="view.mode = 'compare'">{{ t.photos.modeCompare }}</button>
      <button :class="{ on: view.mode === 'photos' }" :data-tip="t.photos.modePhotosTip" @click="view.mode = 'photos'">{{ t.photos.modePhotos }}</button>
    </div>
  </Teleport>
</template>
