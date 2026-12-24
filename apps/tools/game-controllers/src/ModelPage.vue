<script setup lang="ts">
// One controller: its details and picture, its inputs by the maker's names with their default
// actions, how it connects, how each browser reads it (layouts), and its known issues.
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import {
  FACT_STATUSES, INPUT_KINDS, slug, type ChannelFact, type ControllerDb, type FactStatus, type KnownInput, type KnownIssue, type KnownLayout, type Source, type Tested,
} from '@f-light/core/controllers/db';
import { gameIsCurrent, layoutIsCurrent, mapChannel, type AnyRecord, type RecordKind } from '@f-light/core/controllers/edit';
import { gamepadParts, isXboxStyle } from '@f-light/core/controllers/gamepadParts';
import { canJoinLayouts, joinLayouts, layoutDifferences } from '@f-light/core/controllers/merge';
import { controllerSvg, type LiveValue } from '@f-light/core/controllers/drawing';
import { inputsOf, isForHere, isNamed, issuesFor, layoutNames, mappingFromLayout, scoreLayout } from '@f-light/core/controllers/match';
import { systemFromSummary, type SystemInfo } from '@f-light/core/controllers/system';
import {
  AUX_CONTROLS, AUX_NAMES, CONTROL_NAMES, hatDirection, isInputName, readControls, type AuxName, type InputName, type SwitchSteps,
} from '@f-light/core/input';
import { ACTION_MODE } from '@f-light/core/controllers/db';
import AuxDemo from '@web/ui/AuxDemo.vue';
import { auxValue } from '@web/ui/auxValue';
import SetupSticks from '@web/ui/SetupSticks.vue';
import { CONTROLLER_TYPES } from '@f-light/core/profile';
import { t } from './i18n';
import { api, shrinkImage, type Seen } from './api';
import { channelsFromProfile, profileFromLayout, type SetupChannel } from '@f-light/core/controllers/files';
import { readControllerFile } from '@f-light/core/profile';
import { downloadController } from '@web/ui/controllerFile';
import type { LivePad } from './livePads';
import { appSource, layoutIdHere, newConnection, ownerSource, starterInputs, testedHere, withAction } from './records';
import InputDialog from './InputDialog.vue';
import ActionChip from './ActionChip.vue';
import AddAction from './AddAction.vue';
import Live from '@web/ui/Live.vue';
import { usePadValues } from './padValues';
import CopyDialog from './CopyDialog.vue';
import LayoutFor from './LayoutFor.vue';
import DrawingEditor from './DrawingEditor.vue';
import { gamepadSvg } from '@f-light/core/controllers/gamepadSvg';
import { hotasParts, isHotasOne } from '@f-light/core/controllers/hotasParts';
import { hotasSvg } from '@f-light/core/controllers/hotasSvg';
import { remoteHandOf, remoteSvg } from './remoteSvg';
import Modal from './Modal.vue';
import IssueDialog from './IssueDialog.vue';
import MoreMenu from './MoreMenu.vue';
import StatusPill from './StatusPill.vue';
import RecordPanel from './RecordPanel.vue';
import MergeDialog from './MergeDialog.vue';
import NewControllerDialog from './NewControllerDialog.vue';
import { TYPE_ICON, actionGroup, actionName, actionText, layoutLabel, layoutSystem, meter, sourceText, systemText, type PickedAction } from './ui';

const props = defineProps<{
  db: ControllerDb; modelId: string; pads: LivePad[]; sys: SystemInfo; busy: boolean;
  /** Setups saved in the game (telemetry), to suggest mappings from. */
  seen: Seen[] | null;
  /** The controllers built into the game; null: unknown (not the dev server). */
  game: ControllerDb | null;
  /** Opened to record the connected controller. */
  record?: boolean;
}>();
const emit = defineEmits<{
  save: [kind: RecordKind, record: AnyRecord];
  saveMany: [list: [RecordKind, AnyRecord][]];
  remove: [kind: RecordKind, id: string];
  capture: [layoutId: string, pad: number];
  image: [blob: Blob | null, modelId: string];
  pause: [on: boolean, pad: number];
  /** Load the looked-up data for this controller only. */
  loadSeed: [modelId: string];
  /** The connected controller this page reads, if any: it does not move the focus here. */
  live: [pad: number | null];
  layoutHere: [pad: LivePad, connectionId: string];
  /** This controller is the same as into: inputs says which input is which. */
  merge: [into: string, inputs: Record<string, string | null>, mappingsFrom?: string];
  removeInputs: [ids: string[]];
  /** Layouts made into one: joined is saved, then the others are removed. */
  joinLayouts: [joined: KnownLayout, gone: string[]];
  /** Saves these, removes the layouts gone, and puts the controller into the game's files as it is then. */
  toGame: [modelId: string, list: [RecordKind, AnyRecord][], gone: string[]];
  'exportPortable': [modelId: string];
  'importPortable': [text: string, modelId: string];
}>();
const tr = t.controllerDb;
const ux = tr.ux;
const values = usePadValues();
const view = ref<'inputs' | 'layouts' | 'issues'>('inputs');
/** The statuses the owner can pick by hand; tested comes from the capture, shipped from Ship. */
const HAND: FactStatus[] = ['guessed', 'looked_up'];
const ask = (q: string) => window.confirm(q);

const model = computed(() => props.db.models.find((m) => m.id === props.modelId));
const inputs = computed(() => inputsOf(props.db, props.modelId));
const layoutsOf = (connectionId: string) => props.db.layouts.filter((l) => l.connectionId === connectionId).sort((a, b) => fit(b) - fit(a));
const editingIssue = ref<KnownIssue | 'new' | null>(null);
const issues = computed(() => props.db.issues.filter((i) => i.modelIds.includes(props.modelId)));
const inputLabel = (id: string) => inputs.value.find((i) => i.id === id)?.label ?? id;
const issuesHere = computed(() => new Set(issuesFor(props.db, props.modelId, props.sys).map((i) => i.id)));

// --- The model's details.
const form = reactive({ name: '', maker: '', type: 'gamepad' as typeof CONTROLLER_TYPES[number], notes: '', status: 'guessed' as FactStatus });
watch(model, (m) => { if (m) Object.assign(form, { name: m.name, maker: m.maker ?? '', type: m.type, notes: m.notes ?? '', status: m.status }); }, { immediate: true });
const editingDetails = ref(false);
const editingDrawing = ref(false);
const detailsModal = ref<InstanceType<typeof Modal>>();
function saveModel() {
  detailsModal.value?.close();
  const m = model.value!;
  emit('save', 'model', { ...m, name: form.name.trim() || m.name, maker: form.maker.trim() || undefined, type: form.type,
    notes: form.notes.trim() || undefined, status: form.status });
}
function setModelStatus(e: Event) {
  const value = (e.target as HTMLSelectElement).value;
  const m = model.value;
  if (!m || !HAND.some((status) => status === value)) return;
  emit('save', 'model', { ...m, status: value as FactStatus });
}
function removeModel() {
  const m = model.value;
  if (!m || !ask(tr.removeModel(m.name))) return;
  detailsModal.value?.close(); // closed first, so going back leaves the page and not the dialog
  emit('remove', 'model', m.id);
}
async function pickImage(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) emit('image', await shrinkImage(file), props.modelId);
}

// --- The layouts: one is shown on the drawing (picked, else the one a connected controller
// matches best here, else the first), lit up by a connected controller it applies to.
// The connected controller's come first, best match first, with its connection.
const fit = (l: KnownLayout) => Math.max(0, ...props.pads.map((p) => scoreLayout(l, p, props.sys)?.score ?? 0));
const connections = computed(() => {
  const best = (id: string) => Math.max(0, ...layoutsOf(id).map(fit));
  return props.db.connections.filter((c) => c.modelId === props.modelId).sort((a, b) => best(b.id) - best(a.id));
});
const allLayouts = computed(() => connections.value.flatMap((c) => layoutsOf(c.id).map((l) => ({ l, c }))));
const padFor = (l: KnownLayout) => props.pads
  .map((p) => ({ p, score: scoreLayout(l, p, props.sys)?.score ?? 0 }))
  .filter((x) => x.score > 0).sort((a, b) => b.score - a.score)[0]?.p;
/** How a layout goes with a controller connected here: used (the best one for this browser and system),
 *  spare (fits too, a better one is used), or elsewhere (the same controller in another browser). */
type Fit = 'used' | 'spare' | 'elsewhere';
const padHere = (l: KnownLayout) => props.pads.find((p) => isForHere(scoreLayout(l, p, props.sys)));
const usedHere = computed(() => new Set(props.pads.map((p) => layoutHereFor(p)?.id)));
const fitOf = (l: KnownLayout): Fit | null => (usedHere.value.has(l.id) ? 'used' : padHere(l) ? 'spare' : padFor(l) ? 'elsewhere' : null);
const here = systemText(props.sys);
const fitPill = (f: Fit) => ({ used: { cls: 'live', text: ux.connectedPill, tip: ux.connectedTip }, spare: { cls: 'plain', text: ux.sparePill, tip: ux.spareTip },
  elsewhere: { cls: 'plain', text: ux.elsewherePill, tip: ux.elsewhereTip(here) } })[f];
