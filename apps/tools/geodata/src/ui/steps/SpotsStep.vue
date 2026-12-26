<script setup lang="ts">
// Spots: where each kind of aircraft starts (RC and full-size airplanes and helicopters, drones),
// and, with the RC airplane's, the detail centre (the spot's `pilot`): in the game the pilot stands beside
// the aircraft, so that point only centres the sharpest photo, the trees and the flying area. Each kind is on Default (what the builder picks), placed on the
// map, or the same as another kind's. Saved into the place's settings; the next build writes them.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import StepPanel from '../parts/StepPanel.vue';
import { RC_SPOT_KINDS, SPOT_KINDS, type PlaceDetail, type Spot, type SpotKind, type SpotSetting } from '../types.ts';
import { heading } from '../util.ts';
import { useView } from '../view.ts';

const props = defineProps<{ detail: PlaceDetail }>();
const emit = defineEmits<{ reload: [] }>();
const view = useView();
const error = ref('');
const s = computed(() => props.detail.settings);
const rec = computed(() => props.detail.poi.recommendedBuild);
const built = computed(() => props.detail.poi.place?.spots ?? null);
const next = computed(() => rec.value?.spots ?? null);
const airport = computed(() => s.value.kind === 'airport');
const ICONS: Record<SpotKind, string> = { rcAirplane: '✈', rcHelicopter: '⊕', drone: '⌖', airplane: '✈', helicopter: 'H' };
/** Rebuild to apply: the settings now give other spots than the current build has. */
const changed = computed(() => Boolean(built.value && next.value && JSON.stringify(built.value) !== JSON.stringify(next.value)));
const range = computed(() => props.detail.poi.place?.flyingArea ?? rec.value?.flyingArea ?? null);

const setting = (k: SpotKind): SpotSetting | undefined => s.value.spots?.[k];
const modeOf = (k: SpotKind): string => {
  const v = setting(k);
  return !v ? 'default' : 'same' in v ? `same:${v.same}` : 'placed';
};
const DEFAULT_SAME: Partial<Record<SpotKind, SpotKind>> = { rcHelicopter: 'rcAirplane', drone: 'rcAirplane', helicopter: 'airplane' };
function source(k: SpotKind): string {
  const v = setting(k);
  if (v && 'same' in v) return t.spots.sameAs(t.spots.kinds[v.same]);
  if (v && 'runway' in v) return t.spots.onRunway(v.runway);
  if (v) return t.spots.placed;
  const same = DEFAULT_SAME[k];
  if (same) return t.spots.sameAs(t.spots.kinds[same]);
  if (!airport.value) return t.spots.atPoint;
  return k === 'airplane' ? t.spots.threshold : t.spots.besideRunway;
}
function detailText(k: SpotKind, spot: Spot): string {
  const gap = k === 'rcAirplane' && spot.pilot ? Math.round(Math.hypot(spot.pilot[0] - spot.start[0], spot.pilot[2] - spot.start[2])) : null;
  return t.spots.spotText(heading(spot.startHeading_deg), gap);
}
/** An RC start or pilot outside the RC pilot range: the build goes back to the default range. */
function outside(k: SpotKind): boolean {
  const spot = next.value?.[k], a = range.value;
  if (!spot || !a || !RC_SPOT_KINDS.includes(k)) return false;
  return [spot.start, spot.pilot].some((p) => p && Math.max(Math.abs(p[0] - a.x), Math.abs(p[2] - a.z)) > a.half_m);
}

