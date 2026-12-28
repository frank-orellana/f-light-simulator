<script setup lang="ts">
// The controller manager (docs/CONTROLLER_DB.md), its own dev app (pnpm --filter game-controllers
// dev). Lists the known controllers and the connected ones, and opens a model's page, the
// capture flow, the controllers players connected, the known issues and the VR check.
import { computed, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue';
import { isSharedKey } from '@f-light/core/controllerInfo';
import type { BrowserMapping, ConnectionKind, ControllerDb, KnownInput } from '@f-light/core/controllers/db';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import { anyBrowserMapping, modelOfMapping } from '@f-light/core/controllers/layouts';
import { checkLines, checkSystemOf, questionStates, type CheckKind, type CheckRecord, type ControllerCheck, type OwnerChecks } from '@f-light/core/controllers/checks';
import { bestLayout } from '@f-light/core/controllers/match';
import { systemFromUserAgent } from '@f-light/core/controllers/system';
import type { ControllerType } from '@f-light/core/profile';
import { t } from './i18n';
import { api, ApiError, type Seen } from './api';
import { useLivePads, type LivePad } from './livePads';
import {
  appSource, fromTelemetry, hasMapping, namesOf, newLayout, newMapping, newModel, ownerSource, similarModels, telemetryMapping, whenAny, whenHere, withNames,
} from './records';
import ModelPage from './ModelPage.vue';
import MoreMenu from './MoreMenu.vue';
import Live from '@web/ui/Live.vue';
import { PAD_VALUES } from './padValues';
import CapturePanel from './CapturePanel.vue';
import IssuesPage from './IssuesPage.vue';
import NewControllerDialog from './NewControllerDialog.vue';
import { layoutLike, mergeModels } from '@f-light/core/controllers/merge';
import SeenPage from './SeenPage.vue';
import StatusPill from './StatusPill.vue';
import ToCheckPage from './ToCheckPage.vue';
import ReportsPage from './ReportsPage.vue';
import XrSeenCard from './XrSeenCard.vue';
import { systemText, TYPE_ICON } from './ui';
import {
  blobFromDataUrl, checksToImport, dataUrlFromBlob, downloadPortableFile, entriesToImport, makePortableFile,
  parsePortableFile, withoutImportedImage, type PortableControllerFile,
} from './portable';

type Page = { page: 'list' } | { page: 'model'; id: string; record?: boolean; /** Recording to check this layout. */ check?: string } | { page: 'capture'; mappingId: string; pad: number }
  | { page: 'seen' } | { page: 'check' } | { page: 'issues' } | { page: 'vr' } | { page: 'reports' };
type Tab = 'list' | 'check' | 'seen' | 'issues' | 'vr' | 'reports';

const tr = t.controllerDb;
const ux = tr.ux;
const sys = systemFromUserAgent(navigator.userAgent, false, navigator.maxTouchPoints);
const db = ref<ControllerDb | null>(null);
const seen = ref<Seen[] | null>(null);
/** The controllers built into the game, to say what is not in it yet. */
const game = ref<ControllerDb | null>(null);
/** What the owner checked; null: the server is from before it. */
const own = ref<OwnerChecks | null>(null);
/** This system on the "To check" list; a Quest's browser is where its VR check is opened from. */
const checkHere = checkSystemOf(sys.platform === 'quest-browser' ? { ...sys, platform: 'webxr' } : sys);
const toCheck = computed(() => (!db.value || !own.value ? 0 : checkLines(db.value, own.value).filter((l) => l.system === checkHere && !l.done).length
  + questionStates(db.value, own.value).filter((q) => !q.answer && (!q.question.system || q.question.system === checkHere)).length));
const problem = ref('');
const busy = ref(false);
/** A short message in the corner that goes away by itself; a failure stays until closed. */
const notice = ref<{ text: string; bad: boolean } | null>(null);
let noticeTimer = 0;
function tell(text: string, bad = false) {
  notice.value = { text, bad };
  clearTimeout(noticeTimer);
  if (!bad) noticeTimer = window.setTimeout(() => { notice.value = null; }, 3500);
}
const page = ref<Page>({ page: 'list' });

const nav = reactive({ paused: new Set<number>(), shown: null as number | null, back });
const { pads, values } = useLivePads(nav);
provide(PAD_VALUES, values);

// Pages are browser history entries, so the browser's back button, Esc, B on a gamepad and
// the Back button all go to the same place.
// History keeps plain copies: a Vue proxy cannot be stored there (DataCloneError).
const plain = (p: Page): Page => ({ ...p });
function go(p: Page) { page.value = p; window.history.pushState({ cdb: plain(p) }, ''); }
function back() {
  // An open dialog closes first (Esc, B on a gamepad, the Back button).
  const open = document.querySelector<HTMLDialogElement>('.cdb dialog[open]');
  if (open) {
    const cancel = new Event('cancel', { cancelable: true });
    open.dispatchEvent(cancel);
    if (!cancel.defaultPrevented) open.close();
    return;
  }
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
watch(() => page.value.page, (p) => { if (p !== 'capture') nav.paused.clear(); if (p !== 'model') nav.shown = null; });

const why = (e: unknown) => (e instanceof ApiError
  ? e.code === 'forbidden' ? tr.forbidden : e.code === 'no_server' ? tr.noServer : `${tr.failed} ${e.message}`
  : `${tr.failed} ${String(e)}`);

async function load() {
  try {
    [db.value, own.value] = await Promise.all([api.all(), api.checks().catch((e: unknown) => { if (e instanceof ApiError && e.status === 404) return null; throw e; })]);
    problem.value = '';
  } catch (e) { problem.value = why(e); }
  api.game().then((v) => { game.value = v; }, () => { game.value = null; }); // a build has no such file
  // Setups saved in the game, for the controller page's suggestions; quietly, as they are extra.
  api.seen().then((v) => { seen.value = v; }, () => {});
}
async function run(task: () => Promise<unknown>, done?: string) {
  busy.value = true;
  try {
    await task();
    await load();
    if (done) tell(done);
  } catch (e) { tell(why(e), true); } finally { busy.value = false; }
}

const save = (kind: RecordKind, record: AnyRecord) => run(() => api.put(kind, record), tr.saved);
const saveMany = (list: [RecordKind, AnyRecord][]) => run(async () => { for (const [k, r] of list) await api.put(k, r); }, tr.saved);
const putCheck = (kind: CheckKind, record: CheckRecord) => run(() => api.putCheck(kind, record), tr.saved);
const dropCheck = (kind: CheckKind, id: string) => run(() => api.removeCheck(kind, id), tr.saved);
/** A check, after the mapping it corrected, if any; then back to the list it came from. */
const saveCheck = (check: ControllerCheck, mapping: BrowserMapping | null, sticks: KnownInput[]) => run(async () => {
  for (const s of sticks) await api.put('input', s);
  if (mapping) await api.put('mapping', mapping);
  await api.putCheck('check', check);
  if (page.value.page === 'model') back();
}, tr.checks.saved);
/** Records saved, and their controller put into the game's own files as it is now. */
const toGame = (modelId: string, list: [RecordKind, AnyRecord][]) => run(async () => {
  for (const [k, r] of list) await api.put(k, r);
  await api.toGame(modelId);
}, tr.inGameFiles);
const remove = (kind: RecordKind, id: string) => run(() => api.remove(kind, id), tr.removed);
/** Every input of a controller, one by one: each takes its channels out of the mappings. */
const removeInputs = (ids: string[]) => run(async () => { for (const id of ids) await api.remove('input', id); }, tr.removed);
/** Mappings saved, and others gone for them: those go last, so nothing is lost if this stops half way. */
const replaceMappings = (list: BrowserMapping[], gone: string[]) => run(async () => { for (const m of list) await api.put('mapping', m); for (const id of gone) await api.remove('mapping', id); }, tr.saved);
/** Moves everything of one controller into another, then removes it. It goes last, so nothing
 *  is lost if a write fails on the way. */
const merge = (from: string, into: string, inputs: Record<string, string | null>, mappingsFrom?: string) => run(async () => {
  const d = db.value!;
  const of = (id: string) => d.models.find((m) => m.id === id);
  for (const e of mergeModels(d, from, into, inputs, mappingsFrom ? { mapping: mappingsFrom, note: ownerSource(`copied mappings from ${mappingsFrom}`) } : undefined)) await api.put(e.kind, e.value);
  if (of(from)?.image && !of(into)?.image) await api.putImage(into, await api.getImage(from));
  await api.remove('model', from);
  page.value = { page: 'model', id: into };
  window.history.replaceState({ cdb: plain(page.value) }, '');
}, ux.merge.done);
const loadSeed = () => run(async () => { const r = await api.seed(); tell(tr.seedLoaded(r.written, r.kept)); });
/** One controller's looked-up data, from its page. */
const loadSeedOf = (modelId: string) => run(async () => {
  const r = await api.seed(modelId);
  tell(r.written || r.kept ? tr.seedLoaded(r.written, r.kept) : tr.seedNoneFor);
});
const loadSeen = async () => { try { seen.value = await api.seen(); } catch (e) { tell(why(e), true); } };

onMounted(load);

const portableInput = ref<HTMLInputElement>();
async function exportController(modelId: string) {
  if (!db.value) return;
  const model = db.value.models.find((m) => m.id === modelId);
  if (!model) return;
  try {
    const images: PortableControllerFile['images'] = {};
    if (model.image) images[model.id] = { mime: model.image.mime, dataUrl: await dataUrlFromBlob(await api.getImage(model.id)) };
    downloadPortableFile(makePortableFile(db.value, 'controller', model.id, images), model.name);
  } catch (e) { tell(why(e), true); }
}
async function exportDatabase() {
  if (!db.value) return;
  try {
    const images: PortableControllerFile['images'] = {};
    for (const model of db.value.models) {
      if (model.image) images[model.id] = { mime: model.image.mime, dataUrl: await dataUrlFromBlob(await api.getImage(model.id)) };
    }
    downloadPortableFile(makePortableFile(db.value, 'database', undefined, images, own.value ?? undefined), 'f-light-controller-database');
  } catch (e) { tell(why(e), true); }
}
async function importPortable(text: string, expectedScope?: PortableControllerFile['scope'], expectedModelId?: string) {
  let file: PortableControllerFile;
  try {
    file = parsePortableFile(text);
    if (expectedScope && file.scope !== expectedScope) throw new Error(tr.portableWrongScope);
    if (expectedModelId && file.db.models[0]?.id !== expectedModelId) throw new Error(tr.portableWrongController);
  } catch (e) {
    tell(`${tr.portableImportFailed} ${String(e)}`, true);
    return;
  }
  if (!db.value) return;
  const { entries, skipped } = entriesToImport(file, db.value);
  const checks = checksToImport(file, own.value);
  const newModelIds = new Set(entries.filter((entry) => entry.kind === 'model').map((entry) => entry.value.id));
  busy.value = true;
  try {
    for (const entry of entries) {
      const importedModel = entry.kind === 'model' ? file.db.models.find((m) => m.id === entry.value.id) : undefined;
      const value = importedModel && file.images[importedModel.id] ? withoutImportedImage(importedModel) : entry.value;
      await api.put(entry.kind, value);
    }
    for (const [id, image] of Object.entries(file.images)) {
      if (newModelIds.has(id)) await api.putImage(id, await blobFromDataUrl(image.dataUrl));
    }
    for (const { kind, value } of checks) await api.putCheck(kind, value);
    await load();
    tell(tr.portableImported(entries.length + checks.length, skipped));
  } catch (e) {
    await load();
    tell(`${tr.portablePartial} ${why(e)}`, true);
  } finally { busy.value = false; }
}
async function importDatabaseFile(e: Event) {
  const el = e.target as HTMLInputElement;
  const file = el.files?.[0];
  el.value = '';
  if (!file) return;
  try { await importPortable(await file.text()); } catch (error) { tell(`${tr.portableImportFailed} ${String(error)}`, true); }
}

const modelsSorted = computed(() => [...(db.value?.models ?? [])].sort((a, b) => a.name.localeCompare(b.name)));
const countOf = (id: string) => {
  const d = db.value!;
  const layouts = d.layouts.filter((l) => l.modelId === id).map((l) => l.id);
  const mappings = d.mappings.filter((m) => layouts.includes(m.layoutId));
  return { layouts: layouts.length, mappings: mappings.length, shipped: mappings.filter((m) => m.status === 'shipped').length };
};

/** The best known mapping for a connected controller, in this browser. */
const matchOf = (p: LivePad) => (db.value ? bestLayout(db.value, p, sys) : null);

// Adding a controller: from a connected one, by hand, or from the telemetry, in a dialog.
type Adding = { from: 'pad'; pad: LivePad } | { from: 'hand' } | { from: 'seen'; row: Seen };
const adding = ref<Adding | null>(null);
/** The connected or seen device being added, as the ids it gives itself. */
const addingIds = computed(() => (adding.value?.from === 'pad' ? [adding.value.pad.id] : adding.value?.from === 'seen' ? adding.value.row.ids : []));
/** An id many controllers share names none of them: it is not offered as one already known. */
const addingShared = computed(() => (adding.value?.from === 'pad' ? isSharedKey(adding.value.pad.key) : adding.value?.from === 'seen' && isSharedKey(adding.value.row.key)));
async function addDone(v: { name: string; type: ControllerType; kind: ConnectionKind; via?: string; modelId?: string }) {
  const a = adding.value;
  if (!a) return;
  if (v.modelId && a.from !== 'hand') {
    // One already known, under another name: its layout of that kind goes by this one too, with a mapping
    // to start from when none of its own reads it.
    const d = db.value!;
    const names = namesOf(a.from === 'seen' ? a.row : a.pad);
    const known = layoutLike(d, v.modelId, v.kind, v.via);
    const layout = known ? withNames(known, names) ?? known : newLayout(v.modelId, v.kind, v.via, names, ownerSource());
    const list: [RecordKind, AnyRecord][] = [['layout', layout]];
    if (a.from === 'seen') {
      const mapping = telemetryMapping(d, layout, a.row);
      if (mapping) list.push(['mapping', mapping]);
    } else {
      const now = { ...d, layouts: [...d.layouts.filter((l) => l.id !== layout.id), layout] };
      if (bestLayout(now, a.pad, sys)?.quality !== 'exact') {
        const when = anyBrowserMapping(d, layout.id) ? whenHere(a.pad, sys) : whenAny(a.pad);
        list.push(['mapping', newMapping(d, layout.id, when, appSource(`connected: ${a.pad.id.slice(0, 120)}`))]);
      }
    }
    await saveMany(list);
    if (a.from === 'seen') await loadSeen();
    go({ page: 'model', id: v.modelId });
    return;
  }
  if (a.from === 'pad') {
    const p = a.pad;
    const src = appSource(`connected: ${p.id.slice(0, 120)}`);
    const model = newModel(v.name || p.key, v.type, p.info.vendor ?? undefined, src);
    const layout = newLayout(model.id, v.kind, v.via, namesOf(p), src);
    await saveMany([['model', model], ['layout', layout], ['mapping', newMapping(db.value!, layout.id, whenAny(p), src)]]);
    go({ page: 'model', id: model.id, record: true });
  } else if (a.from === 'hand') {
    const model = newModel(v.name, v.type, undefined, ownerSource());
    await save('model', model);
    go({ page: 'model', id: model.id });
  } else {
    const { model, layout, inputs, mapping } = fromTelemetry(a.row, v.kind, v.via);
    await saveMany([['model', model], ['layout', layout], ...inputs.map((i) => ['input', i] as [RecordKind, AnyRecord]), ['mapping', mapping]]);
    await loadSeen();
    go({ page: 'model', id: model.id });
  }
}
/** Capturing into a mapping; one not made yet is made first. */
async function capture(mapping: BrowserMapping, pad: number) {
  if (!db.value?.mappings.some((m) => m.id === mapping.id)) await save('mapping', mapping);
  if (db.value?.mappings.some((m) => m.id === mapping.id)) go({ page: 'capture', mappingId: mapping.id, pad });
}

// The library: search, and which models a connected controller belongs to.
const query = ref('');
const shownModels = computed(() => {
  const q = query.value.trim().toLowerCase();
  return modelsSorted.value.filter((m) => !q || `${m.name} ${m.maker ?? ''} ${t.controllerTypes[m.type]}`.toLowerCase().includes(q));
});
const liveModels = computed(() => new Set(pads.value.map((p) => matchOf(p)?.model.id).filter(Boolean)));

// Which channels of a connected controller are away from where they started, for its card.
const startOf = new Map<number, number[]>();
const activity = (p: LivePad) => {
  const v = values.value.get(p.index) ?? [];
  if (!startOf.has(p.index) && v.length) startOf.set(p.index, [...v]);
  const s = startOf.get(p.index) ?? v;
  return v.slice(0, 24).map((x, i) => Math.abs(x - (s[i] ?? x)) > 0.25);
};

const tab = computed<Tab>(() => (page.value.page === 'model' || page.value.page === 'capture' ? 'list' : page.value.page));
function openTab(to: Tab) {
  if (to === 'seen') loadSeen().catch(console.error);
  if (tab.value === to && page.value.page === to) return;
  go({ page: to } as Page);
}
const crumbModel = computed(() => {
  const p = page.value;
  if (!db.value) return null;
  if (p.page === 'model') return db.value.models.find((m) => m.id === p.id) ?? null;
  if (p.page === 'capture') {
    const m = db.value.mappings.find((x) => x.id === p.mappingId);
    return (m && modelOfMapping(db.value, m)) ?? null;
  }
  return null;
});

const capturePad = computed(() => (page.value.page === 'capture' ? pads.value.find((p) => p.index === (page.value as { pad: number }).pad) : undefined));
const captureMapping = computed(() => (page.value.page === 'capture' ? db.value?.mappings.find((m) => m.id === (page.value as { mappingId: string }).mappingId) : undefined));
</script>

<template>
  <main class="cdb">
    <header class="bar">
      <div class="bar-in">
        <button type="button" class="brand" :title="tr.tips.home" @click="openTab('list')"><span class="logo">🎛️</span>{{ tr.title }}</button>
        <nav class="tabs" :aria-label="ux.sections">
          <button type="button" :class="{ on: tab === 'list' }" :title="tr.tips.home" @click="openTab('list')">{{ ux.tabControllers }}<span v-if="db" class="count">{{ db.models.length }}</span></button>
          <button type="button" :class="{ on: tab === 'check' }" :title="tr.checks.tabTip" @click="openTab('check')">{{ tr.checks.tab }}<span v-if="own" class="count">{{ toCheck }}</span></button>
          <button type="button" :class="{ on: tab === 'seen' }" :title="tr.tips.seen" @click="openTab('seen')">{{ tr.seenTitle }}</button>
          <button type="button" :class="{ on: tab === 'issues' }" :title="tr.tips.issues" @click="openTab('issues')">{{ ux.tabIssues }}<span v-if="db" class="count">{{ db.issues.length }}</span></button>
          <button type="button" :class="{ on: tab === 'vr' }" :title="tr.tips.vrTab" @click="openTab('vr')">{{ ux.tabVr }}</button>
          <button type="button" :class="{ on: tab === 'reports' }" :title="tr.tips.reports" @click="openTab('reports')">{{ tr.reports }}</button>
        </nav>
        <div class="sys">
          <span :title="tr.tips.system">{{ tr.here(systemText(sys)) }}</span>
          <button type="button" class="icon" :disabled="busy" :title="tr.tips.reload" :aria-label="tr.reload" @click="load">↻</button>
        </div>
      </div>
    </header>

    <div class="page">
      <nav v-if="page.page === 'model' || page.page === 'capture'" class="crumbs" :aria-label="ux.where">
        <button type="button" :title="tr.tips.back" @click="back">← {{ tr.back }}</button>
        <span class="sep">·</span>
        <button type="button" :title="tr.tips.home" @click="openTab('list')">{{ ux.tabControllers }}</button>
        <template v-if="crumbModel">
          <span class="sep">/</span>
          <button v-if="page.page === 'capture'" type="button" :title="tr.tips.back" @click="back">{{ crumbModel.name }}</button>
          <span v-else>{{ crumbModel.name }}</span>
        </template>
        <template v-if="page.page === 'capture'"><span class="sep">/</span><span>{{ tr.capture }}</span></template>
      </nav>

      <ReportsPage v-if="page.page === 'reports'" />
      <p v-else-if="problem" class="callout bad" role="alert">{{ problem }}</p>

      <template v-if="db && page.page === 'list'">
        <div class="page-head">
          <div>
            <h1>{{ ux.tabControllers }}</h1>
            <p class="lede">{{ ux.homeLede }}</p>
          </div>
          <MoreMenu>
            <button type="button" :disabled="busy" :title="tr.tips.portableExportDatabase" @click="exportDatabase">{{ ux.exportDatabase }}</button>
            <button type="button" :disabled="busy" :title="tr.tips.portableImport" @click="portableInput?.click()">{{ ux.importDatabase }}</button>
            <button type="button" :disabled="busy" :title="tr.tips.loadSeed + ' ' + tr.seedHelp" @click="loadSeed">{{ tr.loadSeed }}</button>
          </MoreMenu>
          <input ref="portableInput" type="file" accept=".json,application/json" hidden @change="importDatabaseFile">
        </div>

        <section class="section">
          <div class="spread">
            <h2>{{ tr.connected }} <span v-if="pads.length" class="pill live" :title="ux.connectedCountTip">{{ pads.length }}</span></h2>
          </div>
          <div v-if="!pads.length" class="empty">
            <span class="big">🔌</span>
            <strong>{{ ux.noPadsTitle }}</strong>
            <span class="small">{{ ux.noPadsHelp }}</span>
          </div>
          <div v-else class="grid">
            <div v-for="p in pads" :key="p.index" class="card pad-card">
              <div class="row">
                <span class="type-icon">{{ TYPE_ICON[matchOf(p)?.model.type ?? p.info.type ?? 'gamepad'] }}</span>
                <div class="grow" style="min-width: 0">
                  <div class="title">{{ matchOf(p)?.model.name ?? p.info.name ?? p.id }}</div>
                  <div class="key" :title="p.id">{{ p.key }} · {{ tr.countsShort(p.axes, p.buttons) }}</div>
                </div>
              </div>
              <div class="activity" :title="tr.tips.activity" aria-hidden="true"><Live><i v-for="(on, i) in activity(p)" :key="i" :class="{ on }" /></Live></div>
              <template v-if="matchOf(p)">
                <div class="row">
                  <span :class="['pill', matchOf(p)!.quality]" :title="tr.tips.quality">{{ tr.quality[matchOf(p)!.quality] }}</span>
                  <StatusPill :status="matchOf(p)!.mapping.status" :sources="matchOf(p)!.mapping.sources" />
                </div>
                <p v-if="matchOf(p)!.quality !== 'exact'" class="small muted">{{ ux.closeHelp }}</p>
                <div class="row foot">
                  <button type="button" :class="{ primary: matchOf(p)!.quality !== 'exact' }" :disabled="busy" :title="ux.record.tip" @click="go({ page: 'model', id: matchOf(p)!.model.id, record: true })">● {{ ux.record.open }}</button>
                  <button type="button" :class="{ primary: matchOf(p)!.quality === 'exact' }" :title="tr.tips.open" @click="go({ page: 'model', id: matchOf(p)!.model.id })">{{ tr.open }}</button>
                </div>
              </template>
              <template v-else>
                <div class="row"><span class="pill unknown" :title="ux.notInDbTip">{{ ux.notInDb }}</span></div>
                <div class="row foot">
                  <button type="button" class="primary" :title="tr.tips.addThis" @click="adding = { from: 'pad', pad: p }">{{ ux.addController }}</button>
                </div>
              </template>
            </div>
          </div>
        </section>

        <section class="section">
          <div class="spread">
            <h2>{{ tr.known(db.models.length) }}</h2>
            <input v-if="db.models.length" v-model="query" type="search" class="search" :placeholder="ux.search" :aria-label="ux.search">
          </div>
          <div v-if="!db.models.length" class="empty">
            <span class="big">📚</span>
            <span>{{ tr.empty }}</span>
            <div class="row"><button type="button" class="primary" :disabled="busy" :title="tr.tips.loadSeed" @click="loadSeed">{{ tr.loadSeed }}</button></div>
          </div>
          <div v-else class="grid">
            <button v-for="m in shownModels" :key="m.id" type="button" class="card" :title="tr.tips.open" @click="go({ page: 'model', id: m.id })">
              <div class="row">
                <span class="type-icon">{{ TYPE_ICON[m.type] }}</span>
                <div class="grow" style="min-width: 0">
                  <div class="title">{{ m.name }}</div>
                  <div class="small muted">{{ [m.maker, t.controllerTypes[m.type]].filter(Boolean).join(' · ') }}</div>
                </div>
              </div>
              <div class="row">
                <StatusPill :status="m.status" :sources="m.sources" />
                <span v-if="liveModels.has(m.id)" class="pill live" :title="ux.modelConnectedTip">{{ ux.connectedPill }}</span>
              </div>
              <div class="small muted foot">{{ tr.layoutCount(countOf(m.id).layouts, countOf(m.id).mappings, countOf(m.id).shipped) }}</div>
            </button>
            <button type="button" class="card new" :title="tr.tips.addByHand" @click="adding = { from: 'hand' }">
              <span class="big">＋</span><span>{{ tr.newByHand }}</span>
            </button>
          </div>
        </section>
      </template>

      <ModelPage
        v-else-if="db && page.page === 'model'"
        :db="db" :model-id="page.id" :pads="pads" :sys="sys" :busy="busy" :seen="seen" :game="game" :record="page.record" :own="own" :check="page.check" :check-here="checkHere"
        @save-check="saveCheck" @put-check="putCheck"
        @save="save" @save-many="saveMany" @load-seed="loadSeedOf" @remove="(k: RecordKind, id: string) => { remove(k, id); if (k === 'model') back(); }"
        @remove-inputs="removeInputs"
        @capture="capture"
        @pause="(on: boolean, pad: number) => (on ? nav.paused.add(pad) : nav.paused.delete(pad))"
        @live="(pad: number | null) => (nav.shown = pad)"
        @replace-mappings="replaceMappings"
        @to-game="toGame"
        @merge="(into: string, inputs: Record<string, string | null>, mappingsFrom?: string) => merge((page as { id: string }).id, into, inputs, mappingsFrom)"
        @image="(blob: Blob | null, id: string) => run(() => (blob ? api.putImage(id, blob) : api.removeImage(id)), tr.saved)"
        @export-portable="(id: string) => exportController(id)"
        @import-portable="(text: string, id: string) => importPortable(text, 'controller', id)"
      />

      <template v-else-if="db && page.page === 'capture'">
        <CapturePanel
          v-if="capturePad && captureMapping"
          :db="db" :mapping="captureMapping" :pad="capturePad" :sys="sys" :busy="busy"
          @pause="(on: boolean) => (on ? nav.paused.add(capturePad!.index) : nav.paused.delete(capturePad!.index))"
          @save-many="saveMany" @done="back"
        />
        <div v-else class="empty"><span class="big">🔌</span><span>{{ tr.padGone }}</span><button type="button" :title="tr.tips.back" @click="back">← {{ tr.back }}</button></div>
      </template>

      <ToCheckPage
        v-else-if="db && page.page === 'check'" :db="db" :own="own" :here="checkHere" :pads="pads" :sys="sys" :busy="busy"
        @check="(id: string, layout: string) => go({ page: 'model', id, record: true, check: layout })" @open="(id: string) => go({ page: 'model', id })" @vr="openTab('vr')"
        @put="putCheck" @drop="dropCheck"
      />

      <SeenPage
        v-else-if="db && page.page === 'seen'" :db="db" :rows="seen"
        @open="(id: string) => go({ page: 'model', id })" @add="(row: Seen) => { adding = { from: 'seen', row }; }" @reload="loadSeen"
      />

      <IssuesPage v-else-if="db && page.page === 'issues'" :db="db" :sys="sys" :busy="busy" @save="save" @remove="remove" />

      <XrSeenCard v-else-if="db && page.page === 'vr'" :db="db" :busy="busy" @save-many="saveMany" />

      <p v-if="!db && !problem && page.page !== 'reports'" class="muted">{{ ux.loading }}</p>
    </div>

    <NewControllerDialog
      v-if="adding"
      :title="adding.from === 'hand' ? tr.newByHand : adding.from === 'seen' ? ux.addFromSeenTitle : ux.addPadTitle"
      :subtitle="adding.from === 'pad' ? adding.pad.id : adding.from === 'seen' ? adding.row.key : ux.byHandHelp"
      :submit="adding.from === 'hand' ? tr.add : ux.addAndOpen" :busy="busy"
      :name="adding.from === 'pad' ? adding.pad.info.name ?? adding.pad.id.slice(0, 60) : ''"
      :type="adding.from === 'pad' ? adding.pad.info.type ?? 'gamepad' : 'gamepad'"
      :models="adding.from === 'hand' || addingShared ? undefined : modelsSorted" :similar="db ? similarModels(db, addingIds) : []"
      :note="adding.from === 'seen' && !hasMapping(adding.row) ? ux.noSetups : undefined"
      :ask-name="adding.from !== 'seen'" :ask-connection="adding.from !== 'hand'"
      @done="addDone" @close="adding = null"
    />

    <div v-if="notice" :class="['toast', notice.bad ? 'bad' : 'ok']" role="status">
      <span>{{ notice.text }}</span>
      <button type="button" class="icon" :aria-label="tr.closeDialog" :title="tr.closeDialog" @click="notice = null">✕</button>
    </div>
  </main>
</template>

<style src="./manager.css"></style>