/** The best layout for a connected controller in this very browser and system, if it has one. */
function layoutHereFor(p: LivePad): KnownLayout | undefined {
  return allLayouts.value.map(({ l }) => ({ l, fit: scoreLayout(l, p, props.sys) }))
    .filter((x) => isForHere(x.fit)).sort((a, b) => b.fit!.score - a.fit!.score)[0]?.l;
}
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
const otherLayouts = computed(() => allLayouts.value.filter(({ l }) => l.id !== shown.value?.id));
const live = computed(() => {
  const l = shown.value;
  const pad = l && padFor(l);
  // here: made for this browser. Else what moves shows, but tests nothing of the layout.
  return pad ? { pad, layout: l!, here: padHere(l!) === pad } : null;
});
const isGuessed = (c: ChannelFact) => c.status !== 'tested' && c.status !== 'shipped';
/** The channels of the layout shown not confirmed yet: neither before, nor by moving them on this page. */
const guessedIn = (l: KnownLayout | null | undefined) => (l?.channels ?? []).filter((c) => isGuessed(c) && !(live.value?.layout.id === l!.id && everMoved.has(c.channel)));
/** A connected controller of this model that no layout of it matches here (another key). */
const strayPad = computed(() => (live.value ? null
  : props.pads.find((p) => allLayouts.value.some(({ l }) => isNamed(l.match, p)))));
watch(() => (live.value?.pad ?? strayPad.value)?.index ?? null, (pad) => emit('live', pad), { immediate: true });

// Each channel's resting value: its recorded rest, else what it read when first seen; and when
// it last changed. An input lights while it is away from rest or still moving.
const firstSeen = new Map<number, number[]>();
const changedAt = new Map<number, number[]>();
const lastValues = new Map<number, number[]>();
const now = ref(0);
watch(() => values.value, (all) => {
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
  const v = pad && values.value.get(pad.index);
  if (!pad || !v) return out;
  const rest = firstSeen.get(pad.index) ?? v;
  const at = changedAt.get(pad.index) ?? [];
  const channelRest = new Map(live.value?.layout.channels.map((c) => [c.channel, c.rest]) ?? []);
  v.forEach((x, i) => {
    const r = channelRest.get(i) ?? (i >= pad.axes ? 0 : rest[i] ?? 0);
    // Off its recorded rest and off where this one rested: a worn stick may rest far from the middle.
    if ((Math.abs(x - r) > 0.3 && Math.abs(x - (rest[i] ?? r)) > 0.3) || now.value - (at[i] ?? 0) < 600) out.add(i);
  });
  return out;
});
const litNow = computed(() => {
  const out = new Set<string>();
  for (const c of live.value?.layout.channels ?? []) if (movedChannels.value.has(c.channel)) out.add(c.input);
  return out;
});
/** The inputs lit for the table: replaced only when they change, so its rows do not re-render
 *  every frame (padValues.ts). */
