<script setup lang="ts">
// The controller manager (docs/CONTROLLER_DB.md), its own dev app (pnpm --filter controller
// dev). Lists the known controllers and the connected ones, and opens a model's page, the
// capture flow, the controllers players connected, the known issues and the VR check.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { ConnectionKind, ControllerDb } from '@f-light/core/controllers/db';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import { bestLayout } from '@f-light/core/controllers/match';
import { describeSystem, systemFromUserAgent } from '@f-light/core/controllers/system';
import { CONTROLLER_TYPES, type ControllerType } from '@f-light/core/profile';
import { t } from '@web/i18n';
import { api, ApiError, type Seen } from './api';
import { useLivePads, type LivePad } from './livePads';
import { appSource, layoutIdHere, matchHere, newConnection, newLayout, newModel, ownerSource, fromTelemetry } from './records';
import ModelPage from './ModelPage.vue';
import CapturePanel from './CapturePanel.vue';
import IssuesPage from './IssuesPage.vue';
import ConnectionPicker from './ConnectionPicker.vue';
import XrSeenCard from './XrSeenCard.vue';

type Page = { page: 'list' } | { page: 'model'; id: string } | { page: 'capture'; layoutId: string; pad: number }
  | { page: 'seen' } | { page: 'issues' };

const tr = t.controllerDb;
const sys = systemFromUserAgent(navigator.userAgent);
const db = ref<ControllerDb | null>(null);
const seen = ref<Seen[] | null>(null);
const problem = ref('');
const busy = ref(false);
const notice = ref('');
const page = ref<Page>({ page: 'list' });

const nav = reactive({ paused: new Set<number>(), back });
const { pads, values } = useLivePads(nav);

