<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { validFix, type FixKind, type SceneryFix } from '../../place/sceneryFixes.ts';
import { useView } from '../view.ts';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import StepPanel from '../parts/StepPanel.vue';
import RaceChip from '../parts/RaceChip.vue';
import { builderUrl, store } from '../store.ts';
import type { PlaceDetail } from '../types.ts';

const props = defineProps<{ detail: PlaceDetail }>();
const emit = defineEmits<{ reload: [] }>();
const s = computed(() => props.detail.settings);
const f = computed(() => props.detail.poi.place?.features ?? null);
const regional = computed(() => props.detail.poi.regionalFeatures);
const available = computed(() => Boolean(regional.value?.hasFeatures));
const name = (id: string | undefined) => (id ? store.sources.find((x) => x.id === id)?.name ?? id : '—');
const from = (kind: 'trees' | 'buildings' | 'water') => (f.value?.[kind] ? name(f.value[kind]!.sourceId) : available.value ? t.scenery.nextBuild : t.scenery.noSource);
const view = useView();
onMounted(() => { view.photoSource = s.value.imagerySourceId ?? null; });
const fixes = computed(() => s.value.sceneryFixes ?? []);
const saving = ref(false);
const error = ref('');
const disabled = computed(() => !available.value || s.value.features === false || !!view.drawing || saving.value);
function start(kind: FixKind) {
  error.value = '';
  view.fixWarning = view.focusFix = null;
  view.drawing = { kind, points: [] };
  if (kind === 'hideOne') view.layers.buildings = true;
}
async function update(patch: Record<string, unknown>) {
  saving.value = true;
  error.value = '';
  try {
    await api.saveSettings(s.value.slug, patch);
    view.drawing = view.focusFix = null;
    emit('reload');
  } catch (e) {
    error.value = String(e);
  } finally {
    saving.value = false;
  }
}
function save(list: SceneryFix[]) {
  return update({ sceneryFixes: list.length ? list : null });
}
</script>