const lit = shallowRef(new Set<string>());
watch(litNow, (now) => {
  if (now.size !== lit.value.size || [...now].some((id) => !lit.value.has(id))) lit.value = now;
});
/** Raw channels of the connected controller, with what the shown layout maps them to. */
const liveChannels = computed(() => {
  const pad = live.value?.pad ?? strayPad.value;
  const v = pad && values.value.get(pad.index);
  if (!pad || !v) return [];
  const byChannel = new Map<number, string[]>();
  for (const c of live.value?.layout.channels ?? []) byChannel.set(c.channel, [...(byChannel.get(c.channel) ?? []), inputLabel(c.input)]);
  return v.map((x, i) => ({
    i, value: x, button: i >= pad.axes, name: i >= pad.axes ? t.inputNames.button(i - pad.axes + 1) : t.inputNames.axis(i + 1),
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
/** The weakest status of an input's mappings in the layout shown: one guessed channel makes it guessed. */
const mapStatus = (id: string) => shown.value?.channels.filter((c) => c.input === id)
  .map((c) => c.status).sort((a, b) => FACT_STATUSES.indexOf(a) - FACT_STATUSES.indexOf(b))[0];
const mapSources = (id: string) => shown.value?.channels.filter((c) => c.input === id).flatMap((c) => c.sources);
/** Springs back, stays where left, or not set: selfCentring for a stick, momentary otherwise. */
const letGoOf = (i: KnownInput): '' | 'back' | 'stays' => {
  const v = i.kind === 'stick' ? i.selfCentring : i.momentary;
  return v === undefined ? '' : v ? 'back' : 'stays';
};
const letGoText = (v: '' | 'back' | 'stays') => (v === 'back' ? tr.springsBack : v === 'stays' ? tr.staysPut : '');
const everUnmapped = reactive(new Set<number>());
/** Channels seen moving on this page: mapping one of them counts as tested here. */
const everMoved = reactive(new Set<number>());
watch(liveChannels, (list) => { for (const c of list) if (c.moved) { if (live.value?.here) everMoved.add(c.i); if (!c.mapped) everUnmapped.add(c.i); } });
// By its id: a save reads everything again, and what was moved still was.
watch(() => shown.value?.id, () => { everUnmapped.clear(); everMoved.clear(); });
/** How many inputs have a channel in the layout shown. */
const mappedCount = computed(() => inputs.value.filter((i) => shown.value?.channels.some((c) => c.input === i.id)).length);
const selected = ref<string>();
/** The input under the pointer in the table: lit on the drawing and on its raw channels. */
const hovered = ref<string>();
const hoveredChannels = computed(() => new Set((shown.value?.channels ?? []).filter((c) => c.input === hovered.value).map((c) => c.channel)));
/** Where each mapped input sits now, read from the connected controller through the layout
 *  shown, so the drawing moves with it: sticks lean, levers slide, hats point. */
const liveValues = computed(() => {
  const out = new Map<string, LiveValue>();
  const l = live.value;
  const v = l && values.value.get(l.pad.index);
  if (!l || !v) return out;
  for (const c of l.layout.channels) {
    const input = inputs.value.find((i) => i.id === c.input);
    const raw = v[c.channel];
    if (!input || raw === undefined) continue;
    const sign = c.sign ?? 1;
    if (input.kind === 'hat' || c.hat) {
      // One channel for both ways (no hat way set), or one fact per way.
      const d = hatDirection(raw);
      const was = out.get(input.id);
      const now = typeof was === 'object' ? { ...was } : { x: 0, y: 0 };
      if (c.hat !== 'y') now.x = d.x * (c.hat ? sign : 1);
      if (c.hat !== 'x') now.y = -d.y * (c.hat ? sign : 1);
      out.set(input.id, now);
    } else if (input.kind === 'stick') out.set(input.id, sign * raw);
    else if (input.kind !== 'button' && input.kind !== 'switch') {
      const onButton = c.channel >= l.pad.axes;
      out.set(input.id, onButton ? (sign === 1 ? raw : 1 - raw) : (sign * raw + 1) / 2);
    }
  }
  return out;
});
/** A VR hand remote is drawn as the game's lessons draw it (remoteSvg.ts); the rest by type. */
const remoteHand = computed(() => (model.value ? remoteHandOf(model.value.id, inputs.value) : null));
/** An Xbox-style pad is drawn as one (gamepadSvg.ts). */
const parts = computed(() => gamepadParts(props.db, props.modelId));
const xboxParts = computed(() => (isXboxStyle(props.db, props.modelId) ? parts.value : null));
/** The T.Flight HOTAS One is drawn as one (hotasSvg.ts). */
const hotas = computed(() => (isHotasOne(props.db, props.modelId) ? hotasParts(props.db, props.modelId) : null));
const actionsText = (i: KnownInput) => i.actions.map((a) => actionText(i, a, parts.value.get(i.id))).join(', ');
const svg = computed(() => {
  if (!model.value) return '';
  const highlight = hovered.value ? new Set([...litNow.value, hovered.value]) : litNow.value;
  if (remoteHand.value) {
    return remoteSvg(remoteHand.value, inputs.value, (i) => actionsText(i) || i.label,
      { highlight, selected: selected.value });
  }
  if (xboxParts.value) {
    return gamepadSvg(inputs.value, xboxParts.value, actionsText,
      { highlight, selected: selected.value, live: liveValues.value });
  }
  if (hotas.value) {
    return hotasSvg(inputs.value, hotas.value, actionsText,
      { highlight, selected: selected.value, live: liveValues.value, titles: ux.hotasViews, columns: 1 });
  }
  return controllerSvg(model.value.type, inputs.value, { highlight, selected: selected.value, live: liveValues.value, style: false });
});

// --- As the game reads it: the layout's default actions flown by the game's own code
// (mappingFromLayout, readControls), in Mode 2 as the actions are written, on the game's sticks.
const gameMapping = computed(() => (shown.value ? mappingFromLayout(props.db, shown.value, ACTION_MODE) : {}));
const gameSteps: SwitchSteps = {};
const gameControls = computed(() => {
  const v = live.value && values.value.get(live.value.pad.index);
  return v ? readControls(v, gameMapping.value, gameSteps) : null;
});
const gameBound = computed(() => Object.fromEntries(CONTROL_NAMES.map((n) => [n, !!gameMapping.value[n]])));
const gameAux = computed(() => AUX_NAMES.filter((n) => gameMapping.value[n]).map((n) => {
  const v = gameControls.value?.aux?.[n];
  return { name: n, now: v, value: v === undefined ? '–' : auxValue(n, v) };
}));
/** What the other layouts of this controller map an input to, for its tooltip. */
const elsewhere = (id: string) => {
  const lines = allLayouts.value.filter(({ l }) => l.id !== shown.value?.id).map(({ l, c }) => {
    const axes = l.match.axes ?? Infinity;
    const on = l.channels.filter((f) => f.input === id).map((f) => (f.channel >= axes ? t.inputNames.button(f.channel - axes + 1) : t.inputNames.axis(f.channel + 1))
      + (f.hat ? ` (${f.hat})` : '') + (f.sign === -1 ? ` (${tr.inverted})` : '') + ` · ${tr.status[f.status]}`);
    return `${layoutLabel(l, c)}: ${on.length ? on.join(', ') : tr.notMapped}`;
  });
  return lines.length ? [ux.otherLayouts, ...lines].join('\n') : ux.noOtherLayouts;
};
function pickOnDrawing(e: MouseEvent) {
  const id = (e.target as Element).closest('[data-input]')?.getAttribute('data-input');
  if (id) { selected.value = id; open.value = id; }
}

// --- Mappings players saved in the game (telemetry) that the layout shown doesn't have yet.
interface Hint { action: InputName; channel: number; sign?: 1 | -1; hat?: 'x' | 'y'; installs: number; input?: KnownInput }
const channelName = (c: number) => {
  const axes = live.value?.pad.axes ?? shown.value?.match.axes ?? 8;
  return c >= axes ? t.inputNames.button(c - axes + 1) : t.inputNames.axis(c + 1);
};
const hints = computed<Hint[]>(() => {
  const l = shown.value;
  if (!l || !props.seen) return [];
  const names = new Set(layoutNames(l.match));
  const tally = new Map<string, Hint>();
  const setups = props.seen
    .filter((row) => names.has(row.key) || row.ids.some((id) => names.has(id)))
    .flatMap((row) => row.saved)
    .filter((setup) => l.match.axes === undefined || setup.axes === undefined || setup.axes === l.match.axes);
  // Browsers of another engine or OS can number the same controller's channels differently:
  // setups saved on this layout's system come first, and alone when there are any.
  const here = setups.filter((setup) => sameSystem(setup.browser, l.match));
  for (const setup of here.length ? here : setups) {
    for (const [action, b] of Object.entries(setup.layout ?? {})) {
      if (!isInputName(action) || typeof b?.channel !== 'number') continue;
      const k = `${action}:${b.channel}:${b.hat ?? ''}`;
      const h = tally.get(k) ?? { action, channel: b.channel, ...(b.sign === -1 && { sign: -1 as const }), ...(b.hat && { hat: b.hat }), installs: 0 };
      h.installs += setup.installs;
      tally.set(k, h);
    }
  }
  // What is mapped here wins: a suggestion only fills an input with no channel yet, on a free channel.
  const held = new Set(l.channels.map((c) => c.channel));
  return [...tally.values()]
    .map((h) => ({ ...h, input: inputs.value.find((i) => i.actions.some((a) => a.name === h.action)) }))
    .sort((a, b) => b.installs - a.installs || a.channel - b.channel)
    // Setups that disagree: keep the channel most setups chose for each action.
    .filter((h, i, list) => list.findIndex((x) => x.action === h.action) === i)
    .filter((h) => !held.has(h.channel) && !(h.input && l.channels.some((c) => c.input === h.input!.id)));
});
/** Whether a saved setup's browser ("Edge 159 Windows") is on a layout's engine and OS. */
function sameSystem(browser: string | undefined, m: KnownLayout['match']): boolean {
  const s = systemFromSummary(browser);
  return !!s && (!m.browser || m.browser === s.browser) && (!m.os || m.os === s.os);
}
/** The system a layout for any browser was really made on, to say so: the only one setups were
 *  saved on with its key, else this one when its controller is connected. */
function systemOf(l: KnownLayout): Pick<KnownLayout['match'], 'browser' | 'os' | 'platform'> | null {
  if (l.match.browser && l.match.os) return null;
  const names = layoutNames(l.match);
  const all = (props.seen ?? []).filter((r) => names.includes(r.key)).flatMap((r) => r.saved).map((s) => systemFromSummary(s.browser));
  const first = all[0];
  if (first && all.every((s) => s?.browser === first.browser && s.os === first.os)) return first;
  const { engine, browser, os, platform } = props.sys;
  return !all.length && props.pads.some((p) => isNamed(l.match, p)) ? { browser: engine === 'other' ? browser : engine, os, platform } : null;
}
const onlyHere = (l: KnownLayout) => emit('save', 'layout', { ...l, match: { ...l.match, ...systemOf(l) } });
/** The suggestion for an input with no channel here; the ones for actions no input has. */
const hintFor = (id: string) => hints.value.find((h) => h.input?.id === id);
const newInputHints = computed(() => hints.value.filter((h) => !h.input));
/** Maps each hint into the layout shown, as guessed: to the input with that action, or a new one. */
const useHints = (list: Hint[]) => mapActions(list.map((h) => ({ ...h, input: h.input ?? undefined })),
  (h) => appSource(`telemetry: ${(h as Hint).installs} saved setups, ${h.action} on ${channelName(h.channel)}`));
/** Maps actions to channels in the layout shown, as guessed: each to the input that has the action,
 *  or to a new input named after it. */
function mapActions(list: (SetupChannel | Hint)[], sourceOf: (h: SetupChannel | Hint) => Source, tested?: Tested) {
  const l = shown.value;
  if (!l || !list.length) return;
  const out: [RecordKind, AnyRecord][] = [];
  let channels = l.channels;
  const made: KnownInput[] = [];
  for (const h of list) {
    const src = sourceOf(h);
    let input = ('input' in h ? h.input : undefined) ?? inputs.value.find((i) => i.actions.some((a) => a.name === h.action)) ?? made.find((i) => i.actions.some((a) => a.name === h.action));
    if (!input) {
      const label = actionName(h.action);
      let id = `${props.modelId}/${slug(label)}`;
      while (inputs.value.some((i) => i.id === id) || made.some((i) => i.id === id)) id += '-2';
      const axes = live.value?.pad.axes ?? l.match.axes;
      const kind: KnownInput['kind'] = axes !== undefined && h.channel >= axes ? 'button'
        : actionGroup(h.action) === 'sticks' ? 'stick' : AUX_CONTROLS[h.action as AuxName].kind === 'lever' ? 'slider' : 'switch';
      input = { id, modelId: props.modelId, label, kind, order: inputs.value.length + made.length + 1,
        actions: [{ name: h.action, status: 'guessed', sources: [src] }], status: 'guessed', sources: [src], editedBy: 'owner', updatedAt: 0 };
      made.push(input);
      out.push(['input', input]);
    }
    const fact: ChannelFact = { input: input.id, channel: h.channel, ...(h.hat && { hat: h.hat }), ...(h.sign === -1 && { sign: -1 as const }),
      ...('rest' in h && h.rest !== undefined && { rest: Math.round(h.rest * 1000) / 1000 }), status: tested ? 'tested' : 'guessed', ...(tested && { tested }), sources: [src] };
    channels = mapChannel(channels, fact).channels;
  }
  out.push(['layout', { ...l, channels, ...(tested && l.status !== 'shipped' && { status: 'tested', tested }) }]);
  emit('saveMany', out);
}

// --- Game controller files: the layout shown as a setup the game loads, and a setup read back.
const fileNote = ref('');
function exportFile() {
  const l = shown.value, m = model.value;
  if (!l || !m) return;
  downloadController(l.match.key, profileFromLayout(props.db, l, m, 2), `${m.name} ${l.match.key}`);
}
const fileInput = ref<HTMLInputElement>();
const portableInput = ref<HTMLInputElement>();
async function importPortableFile(e: Event) {
  const el = e.target as HTMLInputElement;
  const file = el.files?.[0];
  el.value = '';
  if (!file) return;
  try { emit('importPortable', await file.text(), props.modelId); } catch (error) { fileNote.value = `${tr.portableImportFailed} ${String(error)}`; }
}
async function importFile(e: Event) {
  const el = e.target as HTMLInputElement;
  const file = el.files?.[0];
  el.value = '';
  const l = shown.value;
  if (!file || !l) return;
  const read = readControllerFile(await file.text(), file.name);
  if (!read?.controller.mapping) { fileNote.value = ux.importUnreadable(file.name); return; }
  const { list, split } = channelsFromProfile(read.controller);
  const name = file.name.slice(0, 80);
  const pad = read.controller.madeOn?.pad;
  const other = pad && ((l.match.axes !== undefined && pad.axes !== l.match.axes) || (l.match.buttons !== undefined && pad.buttons !== l.match.buttons));
  if (other && !ask(ux.importOtherCounts(pad.axes, pad.buttons))) return;
  mapActions(list, (h) => ownerSource(`imported ${name}: ${h.action} on ${channelName(h.channel)}`));
  fileNote.value = ux.imported(list.length, name) + (split.length ? ' ' + ux.importSplit(split.map(actionName).join(', ')) : '');
}

const merging = ref(false);

// --- Recording: every input asked for, one move at a time (RecordPanel.vue), into the layout for
// this browser and system. With none yet, one is made first: another browser's stays as it is.
const recording = ref(false);
const connectedPad = computed(() => live.value?.pad ?? strayPad.value ?? null);
const layoutFor = (p: LivePad) => allLayouts.value.map(({ l }) => ({ l, fit: scoreLayout(l, p, props.sys) }))
  .filter((x) => x.fit?.quality === 'exact').sort((a, b) => b.fit!.score - a.fit!.score)[0]?.l;
/** What it asks for: the controller's inputs, or the usual sticks while it has none. */
const toRecord = computed(() => (inputs.value.length || !model.value ? inputs.value : starterInputs(model.value)));
const recordingNow = computed(() => (recording.value && live.value && layoutFor(live.value.pad)?.id === shown.value?.id ? live.value : null));
function startRecording() {
  const p = connectedPad.value;
  if (!p) return;
  const here = layoutFor(p);
  if (!here) layoutHere(p); // shown once it is saved, below
  if (toRecord.value.length) recording.value = true;
  else if (here) emit('capture', here.id, p.index);
}
/** Saves a recording, with the usual sticks it was made of when the controller had no inputs. */
function saveRecording(l: KnownLayout) {
  const made = inputs.value.length ? [] : toRecord.value.filter((i) => l.channels.some((c) => c.input === i.id));
  emit('saveMany', [...made.map((i): [RecordKind, AnyRecord] => ['input', i]), ['layout', l]]);
  recording.value = false;
}
watch(() => (recording.value && connectedPad.value ? layoutFor(connectedPad.value)?.id : undefined), (id) => { if (id) picked.value = id; });
let opened = false; // once: not again when it is unplugged and back
watch(() => props.record && !!connectedPad.value, (go) => { if (go && !opened) { opened = true; startRecording(); } }, { immediate: true });

// --- A live channel clicked: which input is on it, in the layout shown.
const chan = ref<number | null>(null);
/** The channel whose click opened the input's dialog, to offer another input for it there. */
const openedFrom = ref<number | null>(null);
function otherInput() {
  const i = openedFrom.value;
  open.value = null;
  if (i !== null) openChannel(i, true);
}
function editHeld(id: string) {
  chan.value = null;
  open.value = id;
}
const chanModal = ref<InstanceType<typeof Modal>>();
const chanForm = reactive({ input: '', label: '', kind: 'switch' as KnownInput['kind'], invert: false });
const chanInfo = computed(() => liveChannels.value.find((c) => c.i === chan.value));
/** A channel with one input opens that input, to change its mapping or the control; a free one
 *  (or other: another input for it) asks which input it is. */
function openChannel(i: number, other = false) {
  if (!shown.value || !live.value) return;
  const held = [...new Set(shown.value.channels.filter((c) => c.channel === i).map((c) => c.input))];
  if (!other && held.length === 1 && inputs.value.some((x) => x.id === held[0])) {
    openedFrom.value = i;
    open.value = held[0];
    return;
  }
  chan.value = i;
  const on = shown.value.channels.find((c) => c.channel === i);
  Object.assign(chanForm, { input: on?.input ?? '', label: '', kind: i >= live.value.pad.axes ? 'button' : 'switch', invert: on?.sign === -1 });
}
function saveChannelPick() {
  const l = shown.value, pad = live.value?.pad, i = chan.value;
  if (!l || !pad || i === null) return;
  const list: [RecordKind, AnyRecord][] = [];
  let id = chanForm.input;
  if (!id) {
    const label = chanForm.label.trim().slice(0, 200);
    if (!label) return;
    id = `${props.modelId}/${slug(label)}`;
    while (inputs.value.some((x) => x.id === id)) id += '-2';
    list.push(['input', { id, modelId: props.modelId, label, kind: chanForm.kind, order: inputs.value.length + 1, actions: [],
      status: 'guessed', sources: [ownerSource()], editedBy: 'owner', updatedAt: 0 } satisfies KnownInput]);
  }
  const seen = everMoved.has(i);
  const tested = seen ? { ...testedHere(props.sys), ...(localStorage.getItem('controllerDb.testedBy')?.trim() && { by: localStorage.getItem('controllerDb.testedBy')!.trim().slice(0, 200) }) } : undefined;
  const rest = firstSeen.get(pad.index)?.[i];
  const fact: ChannelFact = {
    input: id, channel: i, ...(chanForm.invert && i < pad.axes && { sign: -1 as const }), ...(seen && rest !== undefined && { rest: Math.round(rest * 1000) / 1000 }),
    status: seen ? 'tested' : 'guessed', ...(tested && { tested }), sources: [ownerSource(`picked from the live channel: ${chanInfo.value?.name ?? i}`)],
  };
  list.push(['layout', { ...l, channels: mapChannel(l.channels, fact).channels, ...(seen && l.status !== 'shipped' && { status: 'tested', tested }) }]);
  emit('saveMany', list);
  chanModal.value?.close();
}
const chanHeld = computed(() => (chan.value === null ? [] : inputs.value.filter((i) => shown.value?.channels.some((c) => c.channel === chan.value && c.input === i.id))));
const chanOthers = computed(() => (chan.value === null ? [] : (shown.value?.channels ?? []).filter((c) => c.channel === chan.value).map((c) => inputLabel(c.input))));

// --- Inputs. One opens in a dialog: its channel in the layout shown, and the control itself.
const open = ref<string | null>(null);
watch(open, (id) => { if (!id) openedFrom.value = null; });
const openInput = computed(() => inputs.value.find((i) => i.id === open.value) ?? null);
const shownText = computed(() => {
  const x = allLayouts.value.find(({ l }) => l.id === shown.value?.id);
  return x ? layoutLabel(x.l, x.c) : '';
});
/** A new layout here for a connected controller none of the layouts matches, then shown. */
function layoutHere(p: LivePad) {
  const l = allLayouts.value.find(({ l }) => isNamed(l.match, p))?.l ?? shown.value;
  if (!l) return;
  emit('layoutHere', p, l.connectionId);
  picked.value = layoutIdHere(l.connectionId, props.sys);
}
const addAction = (i: KnownInput, action: PickedAction) => emit('save', 'input', withAction(i, action));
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
function removeAllInputs() {
  if (ask(ux.deleteAllConfirm(inputs.value.length, model.value!.name))) emit('removeInputs', inputs.value.map((i) => i.id));
}
/** Another controller's inputs or another layout's mappings, as a start (CopyDialog.vue). */
const copying = ref(false);

// --- Connections and layouts.
const addingConnection = ref(false);
function addConnection(v: { kind: 'usb' | 'bluetooth' | 'other'; via?: string }) {
  const c = newConnection(props.modelId, v.kind, v.via, ownerSource());
  if (!connections.value.some((x) => x.id === c.id)) emit('save', 'connection', c);
}
/** Shipped or tested layouts of the same connection and system that read an input another way: the controller
 *  is the same, so one of them is probably wrong. */
const disagreeing = (l: KnownLayout) => (l.status === 'guessed' ? [] : allLayouts.value
  .filter((x) => x.l.status !== 'guessed' && canJoinLayouts(l, x.l) && x.l.match.os === l.match.os)
  .map((x) => ({ with: layoutSystem(x.l), inputs: layoutDifferences(l, x.l).map(inputLabel).join(', ') })).filter((x) => x.inputs));
/** The other layouts of the same connection that this one can take in (merge.ts, joinLayouts). */
const joinable = (l: KnownLayout) => allLayouts.value.filter((x) => canJoinLayouts(l, x.l));
function join(l: KnownLayout, other: { l: KnownLayout; c: typeof connections.value[number] }) {
  const text = layoutLabel(other.l, other.c);
  const differs = layoutDifferences(l, other.l).map(inputLabel).join(', ');
  if (!ask(differs ? ux.joinDiffers(text, differs) : ux.joinConfirm(text))) return;
  picked.value = l.id;
  emit('joinLayouts', joinLayouts(l, other.l, ownerSource(`joined with ${other.l.id}`)), [other.l.id]);
}
/** The layout with what was moved on this page marked as tested here. */
function withMoved(l: KnownLayout): KnownLayout {
  if (live.value?.layout.id !== l.id || !l.channels.some((c) => isGuessed(c) && everMoved.has(c.channel))) return l;
  const by = localStorage.getItem('controllerDb.testedBy')?.trim().slice(0, 200);
  const tested = { ...testedHere(props.sys), ...(by && { by }) };
  return { ...l, tested, channels: l.channels.map((c) => (isGuessed(c) && everMoved.has(c.channel) ? { ...c, status: 'tested' as const, tested } : c)) };
}
/** Puts a layout in the game or takes it out: its status here, and the game's own file. The actions are the
 *  owner's choices, not facts to test: only the channels count. */
function ship(l: KnownLayout, on: boolean) {
  const left = guessedIn(l);
  if (on && left.length && !ask(tr.shipUnconfirmed(left.length, [...new Set(left.map((c) => inputLabel(c.input)))].join(', ')))) return;
  // Another layout left out of the game: the browsers and names it is for would keep the old
  // controls or none, whatever this one says about "any browser".
  let joined = withMoved(l);
  const gone: string[] = [];
  for (const x of on && l.status !== 'shipped' ? joinable(l).filter((o) => o.l.status !== 'shipped') : []) {
    const differs = layoutDifferences(joined, x.l).map(inputLabel).join(', ');
    if (!ask(ux.shipJoin(layoutLabel(x.l, x.c), layoutNames(x.l.match).join(', '), differs))) continue;
    joined = joinLayouts(joined, x.l, ownerSource(`joined with ${x.l.id}`));
    gone.push(x.l.id);
  }
  if (gone.length) picked.value = l.id;
  const next: KnownLayout = { ...joined, status: on ? 'shipped' : joined.tested ? 'tested' : 'guessed' };
  if (props.game) emit('toGame', props.modelId, [['layout', next]], gone);
  else if (gone.length) emit('joinLayouts', next, gone);
  else emit('save', 'layout', next);
}
/** Shipped here, but changed since the game's files were written. */
const gameBehind = computed(() => !!props.game && !gameIsCurrent(props.game, props.db, props.modelId));
const layoutBehind = (l: KnownLayout) => !!props.game && !layoutIsCurrent(props.game, l);
/** Removing what was mapped by hand or tested asks first: there is no way back. */
const dropped = (c: ChannelFact) => (isGuessed(c) || ask(ux.dropTested(inputLabel(c.input))));
const matchText = (l: KnownLayout) => {
  const m = l.match;
  return [m.standard === undefined ? '' : m.standard ? tr.standard : tr.notStandard, m.axes === undefined ? '' : tr.axesButtons(m.axes, m.buttons ?? 0),
    m.browser, m.os, m.platform, m.minVersion || m.maxVersion ? `${m.minVersion ?? ''}–${m.maxVersion ?? ''}` : ''].filter(Boolean).join(' · ');
};
const editMatch = ref<string | null>(null);
const matchJson = ref('');
function startMatch(l: KnownLayout) { editMatch.value = l.id; matchJson.value = JSON.stringify(l.match, null, 1); }
const matchModal = ref<InstanceType<typeof Modal>>();
const matchLayout = computed(() => props.db.layouts.find((l) => l.id === editMatch.value));
function saveMatch(l: KnownLayout) {
  try { emit('save', 'layout', { ...l, match: JSON.parse(matchJson.value) }); matchModal.value?.close(); } catch { alert(tr.badJson); }
}
const dropChannel = (l: KnownLayout, c: ChannelFact) => dropped(c) && emit('save', 'layout', { ...l, channels: l.channels.filter((x) => x !== c) });
/** The connected controllers it can be captured with: only here, or another browser's would get what this one reads. */
const padsFor = (l: KnownLayout) => props.pads.filter((p) => isForHere(scoreLayout(l, p, props.sys)));
</script>

<template>
  <div v-if="model">
    <div class="model-head">
      <img v-if="model.image" class="thumb" :src="api.imageUrl(model.id, model.image.updatedAt)" :alt="tr.photoOf(model.name)">
      <span v-else class="thumb">{{ TYPE_ICON[model.type] }}</span>
      <div class="grow">
        <h1>{{ model.name }}</h1>
        <div class="row small muted">
          <span>{{ [model.maker, t.controllerTypes[model.type]].filter(Boolean).join(' · ') }}</span>
          <label class="status-control" :title="tr.tips.modelStatus">{{ tr.statusLabel }}
            <select :value="model.status" :disabled="busy" :aria-label="tr.statusLabel" @change="setModelStatus">
              <option v-for="status in FACT_STATUSES" :key="status" :value="status" :disabled="!HAND.includes(status) && status !== model.status">{{ tr.status[status] }}</option>
            </select>
          </label>
          <span class="help" :title="sourceText(model)">{{ tr.sources(model.sources.length) }}</span>
        </div>
      </div>
      <button v-if="connectedPad && !recordingNow" type="button" class="primary" :disabled="busy" :title="ux.record.tip" @click="startRecording">● {{ ux.record.open }}</button>
      <MoreMenu>
        <button type="button" :title="tr.tips.editDetails" @click="editingDetails = true">{{ ux.editDetails }}</button>
        <button v-if="live?.here" type="button" :title="ux.record.captureTip" @click="emit('capture', live.layout.id, live.pad.index)">{{ ux.record.capture }}</button>
        <button type="button" :title="tr.tips.loadSeedOne" :disabled="busy" @click="emit('loadSeed', model.id)">{{ tr.loadSeedOne }}</button>
        <button v-if="db.models.length > 1" type="button" :title="ux.merge.tip" @click="merging = true">{{ ux.merge.open }}</button>
        <template v-if="shown">
          <hr>
          <button type="button" :title="tr.tips.exportFile" @click="exportFile">{{ ux.exportFile }}</button>
          <button type="button" :disabled="busy" :title="tr.tips.importFile" @click="fileInput?.click()">{{ ux.importFile }}</button>
          <button type="button" :disabled="busy" :title="tr.tips.portableExport" @click="emit('exportPortable', model.id)">{{ ux.exportController }}</button>
          <button type="button" :disabled="busy" :title="tr.tips.portableImportController" @click="portableInput?.click()">{{ ux.importController }}</button>
        </template>
      </MoreMenu>
      <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="importFile">
      <input ref="portableInput" type="file" accept=".json,application/json" hidden @change="importPortableFile">
    </div>

    <RecordPanel v-if="recordingNow" :key="recordingNow.layout.id" :inputs="toRecord" :layout="recordingNow.layout" :where="shownText" :pad="recordingNow.pad" :sys="sys" :busy="busy"
      @pause="(on, pad) => emit('pause', on, pad)" @asks="(id) => (selected = id)" @save="saveRecording" @close="recording = false"
      @capture="emit('capture', recordingNow.layout.id, recordingNow.pad.index)">
      <template #drawing><Live><div class="drawing" v-html="svg" /></Live></template>
    </RecordPanel>
    <template v-else>

    <div class="layout-bar">
      <span class="label" :title="tr.tips.showLayout">{{ ux.mappingFor }}</span>
      <select v-if="allLayouts.length" :value="shown?.id" :aria-label="tr.shownLayout" :title="tr.tips.showLayout" @change="picked = ($event.target as HTMLSelectElement).value">
        <option v-for="{ l, c } in allLayouts" :key="l.id" :value="l.id">{{ usedHere.has(l.id) ? `● ${ux.connectedPill} · ${layoutLabel(l, c)}` : layoutLabel(l, c) }}</option>
      </select>
      <span v-else class="muted grow">{{ ux.noLayouts }}</span>
      <span v-if="live?.here" class="pill live" :title="tr.liveFrom(live.pad.info.name ?? live.pad.id)">{{ ux.liveNow }}</span>
      <span v-else-if="live" class="pill close" :title="ux.elsewhereTip(here)">{{ ux.elsewherePill }}</span>
      <template v-if="shown && inputs.length">
        <span class="small muted" :title="tr.tips.progress">{{ ux.mappedOf(mappedCount, inputs.length) }}</span>
        <span class="progress" aria-hidden="true"><i :style="{ width: `${Math.round(100 * mappedCount / inputs.length)}%` }" /></span>
      </template>
      <span v-if="guessedIn(shown).length" class="small muted" :title="ux.toConfirmTip">{{ ux.toConfirm(guessedIn(shown).length) }}</span>
      <button v-if="shown && shown.status !== 'shipped'" type="button" :disabled="busy" :title="tr.tips.ship" @click="ship(shown, true)">🚀 {{ ux.notInGame }}</button>
      <button v-else-if="shown && gameBehind" type="button" class="primary" :disabled="busy" :title="tr.tips.shipChanges" @click="ship(shown, true)">🚀 {{ tr.shipChanges }}</button>
    </div>
    <p v-if="fileNote" class="callout info small" role="status" style="margin-bottom: 14px">{{ fileNote }}
      <button type="button" class="sm ghost" :aria-label="tr.closeDialog" :title="tr.closeDialog" @click="fileNote = ''">✕</button></p>

    <div class="spread" style="margin-bottom: 14px">
      <div class="seg" role="tablist">
        <button type="button" role="tab" :aria-selected="view === 'inputs'" :title="ux.viewInputsTip" :class="{ on: view === 'inputs' }" @click="view = 'inputs'">{{ ux.viewInputs(inputs.length) }}</button>
        <button type="button" role="tab" :aria-selected="view === 'layouts'" :title="ux.viewLayoutsTip" :class="{ on: view === 'layouts' }" @click="view = 'layouts'">{{ ux.viewLayouts(allLayouts.length) }}</button>
        <button type="button" role="tab" :aria-selected="view === 'issues'" :title="ux.viewIssuesTip" :class="{ on: view === 'issues' }" @click="view = 'issues'">{{ ux.viewIssues(issues.length) }}</button>
      </div>
    </div>

    <div v-if="live && !live.here" class="callout warn row" role="status" style="margin-bottom: 14px">
      <span class="grow">{{ ux.elsewhereNote(layoutSystem(live.layout), here) }}</span>
      <button v-if="layoutHereFor(live.pad)" type="button" class="sm" :title="ux.elsewhereShowTip" @click="picked = layoutHereFor(live.pad)!.id">{{ ux.elsewhereShow }}</button>
      <button v-else type="button" class="sm" :disabled="busy" :title="ux.record.tip" @click="startRecording">● {{ ux.record.open }}</button>
    </div>
    <p v-if="strayPad && !live" class="callout warn" style="margin-bottom: 14px">{{ tr.noLayoutForPad(strayPad.info.name ?? strayPad.id) }}</p>

    <!-- Inputs and their channels in the layout shown. -->
    <div v-if="view === 'inputs'" class="workspace">
      <aside class="side"><Live>
        <div class="panel">
          <div class="panel-head">
            <h3>{{ ux.drawingTitle }}</h3>
            <button v-if="!remoteHand && !xboxParts && !hotas" type="button" class="sm" :disabled="!inputs.length" :title="tr.tips.editDrawing" @click="editingDrawing = true">✎ {{ ux.editDrawing }}</button>
          </div>
          <div class="panel-body">
            <div class="drawing" :title="tr.tips.drawing" @click="pickOnDrawing" v-html="svg" />
          </div>
        </div>
        <div v-if="live && gameControls" class="panel">
          <div class="panel-head">
            <h3>{{ ux.gameViewTitle }}</h3>
            <span class="small muted help" :title="ux.gameViewHelp">{{ ux.gameViewWhat }}</span>
          </div>
          <div class="panel-body game-view">
            <SetupSticks :mode="ACTION_MODE" :controls="gameControls" :set="gameBound" />
            <div v-if="gameAux.length" class="game-aux">
              <span v-for="a in gameAux" :key="a.name" class="pill plain" :title="ux.gameAuxTip"><AuxDemo :name="a.name" :value="a.now" /> {{ actionName(a.name) }} <b>{{ a.value }}</b></span>
            </div>
            <p v-if="!CONTROL_NAMES.some((n) => gameBound[n])" class="small muted">{{ ux.gameViewNone }}</p>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head">
            <h3>{{ live ? tr.liveChannels(live.pad.info.name ?? '') : ux.liveTitle }}</h3>
            <span v-if="live" class="pill live" :title="tr.liveFrom(live.pad.info.name ?? live.pad.id)">{{ ux.liveNow }}</span>
          </div>
          <div class="panel-body">
            <template v-if="liveChannels.length">
              <div class="channels-grid">
                <component :is="live ? 'button' : 'div'" v-for="c in liveChannels" :key="c.i" :type="live ? 'button' : undefined"
                  :class="['chan', { lit: c.moved, unmapped: !c.mapped, hover: hoveredChannels.has(c.i) }]" :title="live ? (c.mapped ? tr.tips.editChannel(c.name, c.mapped) : tr.tips.pickInput(c.name)) : (c.mapped ?? tr.notMapped)"
                  @click="live && openChannel(c.i)">
                  <span class="top"><span>{{ c.name }}</span><span class="v">{{ c.value.toFixed(2) }}</span></span>
                  <span :class="['who', { none: !c.mapped }]">{{ c.mapped ?? tr.notMapped }}</span>
                  <span class="meter"><i :style="meter(c.value, c.button)" /></span>
                </component>
              </div>
              <p v-if="live" class="small muted">{{ ux.channelsHelp }}</p>
              <p v-if="everUnmapped.size" class="callout warn small">{{ tr.unmappedNote(everUnmapped.size) }}</p>
            </template>
            <p v-else class="small muted">{{ ux.connectToSee }}</p>
          </div>
        </div>
      </Live></aside>


      <div class="panel">
        <div class="panel-head">
          <h3>{{ tr.inputs(inputs.length) }}</h3>
          <span class="row">
            <span class="small muted help" :title="tr.mapHelp">{{ ux.whatIsThis }}</span>
            <button type="button" class="sm" :disabled="busy" :title="ux.copyTip" @click="copying = true">⧉ {{ ux.copyOpen }}</button>
            <button v-if="inputs.length" type="button" class="sm danger" :disabled="busy" :title="ux.deleteAllTip" @click="removeAllInputs">🗑 {{ ux.deleteAll }}</button>
          </span>
        </div>
        <div v-if="model.type === 'radio' && mappedCount < inputs.length" class="panel-body" style="padding-bottom: 0"><p class="callout info small">{{ tr.radioChannels }}</p></div>
        <div v-if="!inputs.length" class="panel-body"><div class="empty"><span>{{ ux.noInputs }}</span></div></div>
        <div v-else class="inputs-table">
          <table>
            <thead><tr>
              <th :title="ux.colInputNameTip">{{ ux.colInputName }}</th>
              <th :title="tr.tips.channelCol + '\n' + ux.mapStatusTip">{{ tr.colChannelHere }}</th>
              <th :title="Object.values(tr.kindTips).join('\n')">{{ tr.colKindAll }}</th>
              <th :title="tr.tips.addAction">{{ tr.actions }}</th>
              <th :title="ux.colInputStatusTip + '\n' + tr.tips.status">{{ ux.colInputStatus }}</th>
              <th />
            </tr></thead>
            <tbody>
              <!-- Each row on its own: lighting one up renders the rows, not the page. -->
              <Live v-for="i in inputs" :key="i.id"><tr :id="`in-${i.id}`" :class="['click', { lit: lit.has(i.id), sel: selected === i.id, hover: hovered === i.id }]"
                :title="tr.tips.editInput" @click="open = i.id" @mouseenter="hovered = i.id" @mouseleave="hovered = undefined">
                <td><strong>{{ i.label }}</strong><div v-if="i.where" class="sub">{{ i.where }}</div></td>
                <td>
                  <div class="map-cell" :title="elsewhere(i.id)">
                    <div v-if="channelsOf(i.id)" class="map-on">
                      <code>{{ channelsOf(i.id) }}</code>
                      <StatusPill :status="mapStatus(i.id)!" :sources="mapSources(i.id)" />
                    </div>
                    <div v-else class="map-on">
                      <span class="none">{{ tr.notMapped }}</span>
                      <span v-if="hintFor(i.id)" class="suggest small" :title="ux.hintsHelp" @click.stop>
                        {{ ux.hintHere(channelName(hintFor(i.id)!.channel), hintFor(i.id)!.installs) }}
                        <button type="button" class="sm" :disabled="busy" :title="tr.tips.useHint" @click="useHints([hintFor(i.id)!])">{{ ux.useHint }}</button>
                      </span>
                    </div>
                    <template v-if="shown || strayPad">
                      <button v-if="channelsOf(i.id)" type="button" class="icon" :title="tr.tips.map" :aria-label="ux.change" @click.stop="open = i.id">✎</button>
                      <button v-else type="button" class="sm primary" :title="tr.tips.map" @click.stop="open = i.id">{{ tr.mapButton }}</button>
                    </template>
                  </div>
                </td>
                <td><span :title="tr.kindTips[i.kind]">{{ tr.kinds[i.kind] }}<span v-if="i.positions"> · {{ i.positions }}</span></span>
                  <div v-if="letGoOf(i)" class="sub" :title="tr.tips.letGo">{{ letGoText(letGoOf(i)) }}</div></td>
                <td @click.stop>
                  <div class="row" style="gap: 4px">
                    <ActionChip v-for="a in i.actions" :key="a.name" :input="i" :action="a" :part="parts.get(i.id)" :title="sourceText(a)" @change="addAction(i, $event)" @drop="dropAction(i, a.name)" />
                    <AddAction :input="i" :part="parts.get(i.id)" label="＋" @add="addAction(i, $event)" />
                  </div>
                </td>
                <td><StatusPill :status="i.status" :sources="i.sources" /></td>
                <td class="actions" @click.stop>
                  <button type="button" class="icon" :title="tr.tips.editInput" :aria-label="tr.edit" @click="open = i.id">✎</button>
                  <button type="button" class="icon danger" :title="tr.tips.removeInput" :aria-label="tr.remove" @click="ask(ux.removeInput(i.label)) && emit('remove', 'input', i.id)">🗑</button>
                </td>
              </tr></Live>
            </tbody>
          </table>
        </div>
        <div v-if="hints.length > 1" class="panel-body hints" style="border-top: 1px solid var(--line)">
          <div class="spread">
            <span class="small">{{ ux.hintsAll(hints.length, hints.reduce((n, h) => Math.max(n, h.installs), 0)) }}</span>
            <button type="button" class="sm primary" :disabled="busy" :title="ux.useAllHintsTip" @click="useHints(hints)">{{ ux.useAllHints(hints.length) }}</button>
          </div>
        </div>
        <div v-if="newInputHints.length" class="panel-body hints" style="border-top: 1px solid var(--line)">
          <div class="spread">
            <span class="small">{{ ux.hintsNew(newInputHints.map((h) => `${actionName(h.action)} (${channelName(h.channel)})`).join(', ')) }}</span>
            <button type="button" class="sm" :disabled="busy" :title="tr.tips.useHints" @click="useHints(newInputHints)">{{ ux.addHintInputs(newInputHints.length) }}</button>
          </div>
        </div>
        <div class="panel-body" style="border-top: 1px solid var(--line)">
          <form class="row" @submit.prevent="addInput">
            <input v-model="newInput.label" maxlength="200" :placeholder="tr.newInputExample" :aria-label="tr.newInput" class="grow" style="min-width: 160px">
            <select v-model="newInput.kind" :aria-label="tr.kind" :title="tr.kindTips[newInput.kind]"><option v-for="k in INPUT_KINDS" :key="k" :value="k">{{ tr.kinds[k] }}</option></select>
            <button type="submit" :disabled="!newInput.label.trim()" :title="tr.tips.newInput">＋ {{ ux.addInput }}</button>
          </form>
          <p class="small faint">{{ tr.inputsHelp }}</p>
        </div>
      </div>
    </div>

    <!-- Connections, and how each browser reads the controller on each. -->
    <div v-else-if="view === 'layouts'" class="stack">
      <p class="lede">{{ ux.layoutsLede }}</p>
      <div v-if="!connections.length" class="empty"><span>{{ ux.noConnections }}</span></div>
      <div v-for="c in connections" :key="c.id" class="panel">
        <div class="panel-head">
          <div class="row">
            <h3>{{ tr.connectionKinds[c.kind] }}<span v-if="c.via" class="muted"> · {{ c.via }}</span></h3>
            <StatusPill :status="c.status" :sources="c.sources" />
          </div>
          <button type="button" class="icon danger" :title="tr.tips.removeConnection" :aria-label="tr.remove" @click="ask(tr.removeConnection) && emit('remove', 'connection', c.id)">🗑</button>
        </div>
        <div class="panel-body">
          <p v-if="c.notes" class="small muted">{{ c.notes }}</p>
          <p v-if="!layoutsOf(c.id).length" class="small muted">{{ ux.noLayoutsHere }}</p>
          <div v-for="l in layoutsOf(c.id)" :key="l.id" :class="['layout-card', { shown: shown?.id === l.id }]">
            <div class="spread">
              <div class="row">
                <strong>{{ layoutSystem(l) }}</strong>
                <StatusPill :status="l.status" :sources="l.sources" />
                <span v-if="fitOf(l)" :class="['pill', fitPill(fitOf(l)!).cls]" :title="fitPill(fitOf(l)!).tip">{{ fitPill(fitOf(l)!).text }}</span>
                <span v-if="shown?.id === l.id" class="pill plain" :title="ux.onDrawingTip">{{ tr.onDrawing }}</span>
              </div>
              <div class="row">
                <button v-if="shown?.id !== l.id" type="button" class="sm" :title="tr.tips.showLayout" @click="picked = l.id; view = 'inputs'">{{ ux.useLayout }}</button>
                <button v-for="p in padsFor(l)" :key="p.index" type="button" class="sm" :title="tr.tips.captureWith" @click="emit('capture', l.id, p.index)">{{ tr.captureWith(p.info.name ?? p.key) }}</button>
                <button v-if="systemOf(l)" type="button" class="sm" :disabled="busy" :title="ux.onlySystemTip" @click="onlyHere(l)">{{ ux.onlySystem(systemText(systemOf(l)!)) }}</button>
                <button v-if="l.status !== 'shipped'" type="button" class="sm" :title="tr.tips.ship" @click="ship(l, true)">🚀 {{ tr.ship }}</button>
                <template v-else>
                  <button v-if="layoutBehind(l)" type="button" class="sm primary" :disabled="busy" :title="tr.tips.shipChanges" @click="ship(l, true)">🚀 {{ tr.shipChanges }}</button>
                  <button type="button" class="sm" :disabled="busy" :title="tr.tips.unship" @click="ship(l, false)">{{ tr.unship }}</button>
                </template>
                <button type="button" class="icon" :title="tr.tips.editMatch" :aria-label="tr.editMatch" @click="startMatch(l)">✎</button>
                <button type="button" class="icon danger" :title="tr.tips.removeLayout" :aria-label="tr.remove" @click="ask(tr.removeLayout) && emit('remove', 'layout', l.id)">🗑</button>
              </div>
            </div>
            <LayoutFor :layout="l" :model-id="modelId" :seen="seen" :pads="pads" :here="fitOf(l) === 'used'" :busy="busy" @save="(x) => emit('save', 'layout', x)" />
            <div v-if="joinable(l).length" class="row">
              <button v-for="x in joinable(l)" :key="x.l.id" type="button" class="sm" :disabled="busy" :title="ux.joinTip" @click="join(l, x)">⇄ {{ ux.join(layoutLabel(x.l, x.c)) }}</button>
            </div>
            <p v-for="x in disagreeing(l)" :key="x.with" class="callout warn small" :title="ux.disagreesTip">{{ ux.disagrees(x.with, x.inputs) }}</p>
            <code class="small faint" :title="tr.tips.editMatch">{{ matchText(l) }}</code>
            <p v-if="l.status !== 'shipped'" class="small muted">{{ ux.notShipped }}</p>
            <p v-else-if="layoutBehind(l)" class="small muted">{{ ux.gameBehind }}</p>
            <p v-if="l.notes" class="small muted">{{ l.notes }}</p>
            <details :open="l.channels.length <= 8">
              <summary>{{ tr.layoutChannels(l.channels.length) }}</summary>
              <ul class="channel-list">
                <li v-for="ch in [...l.channels].sort((a, b) => a.channel - b.channel)" :key="`${ch.channel}-${ch.input}-${ch.hat ?? ''}`">
                  <code>{{ l.match.axes !== undefined && ch.channel >= l.match.axes ? t.inputNames.button(ch.channel - l.match.axes + 1) : t.inputNames.axis(ch.channel + 1) }}</code>
                  <span>{{ inputLabel(ch.input) }}</span><span v-if="ch.sign === -1" class="small muted">({{ tr.inverted }})</span><span v-if="ch.hat" class="small muted">({{ tr.hat }} {{ ch.hat }})</span>
                  <StatusPill :status="ch.status" :sources="ch.sources" />
                  <button type="button" class="icon" :aria-label="tr.remove" :title="tr.tips.dropChannel" @click="dropChannel(l, ch)">✕</button>
                </li>
                <li v-if="!l.channels.length" class="muted">{{ tr.noChannels }}</li>
              </ul>
            </details>
            <p v-if="!padsFor(l).length" class="small faint">{{ fitOf(l) ? ux.captureThere(layoutSystem(l)) : tr.connectToCapture }}</p>
          </div>
        </div>
      </div>
      <div><button type="button" :title="tr.tips.addConnection" @click="addingConnection = true">＋ {{ tr.addConnection }}</button></div>
    </div>

    <!-- Known issues for this controller. -->
    <div v-else class="stack">
      <div v-if="!issues.length" class="empty"><span>{{ tr.noIssues }}</span></div>
      <div v-for="i in issues" :key="i.id" class="card">
        <div class="row">
          <strong :class="{ fixed: i.state === 'fixed' }">{{ i.title }}</strong>
          <span class="pill plain" :title="ux.issueStateTips[i.state]">{{ tr.issueStates[i.state] }}</span>
          <span v-if="issuesHere.has(i.id)" class="pill here" :title="ux.appliesHereTip">{{ tr.appliesHere }}</span>
        </div>
        <p v-if="i.details" class="small muted">{{ i.details }}</p>
        <div class="row">
          <a v-if="i.url" :href="i.url" target="_blank" rel="noopener noreferrer" class="small">{{ tr.link }} ↗</a>
          <span class="grow" />
          <button type="button" class="sm ghost" :title="tr.tips.editIssue" @click="editingIssue = i">{{ tr.edit }}</button>
        </div>
      </div>
      <div><button type="button" :title="tr.tips.addIssue" @click="editingIssue = 'new'">＋ {{ tr.addIssue }}</button></div>
      <p class="small faint">{{ ux.issuesElsewhere }}</p>
    </div>
    </template>
    <MergeDialog v-if="merging" :db="db" :model-id="modelId" :busy="busy" @done="(into, map, mappingsFrom) => emit('merge', into, map, mappingsFrom)" @close="merging = false" />
    <CopyDialog v-if="copying" :db="db" :model-id="modelId" :busy="busy" :target="shown && { layout: shown, text: shownText }"
      :others="otherLayouts.map(({ l, c }) => ({ layout: l, text: layoutLabel(l, c) }))"
      @inputs="(list) => emit('saveMany', list.map((i) => ['input', i]))" @mappings="(l) => emit('save', 'layout', l)" @close="copying = false" />
    <IssueDialog v-if="editingIssue" :db="db" :busy="busy" :issue="editingIssue === 'new' ? null : editingIssue" :model-id="modelId" :sys="sys"
      @save="(i) => { emit('save', 'issue', i); editingIssue = null; }" @close="editingIssue = null" />

    <DrawingEditor v-if="editingDrawing && model" :type="model.type" :model-name="model.name" :inputs="inputs" :busy="busy"
      @save-many="(list) => emit('saveMany', list)" @close="editingDrawing = false" />
    <InputDialog
      v-if="openInput"
      :key="openInput.id"
      :input="openInput" :inputs="inputs" :model-name="model.name"
      :layout="shown" :layout-text="shownText" :pad="live?.pad" :here="!!live?.here" :stray-pad="strayPad ?? undefined"
      :sys="sys" :busy="busy" :part="parts.get(openInput.id)"
      :suggest="hintFor(openInput.id) ? { channel: channelName(hintFor(openInput.id)!.channel), installs: hintFor(openInput.id)!.installs } : undefined"
      @use-suggestion="hintFor(openInput.id) && useHints([hintFor(openInput.id)!])"
      @save="(k: RecordKind, r: AnyRecord) => emit('save', k, r)"
      @pause="(on: boolean, pad: number) => emit('pause', on, pad)"
      @layout-here="layoutHere"
      :from-channel="openedFrom === null ? undefined : channelName(openedFrom)"
      @other-input="otherInput"
      @close="open = null"
    />

    <Modal v-if="chan !== null && chanInfo" ref="chanModal" :title="ux.whichOn(chanInfo.name)" :subtitle="shownText" @close="chan = null">
      <p class="small muted">{{ ux.whichOnHelp }}</p>
      <div v-if="chanHeld.length" class="row">
        <button v-for="i in chanHeld" :key="i.id" type="button" class="sm" :title="tr.tips.editInput" @click="editHeld(i.id)">✎ {{ ux.configure(i.label) }}</button>
      </div>
      <div class="fields">
        <label class="field full" :title="tr.tips.whichInput">{{ tr.input }}
          <select v-model="chanForm.input">
            <option value="">{{ tr.newInputOption }}</option>
            <option v-for="i in inputs" :key="i.id" :value="i.id">{{ i.label }}{{ channelsOf(i.id) ? ` (${channelsOf(i.id)})` : '' }}</option>
          </select>
        </label>
        <template v-if="!chanForm.input">
          <label class="field">{{ tr.name }} <input v-model="chanForm.label" maxlength="200" :placeholder="tr.newInputExample"></label>
          <label class="field" :title="tr.kindTips[chanForm.kind]">{{ tr.kind }}
            <select v-model="chanForm.kind"><option v-for="k in INPUT_KINDS" :key="k" :value="k" :title="tr.kindTips[k]">{{ tr.kinds[k] }}</option></select></label>
        </template>
        <label v-if="!chanInfo.button" class="check full" :title="tr.tips.invert"><input v-model="chanForm.invert" type="checkbox"> {{ tr.invert }}</label>
      </div>
      <p v-if="chanOthers.length && !chanOthers.includes(inputs.find((x) => x.id === chanForm.input)?.label ?? '')" class="callout warn small">
        {{ tr.replaces(chanInfo.name, chanOthers.join(', ')) }}</p>
      <p class="row small" role="status">
        <span :class="['pill', everMoved.has(chan) ? 'tested' : 'guessed']" :title="ux.toConfirmTip">{{ everMoved.has(chan) ? tr.confirmedPill : tr.notConfirmedPill }}</span>
        <span class="muted">{{ everMoved.has(chan) ? tr.savesTested(chanInfo.name) : live?.here ? tr.savesGuessed(chanInfo.name) : ux.savesGuessedElsewhere }}</span>
      </p>
      <template #footer>
        <button type="button" class="ghost" :title="tr.tips.cancel" @click="chanModal?.close()">{{ tr.cancel }}</button>
        <button type="button" class="primary" :disabled="busy || (!chanForm.input && !chanForm.label.trim())" :title="tr.tips.saveMapping" @click="saveChannelPick">{{ tr.saveMapping(chanInfo.name) }}</button>
      </template>
    </Modal>

    <Modal v-if="editingDetails" ref="detailsModal" :title="ux.detailsTitle" :subtitle="ux.detailsHelp" @close="editingDetails = false">
      <div class="fields">
        <label class="field">{{ tr.name }} <input v-model="form.name" maxlength="200"></label>
        <label class="field">{{ tr.maker }} <input v-model="form.maker" maxlength="200"></label>
        <label class="field" :title="tr.tips.type">{{ tr.type }} <select v-model="form.type"><option v-for="ty in CONTROLLER_TYPES" :key="ty" :value="ty">{{ TYPE_ICON[ty] }} {{ t.controllerTypes[ty] }}</option></select></label>
        <label class="field" :title="tr.tips.status">{{ tr.statusLabel }} <select v-model="form.status"><option v-for="st in FACT_STATUSES" :key="st" :value="st" :disabled="!HAND.includes(st) && st !== model.status">{{ tr.status[st] }}</option></select><span class="small muted">{{ ux.statusHand }}</span></label>
        <label class="field full">{{ tr.notes }} <textarea v-model="form.notes" rows="3" maxlength="4000" /></label>
      </div>
      <div class="part">
        <h4>{{ ux.photo }}</h4>
        <img v-if="model.image" class="photo" :src="api.imageUrl(model.id, model.image.updatedAt)" :alt="tr.photoOf(model.name)">
        <div class="row">
          <label class="file" :title="tr.tips.photo">{{ model.image ? tr.replacePhoto : tr.addPhoto }} <input type="file" accept="image/*" @change="pickImage"></label>
          <button v-if="model.image" type="button" class="danger" :title="tr.tips.removePhoto" @click="emit('image', null, model.id)">{{ tr.removePhoto }}</button>
        </div>
        <p class="small faint">{{ tr.photoHelp }}</p>
      </div>
      <div class="part">
        <h4>{{ ux.dangerZone }}</h4>
        <div><button type="button" class="danger" :title="tr.tips.removeModel" @click="removeModel">{{ ux.removeController }}</button></div>
      </div>
      <template #footer>
        <button type="button" class="ghost" :title="tr.tips.cancel" @click="detailsModal?.close()">{{ tr.cancel }}</button>
        <button type="button" class="primary" :disabled="busy" :title="tr.tips.saveModel" @click="saveModel">{{ tr.save }}</button>
      </template>
    </Modal>

    <Modal v-if="matchLayout" ref="matchModal" :title="tr.editMatch" :subtitle="tr.tips.editMatch" wide @close="editMatch = null">
      <textarea v-model="matchJson" rows="12" class="mono" :aria-label="tr.editMatch" />
      <template #footer>
        <button type="button" class="ghost" :title="tr.tips.cancel" @click="matchModal?.close()">{{ tr.cancel }}</button>
        <button type="button" class="primary" :disabled="busy" :title="tr.tips.saveMatch" @click="saveMatch(matchLayout)">{{ tr.save }}</button>
      </template>
    </Modal>

    <NewControllerDialog v-if="addingConnection" :title="tr.addConnection" :subtitle="model.name" :submit="tr.add" :busy="busy" ask-connection
      @done="addConnection" @close="addingConnection = false" />
  </div>
  <div v-else class="empty"><span>{{ tr.notFound }}</span></div>
</template>
