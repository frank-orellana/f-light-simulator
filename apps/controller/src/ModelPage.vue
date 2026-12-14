<script setup lang="ts">
// One controller: its details and picture, its inputs by the maker's names with their default
// actions, how it connects, how each browser reads it (layouts), and its known issues.
import { computed, reactive, ref, watch } from 'vue';
import {
  FACT_STATUSES, INPUT_KINDS, slug, type ChannelFact, type ControllerDb, type FactStatus, type KnownInput, type KnownLayout,
} from '@f-light/core/controllers/db';
import type { AnyRecord, RecordKind } from '@f-light/core/controllers/edit';
import { controllerSvg } from '@f-light/core/controllers/drawing';
import { inputsOf, issuesFor, scoreLayout } from '@f-light/core/controllers/match';
import type { SystemInfo } from '@f-light/core/controllers/system';
import { AUX_NAMES, CONTROL_NAMES, type InputName } from '@f-light/core/input';
import { CONTROLLER_TYPES } from '@f-light/core/profile';
import { t } from '@web/i18n';
import { api, shrinkImage } from './api';
import type { LivePad } from './livePads';
import { newConnection, ownerSource } from './records';
import ConnectionPicker from './ConnectionPicker.vue';

const props = defineProps<{
  db: ControllerDb; modelId: string; pads: LivePad[]; values: Map<number, number[]>; sys: SystemInfo; busy: boolean;
}>();
const emit = defineEmits<{
  save: [kind: RecordKind, record: AnyRecord];
  saveMany: [list: [RecordKind, AnyRecord][]];
  remove: [kind: RecordKind, id: string];
  capture: [layoutId: string, pad: number];
  image: [blob: Blob | null, modelId: string];
}>();
const tr = t.controllerDb;
const ACTIONS: InputName[] = [...CONTROL_NAMES, ...AUX_NAMES];
const actionName = (n: InputName) => ((CONTROL_NAMES as string[]).includes(n) ? t.controls[n as 'roll'] : t.auxControls[n as 'arm']);
/** The statuses the owner can pick by hand; tested comes from the capture, shipped from Ship. */
const HAND: FactStatus[] = ['guessed', 'looked_up'];
const ask = (q: string) => window.confirm(q);

const model = computed(() => props.db.models.find((m) => m.id === props.modelId));
const inputs = computed(() => inputsOf(props.db, props.modelId));
const connections = computed(() => props.db.connections.filter((c) => c.modelId === props.modelId));
const layoutsOf = (connectionId: string) => props.db.layouts.filter((l) => l.connectionId === connectionId);
const issues = computed(() => props.db.issues.filter((i) => i.modelIds.includes(props.modelId)));
const inputLabel = (id: string) => inputs.value.find((i) => i.id === id)?.label ?? id;
const issuesHere = computed(() => new Set(issuesFor(props.db, props.modelId, props.sys).map((i) => i.id)));

// --- The model's details.
const form = reactive({ name: '', maker: '', type: 'gamepad' as typeof CONTROLLER_TYPES[number], notes: '', status: 'guessed' as FactStatus });
watch(model, (m) => { if (m) Object.assign(form, { name: m.name, maker: m.maker ?? '', type: m.type, notes: m.notes ?? '', status: m.status }); }, { immediate: true });
function saveModel() {
  const m = model.value!;
  emit('save', 'model', { ...m, name: form.name.trim() || m.name, maker: form.maker.trim() || undefined, type: form.type,
    notes: form.notes.trim() || undefined, status: form.status });
}
async function pickImage(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) emit('image', await shrinkImage(file), props.modelId);
}

// --- The layouts: one is shown on the drawing (picked, else the one a connected controller
// matches best here, else the first), lit up by a connected controller it applies to.
const allLayouts = computed(() => connections.value.flatMap((c) => layoutsOf(c.id).map((l) => ({ l, c }))));
const padFor = (l: KnownLayout) => props.pads
  .map((p) => ({ p, score: scoreLayout(l, p, props.sys)?.score ?? (p.key === l.match.key ? 1 : 0) }))
  .filter((x) => x.score > 0).sort((a, b) => b.score - a.score)[0]?.p;