async function save(spots: Partial<Record<SpotKind, SpotSetting>>): Promise<void> {
  error.value = '';
  try {
    await api.saveSettings(s.value.slug, { spots: Object.keys(spots).length ? spots : null });
    emit('reload');
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
function setMode(k: SpotKind, mode: string): void {
  const spots = { ...(s.value.spots ?? {}) };
  if (mode === 'default') delete spots[k];
  else if (mode.startsWith('same:')) spots[k] = { same: mode.slice(5) as SpotKind };
  else return place(k);
  save(spots).catch(console.error);
}

// Same spot for all: every other kind uses the RC airplane's.
const others = SPOT_KINDS.filter((k) => k !== 'rcAirplane');
const sameForAll = computed(() => others.every((k) => { const v = setting(k); return v && 'same' in v && v.same === 'rcAirplane'; }));
function setSameForAll(on: boolean): void {
  const spots = { ...(s.value.spots ?? {}) };
  for (const k of others) {
    if (on) spots[k] = { same: 'rcAirplane' };
    else delete spots[k];
  }
  save(spots).catch(console.error);
}

// Placing on the map: the start, then which way it faces, then (the RC airplane) the detail centre.
function place(k: SpotKind): void {
  view.layers.start = true;
  view.layers.pilot = true;
  view.placing = { kind: k, centre: k === 'rcAirplane' };
}
const placingHint = computed(() => {
  const p = view.placing;
  if (!p) return '';
  return !p.start ? t.spots.clickStart : p.heading_deg === undefined ? t.spots.clickHeading : t.spots.clickCentre;
});
watch(() => view.placing && { ...view.placing }, (p) => {
  if (!p?.start || p.heading_deg === undefined || (p.centre && !p.pilot)) return;
  view.placing = null;
  save({
    ...(s.value.spots ?? {}),
    [p.kind]: { start: p.start, heading_deg: p.heading_deg, ...(p.pilot ? { pilot: p.pilot } : {}) },
  }).catch(console.error);
});
const cancelPlacing = () => { view.placing = null; };
onBeforeUnmount(cancelPlacing);
</script>

<template>
  <StepPanel step="spots">
    <p class="lead">{{ t.spots.lead }}</p>
    <div v-if="error" class="notice err">{{ error }}</div>
    <div v-if="rec?.spotsError" class="notice err">{{ t.spots.cannot(rec.spotsError) }}</div>
    <div v-if="!built" class="hint">{{ t.spots.planned }}</div>
    <div v-else-if="changed" class="notice">{{ t.spots.rebuild }}</div>
    <label class="check" :data-tip="t.spots.sameForAllTip">
      <input type="checkbox" :checked="sameForAll" @change="setSameForAll(($event.target as HTMLInputElement).checked)">
      {{ t.spots.sameForAll }}
    </label>
    <template v-for="k in SPOT_KINDS" :key="k">
      <h3 :data-tip="t.spots.kindTips[k]">{{ ICONS[k] }} {{ t.spots.kinds[k] }}</h3>
      <div class="tool">
        <span class="ic" :style="{ background: RC_SPOT_KINDS.includes(k) ? '#dcfce7' : '#e0e7ff' }">{{ ICONS[k] }}</span>
        <div class="m">
          <b>{{ source(k) }} <span v-if="modeOf(k) === 'default'" class="tag b" :data-tip="t.spots.defaultTip">{{ t.common.default }}</span></b>
          <span v-if="next">{{ detailText(k, next[k]) }}</span>
          <span v-if="outside(k)" class="warn-text">{{ t.spots.outsideRange }}</span>
        </div>
        <select :value="modeOf(k)" :disabled="!!view.placing" @change="setMode(k, ($event.target as HTMLSelectElement).value)">
          <option value="default">{{ t.common.default }}</option>
          <option value="placed">{{ t.spots.placeOnMap }}</option>
          <option v-for="o in SPOT_KINDS.filter((x) => x !== k)" :key="o" :value="`same:${o}`">{{ t.spots.sameAs(t.spots.kinds[o]) }}</option>
        </select>
        <button v-if="modeOf(k) === 'placed'" class="btn sm ghost" :disabled="!!view.placing" :data-tip="t.spots.placeAgainTip" @click="place(k)">{{ t.spots.placeAgain }}</button>
      </div>
    </template>
    <div class="addrow" style="margin-top:10px">
      <button class="btn sm" disabled :data-tip="t.spots.laterTip">＋ {{ t.spots.fromGates }} <span class="tag">{{ t.common.later }}</span></button>
    </div>
    <div class="hint">{{ t.spots.settingsHint }}</div>
    <div v-if="view.placing" class="maphint">
      {{ t.spots.kinds[view.placing.kind] }}: {{ placingHint }}
      <button class="btn sm ghost" @click="cancelPlacing">{{ t.common.cancel }}</button>
    </div>
  </StepPanel>
</template>
