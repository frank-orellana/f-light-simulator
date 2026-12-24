<script setup lang="ts">
import { computed, ref } from 'vue';
import { api } from './api';
import { t } from './i18n';

const tr = t.controllerDb;
const reports = computed(() => ({
  controllers: { title: tr.reportControllers, columns: tr.controllerColumns },
  performance: { title: tr.reportPerformance, columns: tr.performanceColumns },
  flights: { title: tr.reportFlights, columns: tr.flightsColumns },
  errors: { title: tr.reportErrors, columns: tr.errorsColumns },
}));
const kind = ref<keyof typeof reports.value>('controllers');
const token = ref('');
const busy = ref(false);
const failed = ref(false);
const rows = ref<Awaited<ReturnType<typeof api.report>>>();
async function load() {
  busy.value = true;
  failed.value = false;
  rows.value = undefined;
  try { rows.value = await api.report(kind.value, token.value.trim()); }
  catch { failed.value = true; }
  finally { busy.value = false; }
}
</script>

<template>
  <section>
    <h1>{{ tr.reports }}</h1>
    <form @submit.prevent="load">
      <label>{{ tr.reportToken }}<input v-model="token" type="password" autocomplete="off" :disabled="busy"></label>
      <select v-model="kind" :aria-label="tr.reports" :disabled="busy" @change="rows = undefined; failed = false">
        <option v-for="(report, id) in reports" :key="id" :value="id">{{ report.title }}</option>
      </select>
      <button class="primary" :disabled="busy">{{ busy ? tr.ux.loading : tr.reportOpen }}</button>
    </form>
    <p v-if="failed" role="alert" class="callout bad">{{ tr.reportFailed }}</p>
    <p v-else-if="rows && !rows.length" role="status">{{ tr.reportEmpty }}</p>
    <div v-else-if="rows" class="results">
      <table>
        <caption>{{ reports[kind].title }}</caption>
        <thead><tr><th v-for="column in reports[kind].columns" :key="column" scope="col">{{ column }}</th></tr></thead>
        <tbody><tr v-for="(row, i) in rows" :key="i">
          <td v-for="(value, j) in row" :key="j">{{ value ?? '—' }}</td>
        </tr></tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
form { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
label { display: grid; gap: 6px; }
.results { overflow: auto; max-height: 65vh; margin-top: 24px; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
caption { text-align: left; font-weight: bold; padding: 12px 0; }
td, th { text-align: left; padding: 10px; border-bottom: 1px solid #8885; white-space: nowrap; }
tbody tr:nth-child(odd) { background: #8881; }
</style>