const picked = ref<string | null>(null);
const shown = computed(() => {
  const list = allLayouts.value;
  const byPick = list.find((x) => x.l.id === picked.value);
  if (byPick) return byPick.l;
  let best: { l: KnownLayout; score: number } | null = null;
  for (const { l } of list) for (const p of props.pads) {
    const score = scoreLayout(l, p, props.sys)?.score ?? 0;
    if (score && (!best || score > best.score)) best = { l, score };
  }
  return best?.l ?? list[0]?.l ?? null;
});
const live = computed(() => {
  const l = shown.value;
  const pad = l && padFor(l);
  return pad ? { pad, layout: l! } : null;
});
/** A connected controller of this model that no layout of it matches here (another key). */
const strayPad = computed(() => (live.value ? null
  : props.pads.find((p) => allLayouts.value.some(({ l }) => l.match.key === p.key || l.match.ids?.includes(p.id)))));
const layoutLabel = (l: KnownLayout, c: { kind: keyof typeof tr.connectionKinds; via?: string }) => {
  const m = l.match;
  const system = [m.browser, m.os, m.platform && m.platform !== 'web' ? m.platform : ''].filter(Boolean).join(' / ') || tr.anySystem;
  const counts = m.axes === undefined && m.buttons === undefined ? tr.anyCounts : tr.countsShort(m.axes ?? 0, m.buttons ?? 0);
  const conn = tr.connectionKinds[c.kind] + (c.via ? ` (${c.via})` : '');
  return tr.layoutOption(conn, system, counts, tr.status[l.status]) + (padFor(l) ? tr.connectedNow : '');
};

// Each channel's resting value: its recorded rest, else what it read when first seen; and when
// it last changed. An input lights while it is away from rest or still moving.
const firstSeen = new Map<number, number[]>();
const changedAt = new Map<number, number[]>();
const lastValues = new Map<number, number[]>();
const now = ref(0);
watch(() => props.values, (all) => {
  const t0 = performance.now();
  for (const [index, v] of all) {
    if (!firstSeen.has(index)) firstSeen.set(index, [...v]);
    const prev = lastValues.get(index) ?? v;
    const at = changedAt.get(index) ?? v.map(() => 0);
    v.forEach((x, i) => { if (Math.abs(x - (prev[i] ?? x)) > 0.08) at[i] = t0; });
    changedAt.set(index, at);
    lastValues.set(index, [...v]);
  }
  now.value = t0;
});
const movedChannels = computed(() => {
  const out = new Set<number>();
  const pad = live.value?.pad ?? strayPad.value;
  const v = pad && props.values.get(pad.index);
  if (!pad || !v) return out;
  const rest = firstSeen.get(pad.index) ?? v;
  const at = changedAt.get(pad.index) ?? [];
  const channelRest = new Map(live.value?.layout.channels.map((c) => [c.channel, c.rest]) ?? []);
  v.forEach((x, i) => {
    const r = channelRest.get(i) ?? (i >= pad.axes ? 0 : rest[i] ?? 0);
    if (Math.abs(x - r) > 0.3 || now.value - (at[i] ?? 0) < 600) out.add(i);
  });
  return out;
});
const lit = computed(() => {
  const out = new Set<string>();
  for (const c of live.value?.layout.channels ?? []) if (movedChannels.value.has(c.channel)) out.add(c.input);
  return out;
});
/** Raw channels of the connected controller, with what the shown layout maps them to. */
const liveChannels = computed(() => {
  const pad = live.value?.pad ?? strayPad.value;
  const v = pad && props.values.get(pad.index);
  if (!pad || !v) return [];
  const byChannel = new Map<number, string[]>();
  for (const c of live.value?.layout.channels ?? []) byChannel.set(c.channel, [...(byChannel.get(c.channel) ?? []), inputLabel(c.input)]);
  return v.map((x, i) => ({
    i, value: x, name: i >= pad.axes ? t.inputNames.button(i - pad.axes + 1) : t.inputNames.axis(i + 1),
    mapped: byChannel.get(i)?.join(', '), moved: movedChannels.value.has(i),
  }));
});
/** Where an input arrives in the layout shown: "Axis 6", "Button 3", or nothing yet. */
const channelsOf = (id: string) => {
  const l = shown.value;
  if (!l) return '';
  const axes = l.match.axes ?? live.value?.pad.axes ?? Infinity;
  return l.channels.filter((c) => c.input === id).sort((a, b) => a.channel - b.channel)
    .map((c) => (c.channel >= axes ? t.inputNames.button(c.channel - axes + 1) : t.inputNames.axis(c.channel + 1))
      + (c.hat ? ` (${c.hat})` : '') + (c.sign === -1 ? ` (${tr.inverted})` : '')).join(', ');
};
/** Springs back, stays where left, or not set: selfCentring for a stick, momentary otherwise. */
const letGoOf = (i: KnownInput): '' | 'back' | 'stays' => {
  const v = i.kind === 'stick' ? i.selfCentring : i.momentary;
  return v === undefined ? '' : v ? 'back' : 'stays';
};
const letGoText = (v: '' | 'back' | 'stays') => (v === 'back' ? tr.springsBack : v === 'stays' ? tr.staysPut : '');
const everUnmapped = reactive(new Set<number>());
watch(liveChannels, (list) => { for (const c of list) if (c.moved && !c.mapped) everUnmapped.add(c.i); });
watch(shown, () => everUnmapped.clear());
const selected = ref<string>();
const svg = computed(() => (model.value ? controllerSvg(model.value.type, inputs.value, { highlight: lit.value, selected: selected.value }) : ''));
function pickOnDrawing(e: MouseEvent) {
  const id = (e.target as Element).closest('[data-input]')?.getAttribute('data-input');
  if (id) { selected.value = id; document.getElementById(`in-${id}`)?.scrollIntoView({ block: 'center' }); }
}

