<script setup lang="ts">
// Sources: imagery, elevation and scenery sources (the sources table in data/index.sqlite), with
// the editor in a side drawer.
import { computed, onMounted, ref } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import { loadSources, store } from '../store.ts';
import type { SourceRow } from '../types.ts';

type Filter = 'photos' | 'elevation' | 'scenery' | 'check';
const rows = ref<SourceRow[]>([]);
const filter = ref<Filter>('photos');
const query = ref('');
const editing = ref<Record<string, string> | null>(null);
const editId = ref<string | null>(null);
const msg = ref('');
const FIELDS = ['id', 'name', 'sample_type', 'sample_url', 'sample_layers', 'sample_max_native_zoom', 'region', 'sample_bbox', 'sample_lat', 'sample_lon', 'sample_zoom', 'licence', 'credit', 'terms_url', 'verification', 'verified_on', 'notes'] as const;

async function load(): Promise<void> {
  rows.value = await api.sourceRows();
}
onMounted(load);

const kindOf = (r: SourceRow): Exclude<Filter, 'check'> => {
  const k = String(r.kind);
  return k === 'imagery' ? 'photos' : k === 'dem' || r.sample_type === 'terrarium' ? 'elevation' : 'scenery';
};
const unchecked = (r: SourceRow) => !String(r.verification ?? '').startsWith('verified');
const counts = computed(() => ({
  photos: rows.value.filter((r) => kindOf(r) === 'photos').length,
  elevation: rows.value.filter((r) => kindOf(r) === 'elevation').length,
  scenery: rows.value.filter((r) => kindOf(r) === 'scenery').length,
  check: rows.value.filter(unchecked).length,
}));
const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  return rows.value.filter((r) => (filter.value === 'check' ? unchecked(r) : kindOf(r) === filter.value)
    && (!q || `${r.id} ${r.name} ${r.region ?? ''} ${r.provider ?? ''}`.toLowerCase().includes(q)));
});
const canShip = (r: SourceRow) => store.sources.find((s) => s.id === r.id)?.recommended ?? (r.commercial_redistribution === 'yes' && !unchecked(r));
const usedBy = (id: string) => store.places.filter((p) => p.imagerySource === id).length;

async function open(id: string | null): Promise<void> {
  msg.value = '';
  editId.value = id;
  const row: Record<string, unknown> = id ? await api.source(id) : { sample_type: 'xyz', verification: 'unverified' };
  editing.value = Object.fromEntries(FIELDS.map((k) => [k, row[k] == null ? '' : String(row[k])]));
}
async function save(): Promise<void> {
  if (!editing.value) return;
  const body = Object.fromEntries(Object.entries(editing.value).filter(([k]) => !(k === 'id' && editId.value)));
  try {
    const row = await api.saveSource(editId.value, body);
    editId.value = row.id;
    msg.value = t.sources.saved;
    await Promise.all([load(), loadSources()]);
  } catch (e) {
    msg.value = e instanceof Error ? e.message : String(e);
  }
}
async function test(): Promise<void> {
  if (!editId.value) return;
  msg.value = t.sources.testing;
  try {
    const r = await api.testSource(editId.value);
    const where = `z${r.z}/${r.x}/${r.y}`;
    msg.value = r.status === 'ok' ? t.sources.testOk(r.blank ? t.sources.blank : r.type ?? '', Math.round(r.bytes / 1024), r.ms, where) : t.sources.testFail(r.error ?? r.status, where);
  } catch (e) {
    msg.value = e instanceof Error ? e.message : String(e);
  }
}
</script>

<template>
  <div class="lib">
    <div class="main">
      <div class="home-hd" style="margin:0">
        <div><h1>{{ t.sources.title }}</h1><div class="muted">{{ t.sources.summary(rows.length, rows.filter(canShip).length, counts.check) }}</div></div>
        <button class="btn pri" :data-tip="t.sources.addTip" @click="open(null)">＋ {{ t.sources.add }}</button>
      </div>
      <div class="filters" style="margin-top:14px">
        <button v-for="f in (['photos', 'elevation', 'scenery', 'check'] as Filter[])" :key="f" class="f" :class="{ on: filter === f }" :data-tip="t.sources.filterTips[f]" @click="filter = f">
          {{ t.sources.filters[f] }} {{ counts[f] }}</button>
        <input v-model="query" type="search" :placeholder="t.sources.find">
      </div>
      <table class="pl">
        <tbody>
        <tr>
          <th>{{ t.sources.cols.source }}</th><th :data-tip="t.sources.cols.whereTip">{{ t.sources.cols.where }}</th>
          <th :data-tip="t.sources.cols.sharpTip">{{ t.sources.cols.sharp }}</th><th :data-tip="t.sources.cols.shipTip">{{ t.sources.cols.ship }}</th>
          <th :data-tip="t.sources.cols.checkedTip">{{ t.sources.cols.checked }}</th>
        </tr>
        <tr v-for="r in shown" :key="r.id" class="click" :class="{ sel: editId === r.id }" @click="open(r.id)">
          <td class="pname"><b>{{ r.name }}</b><span>{{ r.id }}<template v-if="usedBy(r.id)"> · {{ t.sources.usedBy(usedBy(r.id)) }}</template></span></td>
          <td>{{ r.region || t.photos.world }}</td>
          <td>{{ r.resolution_m ? (/^[\d.]+(-[\d.]+)?$/.test(String(r.resolution_m)) ? `${r.resolution_m} m` : r.resolution_m) : r.sample_max_native_zoom ? `z${r.sample_max_native_zoom}` : '—' }}</td>
          <td><span class="chip" :class="canShip(r) ? 'ok' : unchecked(r) ? 'warn' : 'err'" :data-tip="String(r.project_impact ?? r.licence ?? '')">{{ canShip(r) ? t.release.canShip : unchecked(r) ? t.sources.needsCheck : t.photos.cantShip }}</span></td>
          <td class="small muted">{{ r.verified_on || '—' }}</td>
        </tr>
        </tbody>
      </table>
    </div>
    <div v-if="editing" class="drawer">
      <div class="scroll">
        <h2>{{ editId ? editing.name : t.sources.newTitle }}</h2>
        <div class="small muted" style="margin-bottom:14px"><code v-if="editId">{{ editId }}</code></div>
        <div class="form">
          <template v-for="k in FIELDS" :key="k">
            <template v-if="!(k === 'id' && editId)">
              <label :data-tip="t.sources.fieldTips[k]">{{ t.sources.fields[k] }}</label>
              <select v-if="k === 'sample_type'" v-model="editing[k]"><option value="xyz">XYZ</option><option value="wms">WMS</option><option value="terrarium">Terrarium</option></select>
              <select v-else-if="k === 'verification'" v-model="editing[k]">
                <option v-for="v in (['unverified', 'partial', 'verified_secondary', 'verified_official'] as const)" :key="v" :value="v">{{ t.sources.verification[v] }}</option>
              </select>
              <textarea v-else-if="k === 'licence' || k === 'notes'" v-model="editing[k]" rows="2"></textarea>
              <input v-else v-model="editing[k]" :type="k === 'verified_on' ? 'date' : 'text'">
            </template>
          </template>
        </div>
      </div>
      <div class="foot">
        <span class="small muted" style="margin-right:auto">{{ msg }}</span>
        <button class="btn" :disabled="!editId" :data-tip="t.sources.testTip" @click="test">{{ t.sources.test }}</button>
        <button class="btn ghost" @click="editing = null; editId = null">{{ t.common.close }}</button>
        <button class="btn pri" @click="save">{{ t.common.save }}</button>
      </div>
    </div>
  </div>
</template>
