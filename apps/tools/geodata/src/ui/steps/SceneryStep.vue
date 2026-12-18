<script setup lang="ts">
// Scenery: each layer comes from a source, plus your changes on top. What exists today is
// switchable; the fixes (no trees here, water, hidden buildings) are marked Later.
import { computed } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import StepPanel from '../parts/StepPanel.vue';
import { store } from '../store.ts';
import type { PlaceDetail } from '../types.ts';

const props = defineProps<{ detail: PlaceDetail }>();
const emit = defineEmits<{ reload: [] }>();
const s = computed(() => props.detail.settings);
const f = computed(() => props.detail.poi.place?.features ?? null);
const regional = computed(() => props.detail.poi.regionalFeatures);
const available = computed(() => Boolean(props.detail.poi.recipe || regional.value?.hasFeatures));
const name = (id: string | undefined) => (id ? store.sources.find((x) => x.id === id)?.name ?? id : '—');
const from = (kind: 'trees' | 'buildings' | 'water') => (f.value?.[kind] ? name(f.value[kind]!.sourceId) : available.value ? t.scenery.nextBuild : t.scenery.noSource);
async function setFeatures(on: boolean): Promise<void> {
  await api.saveSettings(s.value.slug, { features: on ? null : false });
  emit('reload');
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
        <input type="checkbox" :checked="s.features !== false" :disabled="!available" @change="setFeatures(($event.target as HTMLInputElement).checked)">
        <span>{{ t.scenery.include }}<br><span class="small muted">{{ available ? t.scenery.includeHint : t.scenery.noRegional }}</span></span>
      </label>
      <div class="tool"><span class="ic">⌂</span><div class="m"><b>{{ t.scenery.buildings }}</b><span>{{ from('buildings') }}</span></div></div>
      <div class="addrow">
        <button class="btn sm" disabled :data-tip="t.scenery.laterTip">− {{ t.scenery.noBuildings }} <span class="tag">{{ t.common.later }}</span></button>
        <button class="btn sm" disabled :data-tip="t.scenery.laterTip">{{ t.scenery.hideOne }}</button>
      </div>
      <div class="tool" style="margin-top:8px"><span class="ic" style="background:#cffafe">≈</span><div class="m"><b>{{ t.scenery.water }}</b><span>{{ from('water') }}</span></div>
        <button class="btn sm" disabled :data-tip="t.scenery.waterLater">{{ t.scenery.drawFixes }}</button></div>
      <div class="tool"><span class="ic" style="background:#dcfce7">♣</span><div class="m"><b>{{ t.scenery.trees }}</b><span>{{ from('trees') }}</span></div></div>
      <label class="check"><input type="checkbox" disabled><span :data-tip="t.scenery.clearTip">{{ t.scenery.clear }} <span class="tag">{{ t.common.later }}</span></span></label>
      <div class="addrow">
        <button class="btn sm" disabled :data-tip="t.scenery.laterTip">− {{ t.scenery.noTrees }}</button>
        <button class="btn sm" disabled :data-tip="t.scenery.laterTip">＋ {{ t.scenery.treesHere }}</button>
      </div>
    </details>

    <details class="grp">
      <summary><h3>{{ t.scenery.later }}</h3><span class="gs">{{ t.common.later }}</span></summary>
      <div class="tool"><span class="ic">═</span><div class="m"><b>{{ t.scenery.roads }}</b><span>{{ t.scenery.roadsText }}</span></div></div>
      <div class="tool"><span class="ic" style="background:#fae8ff">⛲</span><div class="m"><b>{{ t.scenery.objects }}</b><span>{{ t.scenery.objectsText }}</span></div></div>
    </details>
  </StepPanel>
</template>