<template>
  <StepPanel step="scenery">
    <details v-if="s.kind === 'airport'" class="grp" open>
      <summary><h3>{{ t.scenery.airport }}</h3><span class="gs">{{ t.scenery.osm }}</span></summary>
      <div class="tool">
        <span class="ic">⛕</span>
        <div class="m"><b>{{ t.scenery.taxiways }}</b><span>{{ t.scenery.taxiwaysText }}</span></div>
        <span class="tag s" :data-tip="t.scenery.taxiwaysTip">{{ t.areas.streamed }}</span>
      </div>
      <div class="tool"><span class="ic">▭</span><div class="m"><b>{{ t.scenery.runways }}</b><span>{{ t.scenery.runwaysText }}</span></div></div>
    </details>

    <details class="grp" open>
      <summary><h3>{{ t.scenery.local }}</h3><span class="gs">{{ regional?.label ?? '' }}</span></summary>
      <label class="check">
        <input type="checkbox" :checked="s.features !== false" :disabled="!available || !!view.drawing || saving" @change="update({ features: ($event.target as HTMLInputElement).checked ? null : false })">
        <span>{{ t.scenery.include }}<br><span class="small muted">{{ available ? t.scenery.includeHint : t.scenery.noRegional }}</span></span>
      </label>
      <div class="tool"><span class="ic">⌂</span><div class="m"><b>{{ t.scenery.buildings }}</b><span>{{ regional?.reach?.buildings ? from('buildings') : t.scenery.noSource }}</span></div></div>
      <div class="addrow">
        <button class="btn sm" :disabled="disabled || !regional?.reach?.buildings" @click="start('noBuildings')">− {{ t.scenery.noBuildings }}</button>
        <button class="btn sm" :disabled="disabled || !regional?.reach?.buildings || !f?.buildings" :data-tip="t.scenery.pickBuilding" @click="start('hideOne')">{{ t.scenery.hideOne }}</button>
      </div>
      <div class="tool" style="margin-top:8px"><span class="ic" style="background:#cffafe">≈</span><div class="m"><b>{{ t.scenery.water }}</b><span>{{ from('water') }}</span></div>
      </div>
      <div class="addrow">
        <button class="btn sm" :disabled="disabled" @click="start('water')">＋ {{ t.scenery.water }}</button>
        <button class="btn sm" :disabled="disabled" @click="start('dry')">− {{ t.scenery.dry }}</button>
      </div>
      <div class="tool"><span class="ic" style="background:#dcfce7">♣</span><div class="m"><b>{{ t.scenery.trees }}</b><span>{{ from('trees') }}</span></div></div>
      <label class="check"><input type="checkbox" disabled><span :data-tip="t.scenery.clearTip">{{ t.scenery.clear }} <span class="tag">{{ t.common.later }}</span></span></label>
      <div class="addrow">
        <button class="btn sm" :disabled="disabled" @click="start('noTrees')">− {{ t.scenery.noTrees }}</button>
        <button class="btn sm" :disabled="disabled" @click="start('treesHere')">＋ {{ t.scenery.treesHere }}</button>
      </div>
      <p class="hint">{{ t.scenery.fixHint }}</p>
      <div v-if="view.drawing" class="notice">
        <b>{{ t.scenery[view.drawing.kind] }} · {{ view.drawing.points.length }}</b>
        <p>{{ view.drawing.kind === 'hideOne' ? t.scenery.pickBuilding : t.scenery.drawHint }}</p>
        <p v-if="view.fixWarning">{{ t.scenery[view.fixWarning] }}</p>
        <div class="addrow">
          <button class="btn sm" :disabled="saving || !view.drawing.points.length" @click="view.drawing.points.pop(); view.fixWarning = null">{{ t.scenery.undo }}</button>
          <button class="btn sm" :disabled="saving" @click="view.drawing = null; error = ''">{{ t.common.cancel }}</button>
          <button class="btn sm pri" :disabled="saving || !validFix(view.drawing)" @click="save([...fixes, view.drawing])">{{ t.common.save }}</button>
        </div>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div v-for="(fix, i) in fixes" :key="i" class="addrow">
        <button class="btn sm" :disabled="!!view.drawing || s.features === false" @click="view.focusFix = fix">{{ i + 1 }} · {{ t.scenery[fix.kind] }}</button>
        <button class="btn sm" :disabled="saving || !!view.drawing" @click="save(fixes.filter((_, j) => i !== j))">{{ t.common.delete }}</button>
      </div>
    </details>

    <details class="grp" open>
      <summary><h3>{{ t.scenery.races }}</h3><span class="gs">{{ t.scenery.racesWhere }}</span></summary>
      <p class="hint">{{ t.scenery.racesHint }}</p>
      <a class="btn sm" :class="{ 'is-off': !store.builderUp }" :href="builderUrl({ map: s.slug, panel: 'scenery' })"
        target="_blank" :data-tip="store.builderUp ? t.releases.viewMapTip : t.overview.builderDownTip">{{ t.releases.viewMap }} ↗</a>
      <div v-for="tr in detail.tracks" :key="tr.id" class="tool">
        <div class="m"><b>{{ tr.id }} <RaceChip :track="tr" /></b><span>{{ t.scenery.raceObjects(tr.objects) }}</span></div>
        <a class="btn sm" :class="{ 'is-off': !store.builderUp }" :href="builderUrl({ track: tr.id, panel: 'scenery' })" target="_blank"
          :data-tip="store.builderUp ? t.scenery.editRaceTip : t.overview.builderDownTip">{{ t.scenery.editRace }} ↗</a>
      </div>
      <p v-if="!detail.tracks.length" class="small muted">{{ t.overview.noTracks(s.slug) }}</p>
    </details>

    <details class="grp">
      <summary><h3>{{ t.scenery.later }}</h3><span class="gs">{{ t.common.later }}</span></summary>
      <div class="tool"><span class="ic">═</span><div class="m"><b>{{ t.scenery.roads }}</b><span>{{ t.scenery.roadsText }}</span></div></div>
      <div class="tool"><span class="ic" style="background:#fae8ff">⛲</span><div class="m"><b>{{ t.scenery.objects }}</b><span>{{ t.scenery.objectsText }}</span></div></div>
    </details>
  </StepPanel>
</template>
