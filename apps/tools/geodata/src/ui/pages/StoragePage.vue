<script setup lang="ts">
// Storage: what data/ holds (the shared tile cache by source and the places using it), freeing
// what no place uses, and raw tile downloads (the old Raw Tile Archive), which building never needs.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import { store } from '../store.ts';
import type { StorageReport, TileJob } from '../types.ts';
import { bytes } from '../util.ts';

const report = ref<StorageReport | null>(null);
const jobs = ref<TileJob[]>([]);
const loading = ref(false);
const msg = ref('');
let disposed = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const COLOURS = { photos: '#2563eb', terrain: '#a16207', places: '#16a34a', raw: '#94a3b8', other: '#e2e8f0' };

async function load(refresh = false): Promise<void> {
  loading.value = true;
  try {
    report.value = await api.storage(refresh);
  } catch (e) {
    msg.value = e instanceof Error ? e.message : String(e);
  } finally {
    loading.value = false;
  }
}
async function loadJobs(): Promise<void> {
  clearTimeout(timer);
  jobs.value = await api.jobs().catch(() => []);
  if (!disposed && jobs.value.some((j) => j.running)) timer = setTimeout(() => { loadJobs().catch(console.error); }, 1500);
}
onMounted(() => { load().catch(console.error); loadJobs().catch(console.error); });
onBeforeUnmount(() => { disposed = true; clearTimeout(timer); });

async function drop(source: string): Promise<void> {
  if (!confirm(t.storage.confirmDelete(source))) return;
  try {
    await api.deleteCache(source);
    await load(true);
  } catch (e) {
    msg.value = e instanceof Error ? e.message : String(e);
  }
}
const unused = computed(() => (report.value?.sharedCache ? [] : report.value?.cache ?? []).filter((c) => !c.usedBy.length));

// ---------- new raw download: a square around a point, from z to z ----------
const showNew = ref(false);
const form = ref({ source: '', place: '', lat: 0, lon: 0, radius_km: 3, zmin: 12, zmax: 17, label: '', override: false });
const estimate = ref<Awaited<ReturnType<typeof api.estimate>> | null>(null);
const src = computed(() => store.sources.find((s) => s.id === form.value.source));
function pickPlace(): void {
  const p = store.places.find((x) => x.slug === form.value.place);
  if (p) Object.assign(form.value, { lat: p.lat, lon: p.lon, label: form.value.label || (p.code ?? p.slug) });
}
const lon2x = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat: number, z: number) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
function body() {
  const f = form.value, z = f.zmin, dLat = f.radius_km / 111.32, dLon = f.radius_km / (111.32 * Math.cos((f.lat * Math.PI) / 180));
  const tiles: number[][] = [];
  for (let x = lon2x(f.lon - dLon, z); x <= lon2x(f.lon + dLon, z); x++) for (let y = lat2y(f.lat + dLat, z); y <= lat2y(f.lat - dLat, z); y++) tiles.push([x, y]);
  return { sourceId: f.source, sel: { z, tiles }, zmin: f.zmin, zmax: Math.min(f.zmax, src.value?.maxZoom ?? f.zmax) };
}
async function estimateIt(): Promise<void> {
  msg.value = '';
  try {
    estimate.value = await api.estimate(body());
  } catch (e) {
    msg.value = e instanceof Error ? e.message : String(e);
  }
}
async function download(): Promise<void> {
  const f = form.value;
  try {
    await api.startJob({ ...body(), label: f.label || 'area', lat: f.lat, lon: f.lon, icao: store.places.find((p) => p.slug === f.place)?.code ?? null, override: f.override });
    showNew.value = false;
    estimate.value = null;
    await loadJobs();
  } catch (e) {
    msg.value = e instanceof Error ? e.message : String(e);
  }
}
</script>