// --- Inputs.
const editing = ref<string | null>(null);
const inputForm = reactive({ label: '', kind: 'button' as KnownInput['kind'], positions: 0, where: '', x: '', y: '', status: 'guessed' as FactStatus, stick: '', axis: '', letGo: '' as '' | 'back' | 'stays' });
function editInput(i: KnownInput) {
  editing.value = i.id;
  Object.assign(inputForm, { label: i.label, kind: i.kind, positions: i.positions ?? 0, where: i.where ?? '', x: i.at ? String(i.at.x) : '',
    y: i.at ? String(i.at.y) : '', status: i.status, stick: i.stick ?? '', axis: i.axis ?? '', letGo: letGoOf(i) });
}
function saveInput(i: KnownInput) {
  const x = Number(inputForm.x), y = Number(inputForm.y);
  const at = inputForm.x !== '' && inputForm.y !== '' && Number.isFinite(x) && Number.isFinite(y)
    ? { x: Math.min(200, Math.max(0, x)), y: Math.min(120, Math.max(0, y)) } : undefined;
  emit('save', 'input', {
    ...i, label: inputForm.label.trim() || i.label, kind: inputForm.kind, positions: inputForm.kind === 'switch' && inputForm.positions >= 2 ? inputForm.positions : undefined,
    where: inputForm.where.trim() || undefined, at, status: inputForm.status === 'tested' || inputForm.status === 'shipped' ? i.status : inputForm.status,
    stick: (inputForm.stick || undefined) as KnownInput['stick'], axis: (inputForm.axis || undefined) as KnownInput['axis'],
    ...letGoFields(inputForm.kind, inputForm.letGo),
  });
  editing.value = null;
}
function letGoFields(kind: KnownInput['kind'], v: '' | 'back' | 'stays') {
  const value = v === '' ? undefined : v === 'back';
  return kind === 'stick' ? { selfCentring: value, momentary: undefined } : { momentary: value, selfCentring: undefined };
}
function addAction(i: KnownInput, name: string) {
  if (!name || i.actions.some((a) => a.name === name)) return;
  emit('save', 'input', { ...i, actions: [...i.actions, { name: name as InputName, status: 'guessed', sources: [ownerSource()] }] });
}
const dropAction = (i: KnownInput, name: string) => emit('save', 'input', { ...i, actions: i.actions.filter((a) => a.name !== name) });
const newInput = reactive({ label: '', kind: 'button' as KnownInput['kind'] });
function addInput() {
  const label = newInput.label.trim();
  if (!label) return;
  let id = `${props.modelId}/${slug(label)}`;
  while (inputs.value.some((i) => i.id === id)) id += '-2';
  emit('save', 'input', { id, modelId: props.modelId, label, kind: newInput.kind, order: inputs.value.length + 1, actions: [],
    status: 'guessed', sources: [ownerSource()], editedBy: 'owner', updatedAt: 0 });
  newInput.label = '';
}
/** Inputs looked up for another model, copied as a start (renamed and checked after). */
const copyFrom = ref('');
function copyInputs() {
  const from = inputsOf(props.db, copyFrom.value);
  const name = props.db.models.find((m) => m.id === copyFrom.value)?.name ?? copyFrom.value;
  const list: [RecordKind, AnyRecord][] = from.filter((i) => !inputs.value.some((x) => x.label === i.label)).map((i) => ['input', {
    ...i, id: `${props.modelId}/${i.id.slice(i.modelId.length + 1)}`, modelId: props.modelId, status: 'guessed' as const,
    sources: [...i.sources, ownerSource(`copied from ${name}`)], tested: undefined,
    actions: i.actions.map((a) => ({ name: a.name, status: 'guessed' as const, sources: a.sources })),
  }]);
  if (list.length) emit('saveMany', list);
  copyFrom.value = '';
}

