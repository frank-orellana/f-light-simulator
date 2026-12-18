<script setup lang="ts">
// Areas: where aircraft may fly, and where the ground is sharper. Every setting offers Default
// first (what the builder picks now, shown with its value); a value set here is bold, with reset.
import { computed, onBeforeUnmount, ref } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import SizeBar from '../parts/SizeBar.vue';
import StepPanel from '../parts/StepPanel.vue';
import type { PlaceDetail, PlaceTier } from '../types.ts';
import { useView } from '../view.ts';

const props = defineProps<{ detail: PlaceDetail }>();
const emit = defineEmits<{ reload: [] }>();
const view = useView();
const error = ref('');
const s = computed(() => props.detail.settings);
const poi = computed(() => props.detail.poi);
const pl = computed(() => poi.value.place);
const rec = computed(() => poi.value.recommendedBuild);
const TIERS: PlaceTier[] = ['hero', 'high', 'medium', 'low'];

async function save(patch: Record<string, unknown>): Promise<void> {
  error.value = '';
  try {
    await api.saveSettings(s.value.slug, patch);
    emit('reload');
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
const autoRing = (name: string) => rec.value?.rings.find((r) => r.name === name)?.half ?? null;
function setRing(name: 'pilot' | 'near' | 'far', value: string): void {
  const n = Number(value);
  const rings = { ...(s.value.rings ?? {}) };
  if (!value || !Number.isFinite(n)) delete rings[name];
  else rings[name] = n;
  void save({ rings: Object.keys(rings).length ? rings : null });
}
const autoZone = computed(() => rec.value?.detailZone ?? null);
function setZone(key: 'radius_m' | 'maxZoom', value: string): void {
  const z = { ...(s.value.detailZone ?? {}) };
  if (value === '') delete z[key];
  else z[key] = Number(value);
  void save({ detailZone: Object.keys(z).length ? z : null });
}
const defaultWorldKm = computed(() => props.detail.defaultWorld_km);

// RC pilot range: edited on the map, saved straight into the built place.json.
const range = computed(() => view.area ?? pl.value?.flyingArea ?? rec.value?.flyingArea ?? null);
function editRange(): void {
  view.layers.range = true;
  view.editArea = true;
}
async function saveRange(area: { x: number; z: number; half_m: number } | null): Promise<void> {
  error.value = '';
  try {
    await api.saveFlyingArea(s.value.slug, area);
    view.area = null;
    view.editArea = false;
    emit('reload');
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
function cancelRange(): void {
  view.area = null;
  view.editArea = false;
}
onBeforeUnmount(cancelRange);
const budgetOptions = [20, 30, 50];
</script>

<template>
  <StepPanel step="areas">
    <div v-if="error" class="notice err">{{ error }}</div>
    <h3 :data-tip="t.areas.flyingTip">{{ t.areas.flying }}</h3>
    <div class="seg2">
      <button class="on" :data-tip="t.areas.anywhereTip">{{ t.areas.anywhere }}</button>
      <button disabled :data-tip="t.areas.insideTip">{{ t.areas.inside }} <span class="tag">{{ t.common.later }}</span></button>
    </div>
    <div class="tool" style="margin-top:8px">
      <span class="ic" style="background:#ffedd5">🧍</span>
      <div class="m">
        <b>{{ t.areas.range }}</b>
        <span>{{ range ? t.areas.rangeText(range.half_m, !!(view.area || pl?.flyingArea)) : t.areas.rangeNone }}</span>
      </div>
      <template v-if="view.editArea">
        <button class="btn sm pri" :disabled="!view.area" @click="saveRange(view.area)">{{ t.common.save }}</button>
        <button class="btn sm ghost" @click="cancelRange">{{ t.common.cancel }}</button>
      </template>
      <template v-else-if="pl">
        <button class="btn sm" :data-tip="t.areas.rangeEditTip" @click="editRange">{{ t.common.edit }}</button>
        <button v-if="pl.flyingArea" class="btn sm ghost" :data-tip="t.areas.rangeResetTip" @click="saveRange(null)">{{ t.common.reset }}</button>
      </template>
      <span v-else class="small muted" :data-tip="t.areas.rangeAfterBuild">{{ t.common.default }}</span>
    </div>

    <h3 :data-tip="t.areas.tierTip">{{ t.areas.tier }}</h3>
    <div class="tiers">
      <button v-for="k in TIERS" :key="k" class="tier" :class="{ sel: (s.tier ?? 'high') === k }" :data-tip="t.areas.tierTips[k]" @click="save({ tier: k === 'high' ? null : k })">
        <b>{{ k === 'hero' ? '★ ' : '' }}{{ t.tiers[k] }}</b><span>{{ k === 'high' && !s.tier ? t.common.default : t.areas.tierZoom[k] }}</span>
      </button>
    </div>
    <div class="hint">{{ t.areas.tierHint }}</div>

    <h3 :data-tip="t.areas.sharpTip">{{ t.areas.sharp }}</h3>
    <div class="hint">{{ t.areas.defaultsHint }}</div>
    <div v-for="name in (['pilot', 'near', 'far'] as const)" :key="name" class="area">
      <span class="sw" :style="{ background: { pilot: '#db2777', near: '#7c3aed', far: '#1d4ed8' }[name] }"></span>
      <span class="nm" :data-tip="t.areas.ringTips[name]">{{ t.areas.ringNames[name] }}</span>
      <span class="tag" :class="s.rings?.[name] ? 'edit' : 'auto'">{{ s.rings?.[name] ? t.areas.edited : t.areas.auto }}</span>
      <div class="meta">
        <span>{{ t.areas.halfSide }}</span>
        <input type="number" min="100" max="8000" step="50" :class="{ set: s.rings?.[name] }" :value="s.rings?.[name] ?? ''" :placeholder="autoRing(name) != null ? `${autoRing(name)}` : ''"
          :data-tip="t.areas.halfTip" @change="setRing(name, ($event.target as HTMLInputElement).value)"> m
        <span class="tag b" :data-tip="t.areas.bundledTip">{{ t.areas.bundled }}</span>
        <a v-if="s.rings?.[name]" @click="setRing(name, '')">{{ t.common.reset }}</a>
      </div>
    </div>
    <div class="area">
      <span class="sw" style="background:#0891b2"></span>
      <span class="nm" :data-tip="t.areas.aroundTip">{{ t.areas.around }}</span>
      <span class="tag" :class="s.detailZone ? 'edit' : 'auto'">{{ s.detailZone ? t.areas.edited : t.areas.auto }}</span>
      <div class="meta">
        <span>{{ t.areas.radius }}</span>
        <input type="number" min="0" max="10000" step="250" :class="{ set: s.detailZone?.radius_m !== undefined }" :value="s.detailZone?.radius_m ?? ''"
          :placeholder="autoZone ? `${autoZone.radius_m}` : '3000'" :data-tip="t.areas.radiusTip" @change="setZone('radius_m', ($event.target as HTMLInputElement).value)"> m
        <select :class="{ set: s.detailZone?.maxZoom !== undefined }" :value="s.detailZone?.maxZoom ?? ''" :data-tip="t.areas.zoomTip" @change="setZone('maxZoom', ($event.target as HTMLSelectElement).value)">
          <option value="">{{ t.areas.defaultZoom(autoZone?.maxZoom ?? 14) }}</option>
          <option v-for="z in [13, 14, 15, 16]" :key="z" :value="z">z{{ z }}</option>
        </select>
        <span class="tag s" :data-tip="t.areas.streamedTip">{{ t.areas.streamed }}</span>
        <a v-if="s.detailZone" @click="save({ detailZone: null })">{{ t.common.reset }}</a>
      </div>
    </div>
    <div class="area">
      <span class="sw" style="background:#94a3b8"></span>
      <span class="nm" :data-tip="t.areas.worldTip">{{ t.areas.world }}</span>
      <span class="tag" :class="s.worldReach_km !== undefined ? 'edit' : 'auto'">{{ s.worldReach_km !== undefined ? t.areas.edited : t.areas.auto }}</span>
      <div class="meta">
        <span>{{ t.areas.radius }}</span>
        <select :class="{ set: s.worldReach_km !== undefined }" :value="s.worldReach_km ?? ''" @change="save({ worldReach_km: ($event.target as HTMLSelectElement).value === '' ? null : Number(($event.target as HTMLSelectElement).value) })">
          <option value="">{{ t.areas.defaultKm(defaultWorldKm) }}</option>
          <option v-for="km in [5, 10, 20, 30]" :key="km" :value="km">{{ km }} km</option>
        </select>
        <span>z9–z13</span>
        <span class="tag b">{{ t.areas.bundled }}</span>
      </div>
    </div>
    <div class="addrow">
      <button class="btn sm" disabled :data-tip="t.areas.newAreasLater">＋ {{ t.areas.polygon }} <span class="tag">{{ t.common.later }}</span></button>
      <button class="btn sm" disabled :data-tip="t.areas.newAreasLater">＋ {{ t.areas.circle }}</button>
      <button class="btn sm" disabled :data-tip="t.areas.newAreasLater">＋ {{ t.areas.paint }}</button>
    </div>

    <h3>{{ t.areas.size }}</h3>
    <div class="small muted" :data-tip="t.areas.estimateTip">{{ t.areas.nextEstimated }}</div>
    <SizeBar :files="detail.estimate.files" :budget-mb="s.budget_mb ?? detail.defaultBudget_mb" :overridden="s.budget_mb !== undefined" />
    <div class="hint">{{ detail.estimate.fromOthers ? t.areas.estimateOthers : t.areas.estimateOwn }}</div>
    <template v-if="pl">
      <div class="small muted" style="margin-top:8px">{{ t.areas.currentBuild }}</div>
      <SizeBar :files="pl.files" :budget-mb="s.budget_mb ?? detail.defaultBudget_mb" />
    </template>
    <div class="budgetset" :data-tip="t.areas.budgetTip">
      {{ t.areas.budget }}
      <select :value="s.budget_mb ?? ''" @change="save({ budget_mb: ($event.target as HTMLSelectElement).value === '' ? null : Number(($event.target as HTMLSelectElement).value) })">
        <option value="">{{ t.areas.defaultMb(detail.defaultBudget_mb) }}</option>
        <option v-for="m in budgetOptions" :key="m" :value="m">{{ m }} MB</option>
        <option :value="0">{{ t.size.noLimit }}</option>
      </select>
    </div>
  </StepPanel>
  <Teleport defer to="#map-hint">
    <div v-if="view.editArea" class="maphint">{{ t.areas.editHint }}</div>
  </Teleport>
</template>