<template>
  <div class="home">
    <div class="home-hd">
      <div><h1>{{ t.storage.title }}</h1><div class="muted" :data-tip="t.storage.dataTip">{{ report ? t.storage.summary(bytes(report.total), report.data) : t.common.loading }}</div></div>
      <button class="btn" :disabled="loading" @click="load(true)">{{ loading ? t.storage.scanning : t.storage.rescan }}</button>
    </div>
    <div v-if="msg" class="notice">{{ msg }}</div>
    <div v-if="report" class="budget" style="margin-bottom:18px">
      <div class="track"><i v-for="p in report.parts" :key="p.key" :style="{ width: `${(p.bytes / Math.max(1, report.total)) * 100}%`, background: COLOURS[p.key] }"></i></div>
      <div class="lg"><span v-for="p in report.parts" :key="p.key" :style="{ '--c': COLOURS[p.key] }" :data-tip="t.storage.partTips[p.key]">{{ t.storage.parts[p.key] }} {{ bytes(p.bytes) }}</span></div>
    </div>

    <h3>{{ t.storage.cache }}</h3>
    <div v-if="report?.sharedCache" class="hint">{{ t.storage.sharedHint(report.sharedCache) }}</div>
    <div v-if="unused.length" class="hint">{{ t.storage.unusedHint(unused.length, bytes(unused.reduce((n, c) => n + c.bytes, 0))) }}</div>
    <table v-if="report" class="pl">
      <tbody>
      <tr><th>{{ t.storage.cols.source }}</th><th>{{ t.storage.cols.levels }}</th><th :data-tip="t.storage.cols.usedByTip">{{ t.storage.cols.usedBy }}</th><th>{{ t.storage.cols.size }}</th><th></th></tr>
      <tr v-for="c in report.cache" :key="c.source">
        <td class="pname"><b>{{ store.sources.find((s) => s.id === c.source)?.name ?? c.source }}</b><span>{{ t.storage.kinds[c.kind] }} · {{ t.storage.files(c.files) }}</span></td>
        <td>{{ c.zooms.length ? `z${c.zooms[0]}–z${c.zooms[c.zooms.length - 1]}` : '—' }}</td>
        <td :class="{ muted: !c.usedBy.length }">{{ c.usedBy.join(', ') || t.storage.none }}</td>
        <td>{{ bytes(c.bytes) }}</td>
        <td class="acts"><button v-if="!report.sharedCache && !c.usedBy.length" class="btn sm danger" :data-tip="t.storage.deleteTip" @click="drop(c.source)">{{ t.common.delete }}</button></td>
      </tr>
      </tbody>
    </table>
    <div class="hint">{{ t.storage.freeLater }}</div>

    <h3 style="margin-top:22px" :data-tip="t.storage.rawTip">{{ t.storage.raw }}</h3>
    <table v-if="jobs.length" class="pl">
      <tbody>
      <tr><th>{{ t.storage.cols.download }}</th><th>{{ t.storage.cols.source }}</th><th>{{ t.storage.cols.levels }}</th><th>{{ t.storage.cols.state }}</th><th>{{ t.storage.cols.size }}</th><th></th></tr>
      <tr v-for="j in jobs" :key="j.id">
        <td class="pname"><b>{{ j.label }}</b><span><code>{{ j.dir }}</code></span></td>
        <td>{{ j.source_name }}</td>
        <td>z{{ j.zmin }}–z{{ j.zmax }}</td>
        <td>
          <span class="chip" :class="j.running ? 'info' : j.status === 'completed' ? 'ok' : /error|abort/.test(j.status) ? 'err' : 'mute'" :data-tip="t.storage.jobTips[j.status as 'running'] ?? j.status">{{ t.storage.jobStates[j.status as 'running'] ?? j.status }}</span>
          <div v-if="j.running" class="prog" style="height:5px"><i :style="{ width: `${j.stats.total ? ((j.stats.ok + j.stats.missing + j.stats.failed) / j.stats.total) * 100 : 0}%` }"></i></div>
        </td>
        <td>{{ bytes(j.stats.bytes) }}</td>
        <td class="acts">
          <button v-if="j.running" class="btn sm" @click="api.jobAction(j.id, 'cancel').then(loadJobs)">{{ t.common.stop }}</button>
          <button v-else-if="j.status !== 'completed'" class="btn sm" :data-tip="t.storage.resumeTip" @click="api.jobAction(j.id, 'resume').then(loadJobs)">{{ t.storage.resume }}</button>
        </td>
      </tr>
      </tbody>
    </table>
    <div v-else class="small muted">{{ t.storage.noJobs }}</div>
    <button v-if="!showNew" class="btn" style="margin-top:10px" :data-tip="t.storage.newTip" @click="showNew = true">＋ {{ t.storage.new }}</button>
    <div v-else class="budget" style="margin-top:10px;max-width:640px">
      <div class="form">
        <label>{{ t.storage.form.source }}</label>
        <select v-model="form.source"><option value="" disabled>—</option><option v-for="s in store.sources" :key="s.id" :value="s.id">{{ s.name }}{{ s.policy.level === 'blocked' ? ` (${t.storage.form.blocked})` : '' }}</option></select>
        <label>{{ t.storage.form.around }}</label>
        <select v-model="form.place" @change="pickPlace"><option value="">{{ t.storage.form.point }}</option><option v-for="p in store.places" :key="p.slug" :value="p.slug">{{ p.name }}</option></select>
        <label>{{ t.storage.form.latLon }}</label>
        <span class="row"><input v-model.number="form.lat" type="number" step="any" style="width:45%"><input v-model.number="form.lon" type="number" step="any" style="width:45%"></span>
        <label>{{ t.storage.form.radius }}</label><input v-model.number="form.radius_km" type="number" min="0.5" step="0.5">
        <label :data-tip="t.storage.form.levelsTip">{{ t.storage.form.levels }}</label>
        <span class="row"><input v-model.number="form.zmin" type="number" min="4" max="20" style="width:30%">–<input v-model.number="form.zmax" type="number" min="4" max="22" style="width:30%"></span>
        <label>{{ t.storage.form.label }}</label><input v-model="form.label" type="text">
      </div>
      <div v-if="estimate" class="small" style="margin-top:10px">
        {{ t.storage.form.estimate(estimate.total, bytes(estimate.est_bytes), Math.round(estimate.coverage_fraction * 100)) }}
        <div v-if="estimate.policy.level !== 'ok'" :class="estimate.policy.level === 'blocked' ? 'err-text' : 'warn-text'">{{ estimate.policy.msg }}</div>
        <div v-if="estimate.policy.over_cap" class="err-text">{{ t.storage.form.overCap(estimate.policy.cap) }}</div>
        <label v-if="estimate.policy.level === 'blocked'" class="check"><input v-model="form.override" type="checkbox">{{ t.storage.form.override }}</label>
      </div>
      <div class="row" style="margin-top:10px;justify-content:flex-end">
        <button class="btn ghost" @click="showNew = false">{{ t.common.cancel }}</button>
        <button class="btn" :disabled="!form.source" @click="estimateIt">{{ t.storage.form.estimateBtn }}</button>
        <button class="btn pri" :disabled="!estimate || estimate.policy.over_cap || (estimate.policy.level === 'blocked' && !form.override)" @click="download">{{ t.storage.form.download }}</button>
      </div>
    </div>
  </div>
</template>
