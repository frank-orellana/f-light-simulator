<script setup lang="ts">
// Spots: where each kind of aircraft starts and its pilot stands. place.json has one start and one
// pilot today, so every kind shares them; spots per kind need the planned `spawns` list.
import { computed } from 'vue';
import { t } from '../../i18n/index.ts';
import StepPanel from '../parts/StepPanel.vue';
import type { PlaceDetail } from '../types.ts';
import { heading } from '../util.ts';

const props = defineProps<{ detail: PlaceDetail }>();
const spawn = computed(() => props.detail.poi.place?.spawn ?? props.detail.poi.recommendedBuild?.spawn ?? null);
const fromBuild = computed(() => Boolean(props.detail.poi.place?.spawn));
const range = computed(() => props.detail.poi.place?.flyingArea?.half_m ?? props.detail.poi.recommendedBuild?.flyingArea?.half_m ?? null);
const pilotGap = computed(() => {
  const s = spawn.value;
  return s ? Math.round(Math.hypot(s.pilot[0] - s.start[0], s.pilot[2] - s.start[2])) : 0;
});
</script>

<template>
  <StepPanel step="spots">
    <p class="lead">{{ t.spots.lead }}</p>
    <div v-if="!spawn" class="notice">{{ t.spots.none }}</div>
    <template v-else>
      <div v-if="!fromBuild" class="hint">{{ t.spots.planned }}</div>
      <h3 :data-tip="t.spots.planesTip">✈ {{ t.spots.planes }}</h3>
      <div class="tool">
        <span class="ic" style="background:#e0e7ff">↗</span>
        <div class="m"><b>{{ t.spots.start }} <span class="tag b" :data-tip="t.spots.defaultTip">{{ t.common.default }}</span></b><span>{{ t.spots.startText(heading(spawn.startHeading_deg)) }}</span></div>
      </div>
      <h3 :data-tip="t.spots.rcTip">✈ {{ t.spots.rc }}</h3>
      <div class="tool">
        <span class="ic" style="background:#dcfce7">🧍</span>
        <div class="m"><b>{{ t.spots.pilot }} <span class="tag b">{{ t.common.default }}</span></b><span>{{ t.spots.pilotText(pilotGap, range) }}</span></div>
      </div>
      <h3>⌖ {{ t.spots.drones }}</h3>
      <div class="tool"><span class="ic">🧍</span><div class="m"><b>{{ t.spots.usesRc }}</b><span>{{ t.spots.noOwn }}</span></div></div>
      <h3>⊕ {{ t.spots.helis }}</h3>
      <div class="tool"><span class="ic">H</span><div class="m"><b>{{ t.spots.usesPlanes }}</b><span>{{ t.spots.noOwn }}</span></div></div>
    </template>
    <div class="addrow" style="margin-top:10px">
      <button class="btn sm" disabled :data-tip="t.spots.laterTip">＋ {{ t.spots.fromRunways }} <span class="tag">{{ t.common.later }}</span></button>
      <button class="btn sm" disabled :data-tip="t.spots.laterTip">＋ {{ t.spots.fromGates }}</button>
      <button class="btn sm" disabled :data-tip="t.spots.laterTip">＋ {{ t.spots.anywhere }}</button>
    </div>
    <div class="hint">{{ t.spots.recipeHint }}</div>
  </StepPanel>
</template>