// Pages are browser history entries, so the browser's back button, Esc, B on a gamepad and
// the Back button all go to the same place.
// History keeps plain copies: a Vue proxy cannot be stored there (DataCloneError).
const plain = (p: Page): Page => ({ ...p });
function go(p: Page) { page.value = p; window.history.pushState({ cdb: plain(p) }, ''); }
function back() {
  // An open dialog closes first (Esc, B on a gamepad, the Back button).
  const open = document.querySelector<HTMLDialogElement>('.cdb dialog[open]');
  if (open) { open.close(); return; }
  if (page.value.page !== 'list') window.history.back();
}
const onPop = (e: PopStateEvent) => { page.value = (e.state?.cdb as Page | undefined) ?? { page: 'list' }; };
const onKey = (e: KeyboardEvent) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
  if (e.key === 'Escape' && !typing) back();
};
onMounted(() => {
  window.history.replaceState({ cdb: plain(page.value) }, '');
  window.addEventListener('popstate', onPop);
  window.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => { window.removeEventListener('popstate', onPop); window.removeEventListener('keydown', onKey); });
// A controller paused for a capture moves the focus again once the capture is left.
watch(() => page.value.page, (p) => { if (p !== 'capture') nav.paused.clear(); });

const why = (e: unknown) => (e instanceof ApiError
  ? e.code === 'forbidden' ? tr.forbidden : e.code === 'no_server' ? tr.noServer : `${tr.failed} ${e.message}`
  : `${tr.failed} ${String(e)}`);

async function load() {
  try { db.value = await api.all(); problem.value = ''; } catch (e) { problem.value = why(e); }
}
async function run(task: () => Promise<unknown>, done?: string) {
  busy.value = true;
  notice.value = '';
  try {
    await task();
    await load();
    if (done) notice.value = done;
  } catch (e) { notice.value = why(e); } finally { busy.value = false; }
}

const save = (kind: RecordKind, record: AnyRecord) => run(() => api.put(kind, record), tr.saved);
const saveMany = (list: [RecordKind, AnyRecord][]) => run(async () => { for (const [k, r] of list) await api.put(k, r); }, tr.saved);
const remove = (kind: RecordKind, id: string) => run(() => api.remove(kind, id), tr.removed);
const loadSeed = () => run(async () => { const r = await api.seed(); notice.value = tr.seedLoaded(r.written, r.kept); });
const loadSeen = async () => { try { seen.value = await api.seen(); } catch (e) { notice.value = why(e); } };

onMounted(load);

const modelsSorted = computed(() => [...(db.value?.models ?? [])].sort((a, b) => a.name.localeCompare(b.name)));
const countOf = (id: string) => {
  const d = db.value!;
  const conns = d.connections.filter((c) => c.modelId === id).map((c) => c.id);
  const layouts = d.layouts.filter((l) => conns.includes(l.connectionId));
  return { connections: conns.length, layouts: layouts.length, shipped: layouts.filter((l) => l.status === 'shipped').length };
};

/** The best known layout for a connected controller, in this browser. */
const matchOf = (p: LivePad) => (db.value ? bestLayout(db.value, p, sys) : null);

// A new controller from a connected one: its name, type and how it is connected.
const adding = ref<number | null>(null);
const draft = reactive({ name: '', type: 'gamepad' as ControllerType });
function startAdd(p: LivePad) {
  adding.value = p.index;
  draft.name = p.info.name ?? p.id.slice(0, 60);
  draft.type = p.info.type ?? 'gamepad';
}
async function addFromPad(p: LivePad, kind: ConnectionKind, via: string | undefined) {
  const src = appSource(`connected: ${p.id.slice(0, 120)}`);
  const model = newModel(draft.name.trim() || p.key, draft.type, p.info.vendor ?? undefined, src);
  const conn = newConnection(model.id, kind, via, ownerSource());
  const layout = newLayout(conn.id, matchHere(p, sys), layoutIdHere(conn.id, sys), src);
  await saveMany([['model', model], ['connection', conn], ['layout', layout]]);
  adding.value = null;
  go({ page: 'capture', layoutId: layout.id, pad: p.index });
}
/** A known model connected another way, or in another browser: a new layout for it here,
 *  then the capture screen (or, from an input's dialog, stay to map into it). */
async function newLayoutHere(p: LivePad, connectionId: string, stay = false) {
  const layout = newLayout(connectionId, matchHere(p, sys), layoutIdHere(connectionId, sys), appSource(`connected: ${p.id.slice(0, 120)}`));
  if (!db.value?.layouts.some((l) => l.id === layout.id)) await save('layout', layout);
  if (!stay) go({ page: 'capture', layoutId: layout.id, pad: p.index });
}

// A new controller by hand.
const manual = reactive({ name: '', type: 'gamepad' as ControllerType });
async function addManual() {
  if (!manual.name.trim()) return;
  const model = newModel(manual.name.trim(), manual.type, undefined, ownerSource());
  await save('model', model);
  manual.name = '';
  go({ page: 'model', id: model.id });
}

// From telemetry: a controller players connected that has no entry yet.
const fromSeen = ref<string | null>(null);
async function addFromSeen(row: Seen, kind: ConnectionKind, via: string | undefined) {
  const { model, connection, inputs, layout } = fromTelemetry(row, kind, via);
  await saveMany([['model', model], ['connection', connection], ...inputs.map((i) => ['input', i] as [RecordKind, AnyRecord]), ['layout', layout]]);
  fromSeen.value = null;
  await loadSeen();
  go({ page: 'model', id: model.id });
}

const capturePad = computed(() => (page.value.page === 'capture' ? pads.value.find((p) => p.index === (page.value as { pad: number }).pad) : undefined));
const captureLayout = computed(() => (page.value.page === 'capture' ? db.value?.layouts.find((l) => l.id === (page.value as { layoutId: string }).layoutId) : undefined));
</script>

<template>
  <main class="cdb">
    <header>
      <button v-if="page.page !== 'list'" type="button" :title="tr.tips.back" @click="back">← {{ tr.back }}</button>
      <h1>{{ tr.title }}</h1>
      <span class="muted">{{ tr.here(describeSystem(sys)) }}</span>
    </header>
    <p v-if="problem" class="problem">{{ problem }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>

    <template v-if="db && page.page === 'list'">
      <nav class="row">
        <button type="button" :disabled="busy" :title="tr.tips.loadSeed" @click="loadSeed">{{ tr.loadSeed }}</button>
        <button type="button" :title="tr.tips.seen" @click="go({ page: 'seen' }); loadSeen()">{{ tr.seenTitle }}</button>
        <button type="button" :title="tr.tips.issues" @click="go({ page: 'issues' })">{{ tr.issuesTitle(db.issues.length) }}</button>
        <button type="button" :disabled="busy" :title="tr.tips.reload" @click="load">{{ tr.reload }}</button>
      </nav>
      <p class="muted">{{ tr.seedHelp }}</p>

      <section>
        <h2>{{ tr.connected }}</h2>
        <p v-if="!pads.length" class="muted">{{ tr.noneConnected }}</p>
        <div v-for="p in pads" :key="p.index" class="card">
          <div><strong>{{ p.info.name ?? p.id }}</strong> <code>{{ p.key }}</code></div>
          <div class="muted">{{ tr.counts(p.standard, p.axes, p.buttons) }}</div>
          <template v-if="matchOf(p)">
            <div>{{ tr.matches(matchOf(p)!.model.name, tr.quality[matchOf(p)!.quality], tr.status[matchOf(p)!.layout.status]) }}</div>
            <div class="row">
              <button type="button" :title="tr.tips.open" @click="go({ page: 'model', id: matchOf(p)!.model.id })">{{ tr.open }}</button>
              <button type="button" :title="tr.tips.capture" @click="go({ page: 'capture', layoutId: matchOf(p)!.layout.id, pad: p.index })">{{ tr.capture }}</button>
              <button v-if="matchOf(p)!.quality !== 'exact'" type="button" :title="tr.tips.layoutHere" @click="newLayoutHere(p, matchOf(p)!.layout.connectionId)">{{ tr.layoutHere }}</button>
            </div>
          </template>
          <template v-else>
            <div>{{ tr.unknown }}</div>
            <button v-if="adding !== p.index" type="button" :title="tr.tips.addThis" @click="startAdd(p)">{{ tr.addThis }}</button>
            <div v-else class="form">
              <label>{{ tr.name }} <input v-model="draft.name" maxlength="200"></label>
              <label>{{ tr.type }}
                <select v-model="draft.type"><option v-for="ty in CONTROLLER_TYPES" :key="ty" :value="ty">{{ t.controllerTypes[ty] }}</option></select>
              </label>
              <ConnectionPicker :label="tr.addAndCapture" @pick="(k, v) => addFromPad(p, k, v)" @cancel="adding = null" />
            </div>
          </template>
        </div>
      </section>

      <XrSeenCard :db="db" :busy="busy" @save-many="saveMany" />

      <section>
        <h2>{{ tr.known(db.models.length) }}</h2>
        <p v-if="!db.models.length" class="muted">{{ tr.empty }}</p>
        <table v-else>
          <thead><tr><th>{{ tr.name }}</th><th>{{ tr.type }}</th><th>{{ tr.statusLabel }}</th><th>{{ tr.layoutsCol }}</th><th /></tr></thead>
          <tbody>
            <tr v-for="m in modelsSorted" :key="m.id">
              <td>{{ m.name }} <span class="muted">{{ m.maker }}</span></td>
              <td>{{ t.controllerTypes[m.type] }}</td>
              <td><span :class="['status', m.status]" :title="tr.tips.status">{{ tr.status[m.status] }}</span></td>
              <td>{{ tr.layoutCount(countOf(m.id).connections, countOf(m.id).layouts, countOf(m.id).shipped) }}</td>
              <td><button type="button" :title="tr.tips.open" @click="go({ page: 'model', id: m.id })">{{ tr.open }}</button></td>
            </tr>
          </tbody>
        </table>
        <div class="form row">
          <label>{{ tr.newByHand }} <input v-model="manual.name" maxlength="200" :placeholder="tr.name"></label>
          <select v-model="manual.type" :aria-label="tr.type"><option v-for="ty in CONTROLLER_TYPES" :key="ty" :value="ty">{{ t.controllerTypes[ty] }}</option></select>
          <button type="button" :disabled="!manual.name.trim() || busy" :title="tr.tips.addByHand" @click="addManual">{{ tr.add }}</button>
        </div>
      </section>
    </template>

    <ModelPage
      v-else-if="db && page.page === 'model'"
      :db="db" :model-id="page.id" :pads="pads" :values="values" :sys="sys" :busy="busy"
      @save="save" @save-many="saveMany" @remove="(k: RecordKind, id: string) => { remove(k, id); if (k === 'model') back(); }"
      @capture="(layoutId: string, pad: number) => go({ page: 'capture', layoutId, pad })"
      @pause="(on: boolean, pad: number) => (on ? nav.paused.add(pad) : nav.paused.delete(pad))"
      @layout-here="(p: LivePad, connectionId: string) => newLayoutHere(p, connectionId, true)"
      @image="(blob: Blob | null, id: string) => run(() => (blob ? api.putImage(id, blob) : api.removeImage(id)), tr.saved)"
    />

    <template v-else-if="db && page.page === 'capture'">
      <CapturePanel
        v-if="capturePad && captureLayout"
        :db="db" :layout="captureLayout" :pad="capturePad" :values="values" :sys="sys" :busy="busy"
        @pause="(on: boolean) => (on ? nav.paused.add(capturePad!.index) : nav.paused.delete(capturePad!.index))"
        @save-many="saveMany" @done="back"
      />
      <p v-else class="problem">{{ tr.padGone }}</p>
    </template>

    <section v-else-if="db && page.page === 'seen'">
      <h2>{{ tr.seenTitle }}</h2>
      <p class="muted">{{ tr.seenHelp }}</p>
      <p v-if="seen && !seen.length" class="muted">{{ tr.seenNone }}</p>
      <div v-for="row in seen ?? []" :key="row.key" class="card">
        <div><code>{{ row.key }}</code> {{ row.ids.join(' · ') }}</div>
        <div class="muted">{{ tr.installs(row.installs) }} · {{ tr.setups(row.saved.length) }}</div>
        <div v-for="(s, i) in row.saved.slice(0, 5)" :key="i" class="muted small">
          {{ s.browser ?? '?' }} · {{ tr.counts(!!s.standard, s.axes ?? 0, s.buttons ?? 0) }} · {{ Object.keys(s.layout ?? {}).length }} · {{ tr.installs(s.installs) }}
        </div>
        <button v-if="row.modelId" type="button" :title="tr.tips.open" @click="go({ page: 'model', id: row.modelId })">{{ tr.open }}</button>
        <template v-else>
          <button v-if="fromSeen !== row.key" type="button" :title="tr.tips.addThis" @click="fromSeen = row.key">{{ tr.addThis }}</button>
          <ConnectionPicker v-else :label="tr.add" @pick="(k, v) => addFromSeen(row, k, v)" @cancel="fromSeen = null" />
        </template>
      </div>
    </section>

    <IssuesPage v-else-if="db && page.page === 'issues'" :db="db" :sys="sys" :busy="busy" @save="save" @remove="remove" />
  </main>
</template>

<style src="./manager.css"></style>
