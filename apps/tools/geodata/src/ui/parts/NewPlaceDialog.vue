<script setup lang="ts">
// New place: one box for airports, towns and coordinates; the kind is guessed from what is picked.
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import { loadPlaces, store } from '../store.ts';
import type { PlaceKind } from '../types.ts';
import { go } from '../util.ts';

const emit = defineEmits<{ close: [] }>();
interface Hit { key: string; code?: string; name: string; sub: string; lat: number; lon: number; kind: PlaceKind }
const q = ref('');
const search = ref<HTMLInputElement>();
onMounted(() => search.value?.focus());
const hits = ref<Hit[]>([]);
const chosen = ref<Hit | null>(null);
const kind = ref<PlaceKind>('airport');
const searching = ref(false);
const error = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;

onBeforeUnmount(() => clearTimeout(timer));

const point = computed(() => {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q.value);
  return m ? { lat: Number(m[1]), lon: Number(m[2]) } : null;
});
const existing = (h: Hit) => store.places.find((p) => (h.code && p.code === h.code) || p.slug === h.code?.toLowerCase());

watch(q, () => {
  clearTimeout(timer);
  error.value = '';
  if (point.value) {
    const { lat, lon } = point.value;
    hits.value = [{ key: 'pt', name: t.newPlace.point(lat, lon), sub: t.newPlace.pointSub, lat, lon, kind: 'field' }];
    choose(hits.value[0]);
    return;
  }
  if (q.value.trim().length < 2) return void (hits.value = []);
  timer = setTimeout(() => { searchAirports().catch(console.error); }, 220);
});

async function searchAirports(): Promise<void> {
  searching.value = true;
  try {
    const r = await api.airports(q.value.trim());
    hits.value = r.slice(0, 12).map((a) => ({
      key: `a-${a.ident}`, code: a.code || a.ident, name: a.name, lat: a.lat, lon: a.lon, kind: 'airport' as const,
      sub: [a.city, a.country, a.faa?.runways?.length ? t.newPlace.runways(a.faa.runways.length) : '', a.elevation_ft != null ? `${Math.round(a.elevation_ft)} ft` : ''].filter(Boolean).join(' · '),
    }));
    if (hits.value.length) choose(hits.value[0]);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    searching.value = false;
  }
}

/** Towns and addresses: Nominatim, asked only on Enter (it allows one request a second). */
async function searchTowns(): Promise<void> {
  if (point.value || q.value.trim().length < 3) return;
  searching.value = true;
  try {
    const towns = (await api.geocode(q.value.trim())).map((g, i) => ({
      key: `g-${i}`, name: g.name.split(',')[0], sub: g.name.split(',').slice(1, 3).join(',').trim(), lat: g.lat, lon: g.lon, kind: 'field' as const,
    }));
    hits.value = [...hits.value.filter((h) => h.code), ...towns];
    if (!chosen.value && hits.value.length) choose(hits.value[0]);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    searching.value = false;
  }
}

function choose(h: Hit): void {
  chosen.value = h;
  kind.value = h.kind;
}

async function openIt(): Promise<void> {
  const h = chosen.value;
  if (!h) return;
  const have = existing(h);
  if (have) return void (emit('close'), go({ page: 'place', slug: have.slug, step: 'overview' }));
  try {
    const r = await api.createPlace({ kind: kind.value, name: h.name, lat: h.lat, lon: h.lon, ...(h.code && kind.value === 'airport' ? { code: h.code } : {}) });
    await loadPlaces();
    emit('close');
    go({ page: 'place', slug: r.slug, step: r.existed ? 'overview' : 'photos' });
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
</script>

<template>
  <div class="scrim" @click.self="emit('close')" @keydown.esc="emit('close')">
    <div class="modal">
      <div class="hd"><h2>{{ t.newPlace.title }}</h2><div class="muted small">{{ t.newPlace.sub }}</div></div>
      <div class="bd">
        <input v-model="q" ref="search" class="bigsearch" type="search" :placeholder="t.newPlace.placeholder" :data-tip="t.newPlace.searchTip" @keydown.enter="searchTowns">
        <div class="hint">{{ searching ? t.newPlace.searching : t.newPlace.enterHint }}</div>
        <div v-if="hits.length" class="results">
          <button v-for="h in hits" :key="h.key" class="r" :class="{ on: chosen?.key === h.key }" @click="choose(h)" @dblclick="openIt">
            <span class="code">{{ h.code ?? '📍' }}</span>
            <span class="m"><b>{{ h.name }}</b><span>{{ h.sub }}</span></span>
            <span v-if="existing(h)" class="chip ok" :data-tip="t.newPlace.alreadyTip">{{ t.newPlace.already }}</span>
          </button>
        </div>
        <div v-if="error" class="small err-text" style="margin-top:6px">{{ error }}</div>
        <div class="row" style="margin-top:12px">
          <span class="small muted" :data-tip="t.newPlace.kindTip">{{ t.newPlace.kind }}</span>
          <div class="seg2" style="flex:1">
            <button v-for="k in (['airport', 'nature', 'city', 'field'] as PlaceKind[])" :key="k" :class="{ on: kind === k }"
              :disabled="k === 'airport' && !chosen?.code" :data-tip="t.newPlace.kindTips[k]" @click="kind = k">{{ t.kinds[k] }}</button>
          </div>
        </div>
        <div v-if="kind !== 'airport'" class="hint">{{ t.newPlace.pointHint }}</div>
      </div>
      <div class="ft">
        <button class="btn ghost" @click="emit('close')">{{ t.common.cancel }}</button>
        <button class="btn pri" :disabled="!chosen" @click="openIt">{{ chosen ? t.newPlace.open(chosen.code ?? chosen.name) : t.newPlace.openNone }}</button>
      </div>
    </div>
  </div>
</template>
