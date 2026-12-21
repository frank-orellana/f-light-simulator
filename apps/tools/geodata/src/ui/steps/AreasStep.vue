<script setup lang="ts">
// Areas: where aircraft may fly, and where the ground is sharper. Every setting offers Default
// first (what the builder picks now, shown with its value); a value set here is bold, with reset.
import type { SharpArea } from '../../place/sharpAreas.ts';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import SizeBar from '../parts/SizeBar.vue';
import IntermediateZooms from '../parts/IntermediateZooms.vue';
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

const areas = computed(() => s.value.sharpAreas ?? []);
const shapes = ['polygon', 'circle', 'paint'] as const;
const limit = (bundle: boolean) => Math.min(props.detail.tierCap, bundle ? props.detail.native ?? 19 : 19);
onMounted(() => { view.photoSource = s.value.imagerySourceId ?? null; });
function begin(shape: SharpArea['shape'], index = -1) {
  cancelRange();
  error.value = '';
  view.sharpIndex = index;
  view.layers.zone = true;
  const old = areas.value[index];
  const bundled = !!props.detail.native && (old?.bundled ?? true);
  view.sharp = { ...old, shape, zoom: Math.min(old?.zoom ?? 18, limit(bundled)), bundled, points: old?.points.slice() ?? [] };
}
function finish() {
  if (!view.sharp) return;
  if (view.sharp.zoom !== areas.value[view.sharpIndex]?.zoom) delete view.sharp.metresPerPixel;
  const list = areas.value.slice();
  list[view.sharpIndex < 0 ? list.length : view.sharpIndex] = view.sharp;
  save({ sharpAreas: list }).catch(console.error);
}
function addStarters(onlySpots: boolean) {
  const list = areas.value.slice();
  for (const a of onlySpots ? props.detail.spotAreas : props.detail.starters) {
    if (list.some(b => b.shape === a.shape && JSON.stringify(b.points) === JSON.stringify(a.points))) continue;
    const bundled = !!props.detail.native && a.bundled;
    list.push({ ...a, bundled, zoom: Math.min(a.zoom, limit(bundled)) });
  }
  save({ sharpAreas: list }).catch(console.error);
}
const ready = computed(() => {
  const a = view.sharp;
  if (!a) return false;
  if (a.shape === 'circle') return a.points.length === 2 && a.points[0].some((v, i) => v !== a.points[1][i]);
  return a.points.length >= (a.shape === 'paint' ? 1 : 3);
});
async function save(patch: Record<string, unknown>): Promise<void> {
  error.value = '';
  try {
    await api.saveSettings(s.value.slug, patch);
    if ('sharpAreas' in patch) view.sharp = null;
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
  save({ rings: Object.keys(rings).length ? rings : null }).catch(console.error);
}
const autoZone = computed(() => rec.value?.detailZone ?? null);
function setZone(key: 'radius_m' | 'maxZoom', value: string): void {
  const z = { ...(s.value.detailZone ?? {}) };
  if (value === '') delete z[key];
  else z[key] = Number(value);
  save({ detailZone: Object.keys(z).length ? z : null }).catch(console.error);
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
    <p class="hint">{{ t.areas.anywhereTip }}</p>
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
        <button class="btn sm" :disabled="!!view.sharp" :data-tip="t.areas.rangeEditTip" @click="editRange">{{ t.common.edit }}</button>
        <button v-if="pl.flyingArea" class="btn sm ghost" :data-tip="t.areas.rangeResetTip" @click="saveRange(null)">{{ t.common.reset }}</button>
      </template>
      <span v-else class="small muted" :data-tip="t.areas.rangeAfterBuild">{{ t.common.default }}</span>
    </div>

    <h3 :data-tip="t.areas.tierTip">{{ t.areas.tier }}</h3>
    <div class="tiers">
      <button v-for="k in TIERS" :key="k" class="tier" :disabled="!!view.sharp" :class="{ sel: (s.tier ?? 'high') === k }" :data-tip="t.areas.tierTips[k]" @click="save({ tier: k === 'high' ? null : k })">
        <b>{{ k === 'hero' ? '★ ' : '' }}{{ t.tiers[k] }}</b><span>{{ k === 'high' && !s.tier ? t.common.default : t.areas.tierZoom[k] }}</span>
      </button>
    </div>
    <div class="hint">{{ t.areas.tierHint }}</div>

    <h3 :data-tip="t.areas.sharpTip">{{ t.areas.sharp }}</h3>
    <p class="hint">{{ t.areas.sharpHint }}</p>
    <div v-for="(area, i) in areas" :key="i" class="area">
      <span class="nm">{{ i + 1 }} · {{ t.areas[area.shape] }} z{{ Math.min(area.zoom, limit(area.bundled)) }}</span>
      <span class="tag" :class="area.bundled && detail.native ? 'b' : 's'">{{ area.bundled && detail.native ? t.areas.bundled : t.areas.streamed }}</span>
      <span v-if="area.metresPerPixel && area.bundled && detail.native" class="small muted" :data-tip="t.areas.suggestedResolution">{{ t.areas.resolution(area.metresPerPixel) }}</span>
      <div class="meta">
        <button class="btn sm" :disabled="!!view.sharp" @click="begin(area.shape, i)">{{ t.common.edit }}</button>
        <button class="btn sm" :disabled="!!view.sharp" @click="save({ sharpAreas: areas.length === 1 ? null : areas.filter((_, j) => j !== i) })">{{ t.common.delete }}</button>
      </div>
    </div>
    <div v-if="!view.sharp" class="addrow">
      <button v-for="shape in shapes" :key="shape" class="btn sm" @click="begin(shape)">＋ {{ t.areas[shape] }}</button>
      <button class="btn sm" :disabled="!detail.starters.length" @click="addStarters(true)">{{ t.areas.fromSpots }}</button>
      <button v-if="!areas.length" class="btn sm" :disabled="!detail.starters.length" @click="addStarters(false)">{{ t.areas.starters }}</button>
    </div>
    <div v-else class="notice">
      <b>{{ t.areas[view.sharp.shape] }} · {{ view.sharp.points.length }}</b>
      <p>{{ t.areas.instructions[view.sharp.shape] }}</p>
      <div class="addrow">
        <select v-model.number="view.sharp.zoom">
          <option v-for="z in [13,14,15,16,17,18,19].filter(z => z <= limit(view.sharp!.bundled))" :key="z" :value="z">z{{ z }}</option>
        </select>
        <label class="check"><input type="checkbox" :checked="view.sharp.bundled" :disabled="!detail.native"
          @change="view.sharp.bundled = !view.sharp.bundled; view.sharp.zoom = Math.min(view.sharp.zoom, limit(view.sharp.bundled))">
          {{ view.sharp.bundled ? t.areas.bundled : t.areas.streamed }}</label>
      </div>
      <p v-if="!detail.native" class="hint">{{ t.areas.sourceNeeded }}</p>
      <div class="addrow">
        <button class="btn sm" :disabled="!view.sharp.points.length" @click="view.sharp.points.pop()">{{ t.scenery.undo }}</button>
        <button class="btn sm" @click="view.sharp = null">{{ t.common.cancel }}</button>
        <button class="btn sm pri" :disabled="!ready" @click="finish">{{ t.common.save }}</button>
      </div>
    </div>
    <IntermediateZooms :detail="detail" :disabled="!!view.sharp" @reload="emit('reload')" />
    <template v-if="!areas.length && !view.sharp">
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
          <option v-for="z in [13, 14, 15]" :key="z" :value="z">z{{ z }}</option>
        </select>
        <span class="tag s" :data-tip="t.areas.streamedTip">{{ t.areas.streamed }}</span>
        <a v-if="s.detailZone" @click="save({ detailZone: null })">{{ t.common.reset }}</a>
      </div>
    </div>
    </template>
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