// --- Connections and layouts.
const addingConnection = ref(false);
function addConnection(kind: 'usb' | 'bluetooth' | 'other', via?: string) {
  const c = newConnection(props.modelId, kind, via, ownerSource());
  if (!connections.value.some((x) => x.id === c.id)) emit('save', 'connection', c);
  addingConnection.value = false;
}
const unconfirmed = (l: KnownLayout) => l.channels.filter((c) => c.status !== 'tested' && c.status !== 'shipped').length
  + inputs.value.filter((i) => l.channels.some((c) => c.input === i.id)).flatMap((i) => i.actions).filter((a) => a.status !== 'tested' && a.status !== 'shipped').length;
function ship(l: KnownLayout, on: boolean) {
  if (on && unconfirmed(l) && !ask(tr.shipUnconfirmed(unconfirmed(l)))) return;
  emit('save', 'layout', { ...l, status: on ? 'shipped' : 'tested', ...(on || l.tested ? {} : { status: 'guessed' }) });
}
const matchText = (l: KnownLayout) => {
  const m = l.match;
  return [m.key, m.standard === undefined ? '' : m.standard ? tr.standard : tr.notStandard, m.axes === undefined ? '' : tr.axesButtons(m.axes, m.buttons ?? 0),
    m.browser, m.os, m.platform, m.minVersion || m.maxVersion ? `${m.minVersion ?? ''}–${m.maxVersion ?? ''}` : ''].filter(Boolean).join(' · ');
};
const editMatch = ref<string | null>(null);
const matchJson = ref('');
function startMatch(l: KnownLayout) { editMatch.value = l.id; matchJson.value = JSON.stringify(l.match, null, 1); }
function saveMatch(l: KnownLayout) {
  try { emit('save', 'layout', { ...l, match: JSON.parse(matchJson.value) }); editMatch.value = null; } catch { alert(tr.badJson); }
}
const dropChannel = (l: KnownLayout, c: ChannelFact) => emit('save', 'layout', { ...l, channels: l.channels.filter((x) => x !== c) });
const padsFor = (l: KnownLayout) => props.pads.filter((p) => scoreLayout(l, p, props.sys));
const sourceText = (f: { sources: { kind: string; title?: string; url?: string; note?: string; at: string }[] }) =>
  f.sources.map((s) => `${s.title ?? s.note ?? s.url ?? s.kind} (${s.at})`).join('\n');
</script>

<template>
  <div v-if="model" class="model">
    <section class="top">
      <div class="drawing" @click="pickOnDrawing" v-html="svg" />
      <div>
        <img v-if="model.image" class="photo" :src="api.imageUrl(model.id, model.image.updatedAt)" :alt="tr.photoOf(model.name)">
        <div class="row">
          <label class="file" :title="tr.tips.photo">{{ model.image ? tr.replacePhoto : tr.addPhoto }} <input type="file" accept="image/*" @change="pickImage"></label>
          <button v-if="model.image" type="button" @click="emit('image', null, model.id)">{{ tr.removePhoto }}</button>
        </div>
        <p class="muted small">{{ tr.photoHelp }}</p>
        <p v-if="live" class="muted">{{ tr.liveFrom(live.pad.info.name ?? live.pad.id) }}</p>
        <p v-else-if="strayPad" class="problem small">{{ tr.noLayoutForPad(strayPad.info.name ?? strayPad.id) }}</p>
      </div>
    </section>

    <section v-if="allLayouts.length">
      <label class="form" :title="tr.tips.showLayout">{{ tr.shownLayout }}
        <select :value="shown?.id" @change="picked = ($event.target as HTMLSelectElement).value">
          <option v-for="{ l, c } in allLayouts" :key="l.id" :value="l.id">{{ layoutLabel(l, c) }}</option>
        </select>
      </label>
      <template v-if="liveChannels.length">
        <h3>{{ tr.liveChannels((live?.pad ?? strayPad)?.info.name ?? '') }}</h3>
        <div class="raw">
          <span v-for="c in liveChannels" :key="c.i" :class="['ch', { lit: c.moved, unmapped: !c.mapped }]" :title="c.mapped ?? tr.notMapped">
            {{ c.name }} <b>{{ c.value.toFixed(2) }}</b> <span class="muted">{{ c.mapped ?? tr.notMapped }}</span>
          </span>
        </div>
        <p v-if="everUnmapped.size" class="muted small">{{ tr.unmappedNote(everUnmapped.size) }}</p>
      </template>
    </section>

    <section class="form">
      <h2>{{ model.name }} <span :class="['status', model.status]" :title="tr.tips.status">{{ tr.status[model.status] }}</span></h2>
      <label>{{ tr.name }} <input v-model="form.name" maxlength="200"></label>
      <label>{{ tr.maker }} <input v-model="form.maker" maxlength="200"></label>
      <label>{{ tr.type }} <select v-model="form.type"><option v-for="ty in CONTROLLER_TYPES" :key="ty" :value="ty">{{ t.controllerTypes[ty] }}</option></select></label>
      <label>{{ tr.statusLabel }} <select v-model="form.status"><option v-for="s in FACT_STATUSES" :key="s" :value="s" :disabled="!HAND.includes(s) && s !== model.status">{{ tr.status[s] }}</option></select></label>
      <label class="wide">{{ tr.notes }} <textarea v-model="form.notes" rows="3" maxlength="4000" /></label>
      <div class="row">
        <button type="button" :disabled="busy" :title="tr.tips.saveModel" @click="saveModel">{{ tr.save }}</button>
        <button type="button" class="danger" @click="ask(tr.removeModel(model.name)) && emit('remove', 'model', model.id)">{{ tr.remove }}</button>
      </div>
      <p class="muted small" :title="sourceText(model)">{{ tr.sources(model.sources.length) }}</p>
    </section>

    <section>
      <h2>{{ tr.inputs(inputs.length) }}</h2>
      <p class="muted small">{{ tr.mapHelp }}</p>
      <p v-if="model.type === 'radio'" class="muted small">{{ tr.radioChannels }}</p>
      <table>
        <thead><tr><th>{{ tr.input }}</th><th :title="tr.tips.channelCol">{{ tr.channelCol }}</th><th :title="Object.values(tr.kindTips).join('\n')">{{ tr.kind }}</th><th>{{ tr.actions }}</th><th>{{ tr.statusLabel }}</th><th /></tr></thead>
        <tbody>
          <template v-for="i in inputs" :key="i.id">
            <tr :id="`in-${i.id}`" :class="{ lit: lit.has(i.id), sel: selected === i.id }">
              <td><strong>{{ i.label }}</strong> <span class="muted small">{{ i.where }}</span></td>
              <td :title="tr.tips.channelCol"><code v-if="channelsOf(i.id)">{{ channelsOf(i.id) }}</code><span v-else class="muted">{{ tr.notMapped }}</span></td>
              <td :title="tr.kindTips[i.kind]">{{ tr.kinds[i.kind] }}<span v-if="i.positions"> ({{ i.positions }})</span>
                <div v-if="letGoOf(i)" class="muted small" :title="tr.tips.letGo">{{ letGoText(letGoOf(i)) }}</div></td>
              <td>
                <span v-for="a in i.actions" :key="a.name" :class="['chip', a.status]" :title="sourceText(a)">
                  {{ actionName(a.name) }} <button type="button" :aria-label="tr.removeAction(actionName(a.name))" @click="dropAction(i, a.name)">×</button>
                </span>
                <select :aria-label="tr.addAction" :title="tr.tips.addAction" @change="addAction(i, ($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
                  <option value="">{{ tr.addAction }}</option>
                  <option v-for="n in ACTIONS" :key="n" :value="n">{{ actionName(n) }}</option>
                </select>
              </td>
              <td><span :class="['status', i.status]" :title="sourceText(i)">{{ tr.status[i.status] }}</span>
                <div v-if="i.tested" class="muted small">{{ i.tested.browser }} · {{ i.tested.os }} · {{ i.tested.at }}</div></td>
              <td class="row">
                <button type="button" :title="tr.tips.editInput" @click="editing === i.id ? (editing = null) : editInput(i)">{{ tr.edit }}</button>
                <button type="button" class="danger" :title="tr.tips.removeInput" @click="emit('remove', 'input', i.id)">{{ tr.remove }}</button>
              </td>
            </tr>
            <tr v-if="editing === i.id" class="editrow">
              <td colspan="6" class="form row">
                <label>{{ tr.input }} <input v-model="inputForm.label" maxlength="200"></label>
                <label :title="tr.kindTips[inputForm.kind]">{{ tr.kind }} <select v-model="inputForm.kind"><option v-for="k in INPUT_KINDS" :key="k" :value="k" :title="tr.kindTips[k]">{{ tr.kinds[k] }}</option></select></label>
                <label :title="tr.tips.letGo">{{ tr.whenLetGo }} <select v-model="inputForm.letGo"><option value="">{{ tr.notSet }}</option><option value="back">{{ tr.springsBack }}</option><option value="stays">{{ tr.staysPut }}</option></select></label>
                <label v-if="inputForm.kind === 'switch'" :title="tr.tips.positions">{{ tr.positions }} <input v-model.number="inputForm.positions" type="number" min="2" max="6"></label>
                <label v-if="inputForm.kind === 'stick'">{{ tr.stickSide }} <select v-model="inputForm.stick"><option value="" /><option value="left">{{ tr.left }}</option><option value="right">{{ tr.right }}</option></select></label>
                <label v-if="inputForm.kind === 'stick'">{{ tr.stickAxis }} <select v-model="inputForm.axis"><option value="" /><option value="x">x</option><option value="y">y</option></select></label>
                <label>{{ tr.where }} <input v-model="inputForm.where" maxlength="200"></label>
                <label>{{ tr.place }} <input v-model="inputForm.x" size="3" inputmode="numeric"> <input v-model="inputForm.y" size="3" inputmode="numeric"></label>
                <label>{{ tr.statusLabel }} <select v-model="inputForm.status"><option v-for="s in FACT_STATUSES" :key="s" :value="s" :disabled="!HAND.includes(s) && s !== i.status">{{ tr.status[s] }}</option></select></label>
                <button type="button" @click="saveInput(i)">{{ tr.save }}</button>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
      <div class="form row">
        <label>{{ tr.newInput }} <input v-model="newInput.label" maxlength="200" :placeholder="tr.newInputExample"></label>
        <select v-model="newInput.kind" :aria-label="tr.kind" :title="tr.kindTips[newInput.kind]"><option v-for="k in INPUT_KINDS" :key="k" :value="k">{{ tr.kinds[k] }}</option></select>
        <button type="button" :disabled="!newInput.label.trim()" :title="tr.tips.newInput" @click="addInput">{{ tr.add }}</button>
        <select v-model="copyFrom" :aria-label="tr.copyFrom"><option value="">{{ tr.copyFrom }}</option>
          <option v-for="m in db.models.filter((x) => x.id !== modelId)" :key="m.id" :value="m.id">{{ m.name }}</option></select>
        <button type="button" :disabled="!copyFrom" :title="tr.tips.copyInputs" @click="copyInputs">{{ tr.copy }}</button>
      </div>
      <p class="muted small">{{ tr.inputsHelp }}</p>
    </section>

    <section>
      <h2>{{ tr.connections }}</h2>
      <div v-for="c in connections" :key="c.id" class="card">
        <div><strong>{{ tr.connectionKinds[c.kind] }}</strong> <span v-if="c.via">· {{ c.via }}</span>
          <span :class="['status', c.status]">{{ tr.status[c.status] }}</span>
          <button type="button" class="danger" @click="ask(tr.removeConnection) && emit('remove', 'connection', c.id)">{{ tr.remove }}</button></div>
        <p v-if="c.notes" class="muted small">{{ c.notes }}</p>
        <div v-for="l in layoutsOf(c.id)" :key="l.id" :class="['layout', { shown: shown?.id === l.id }]">
          <div><span :class="['status', l.status]" :title="sourceText(l)">{{ tr.status[l.status] }}</span> <code>{{ matchText(l) }}</code>
            <button type="button" :title="tr.tips.editMatch" @click="editMatch === l.id ? (editMatch = null) : startMatch(l)">{{ tr.editMatch }}</button>
            <span v-if="shown?.id === l.id" class="muted small">{{ tr.onDrawing }}</span>
            <button v-else type="button" :title="tr.tips.showLayout" @click="picked = l.id">{{ tr.showOnDrawing }}</button></div>
          <div v-if="editMatch === l.id" class="form">
            <textarea v-model="matchJson" rows="8" class="mono" />
            <button type="button" @click="saveMatch(l)">{{ tr.save }}</button>
          </div>
          <p v-if="l.notes" class="muted small">{{ l.notes }}</p>
          <ul class="channels">
            <li v-for="ch in [...l.channels].sort((a, b) => a.channel - b.channel)" :key="`${ch.channel}-${ch.input}`">
              <code>{{ l.match.axes !== undefined && ch.channel >= l.match.axes ? t.inputNames.button(ch.channel - l.match.axes + 1) : t.inputNames.axis(ch.channel + 1) }}</code>
              → {{ inputLabel(ch.input) }}<span v-if="ch.sign === -1"> ({{ tr.inverted }})</span><span v-if="ch.hat"> ({{ tr.hat }} {{ ch.hat }})</span>
              <span :class="['status', ch.status]">{{ tr.status[ch.status] }}</span>
              <button type="button" :aria-label="tr.remove" :title="tr.tips.dropChannel" @click="dropChannel(l, ch)">×</button>
            </li>
            <li v-if="!l.channels.length" class="muted">{{ tr.noChannels }}</li>
          </ul>
          <div class="row">
            <button v-for="p in padsFor(l)" :key="p.index" type="button" :title="tr.tips.captureWith" @click="emit('capture', l.id, p.index)">{{ tr.captureWith(p.info.name ?? p.key) }}</button>
            <button v-if="l.status !== 'shipped'" type="button" :title="tr.tips.ship" @click="ship(l, true)">{{ tr.ship }}</button>
            <button v-else type="button" :title="tr.tips.unship" @click="ship(l, false)">{{ tr.unship }}</button>
            <button type="button" class="danger" :title="tr.tips.removeLayout" @click="ask(tr.removeLayout) && emit('remove', 'layout', l.id)">{{ tr.remove }}</button>
          </div>
          <p v-if="!padsFor(l).length" class="muted small">{{ tr.connectToCapture }}</p>
        </div>
      </div>
      <button v-if="!addingConnection" type="button" :title="tr.tips.addConnection" @click="addingConnection = true">{{ tr.addConnection }}</button>
      <ConnectionPicker v-else :label="tr.add" @pick="addConnection" @cancel="addingConnection = false" />
    </section>

    <section>
      <h2>{{ tr.issuesTitle(issues.length) }}</h2>
      <ul>
        <li v-for="i in issues" :key="i.id">
          <strong :class="{ fixed: i.state === 'fixed' }">{{ i.title }}</strong>
          <span class="muted"> · {{ tr.issueStates[i.state] }}<span v-if="issuesHere.has(i.id)"> · {{ tr.appliesHere }}</span></span>
          <a v-if="i.url" :href="i.url" target="_blank" rel="noopener noreferrer"> {{ tr.link }}</a>
        </li>
      </ul>
    </section>
  </div>
  <p v-else class="problem">{{ tr.notFound }}</p>
</template>
