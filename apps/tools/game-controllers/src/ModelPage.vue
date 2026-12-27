<script setup lang="ts">
// One controller: its details and picture, then a table for each layout (one way it connects) with its
// inputs, what they do, and the channel each arrives on in every browser mapping (LayoutTable.vue);
// and its known issues.
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import {
  ACTION_MODE, FACT_STATUSES, INPUT_KINDS, inputsOf, isTrusted, slug, type BrowserMapping, type ChannelFact, type ControllerDb, type ControllerLayout,
  type FactStatus, type KnownInput, type KnownIssue, type MappingFor, type Source,
} from '@f-light/core/controllers/db';
import { asAnyBrowser, gameIsCurrent, withoutRepeats, type AnyRecord, type RecordKind } from '@f-light/core/controllers/edit';
import { gamepadParts, isXboxStyle } from '@f-light/core/controllers/gamepadParts';
import { layoutLike } from '@f-light/core/controllers/merge';
import { controllerSvg, type LiveValue } from '@f-light/core/controllers/drawing';
import { anyBrowserMapping, isAnyBrowser, mappingsOf, resolvedChannels, sameAsAnyBrowser } from '@f-light/core/controllers/layouts';
import { controlsFromMapping, isForHere, isNamed, issuesFor, scoreMapping } from '@f-light/core/controllers/match';
import { systemFromSummary, type SystemInfo } from '@f-light/core/controllers/system';
import {
  AUX_CONTROLS, AUX_NAMES, CONTROL_NAMES, hatDirection, isInputName, readControls, type AuxName, type InputName, type SwitchSteps,
} from '@f-light/core/input';
import AuxDemo from '@web/ui/AuxDemo.vue';
import { auxValue } from '@web/ui/auxValue';
import SetupSticks from '@web/ui/SetupSticks.vue';
import { CONTROLLER_TYPES } from '@f-light/core/profile';
import { t } from './i18n';
import { api, shrinkImage, type Seen } from './api';
import { channelsFromProfile, profileFromMapping, type SetupChannel } from '@f-light/core/controllers/files';
import { readControllerFile } from '@f-light/core/profile';
import { downloadController } from '@web/ui/controllerFile';
import type { LivePad } from './livePads';
import { appSource, newLayout, newMapping, ownerSource, starterInputs, testedByMe, whenAny, whenHere, withAction, withFacts } from './records';
import ChannelDialog from './ChannelDialog.vue';
import InputDialog from './InputDialog.vue';
import LayoutTable, { type ColumnAction } from './LayoutTable.vue';
import MappingDialog from './MappingDialog.vue';
import Live from '@web/ui/Live.vue';
import { usePadValues } from './padValues';
import CopyDialog from './CopyDialog.vue';
import LayoutNames from './LayoutNames.vue';
import DrawingEditor from './DrawingEditor.vue';
import { gamepadSvg } from '@f-light/core/controllers/gamepadSvg';
import { hotasParts, isHotasOne } from '@f-light/core/controllers/hotasParts';
import { hotasSvg } from '@f-light/core/controllers/hotasSvg';
import { joyconKind, joyconParts } from '@f-light/core/controllers/joyconParts';
import { joyconSvg } from '@f-light/core/controllers/joyconSvg';
import { isSwitchPro, switchProParts } from '@f-light/core/controllers/switchProParts';
import { switchProSvg } from '@f-light/core/controllers/switchProSvg';
import { remoteHandOf, remoteSvg } from './remoteSvg';
import Modal from './Modal.vue';
import IssueDialog from './IssueDialog.vue';
import MoreMenu from './MoreMenu.vue';
import RecordPanel from './RecordPanel.vue';
import MergeDialog from './MergeDialog.vue';
import NewControllerDialog from './NewControllerDialog.vue';
import { TYPE_ICON, actionGroup, actionName, actionText, channelName as nameOf, layoutName, mappingLabel, meter, sourceText, systemText, whenText, type PickedAction } from './ui';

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
  /** Capture an input into this mapping, made first when it is new. */
  capture: [mapping: BrowserMapping, pad: number];
  image: [blob: Blob | null, modelId: string];
  pause: [on: boolean, pad: number];
  /** Load the looked-up data for this controller only. */
  loadSeed: [modelId: string];
  /** The connected controller this page reads, if any: it does not move the focus here. */
  live: [pad: number | null];
  /** This controller is the same as into: inputs says which input is which. */
  merge: [into: string, inputs: Record<string, string | null>, mappingsFrom?: string];
  removeInputs: [ids: string[]];
  /** Saves these mappings, then removes the ones gone. */
  replaceMappings: [list: BrowserMapping[], gone: string[]];
  /** Saves these, and puts the controller into the game's files as it is then. */
  toGame: [modelId: string, list: [RecordKind, AnyRecord][]];
  'exportPortable': [modelId: string];
  'importPortable': [text: string, modelId: string];
}>();
const tr = t.controllerDb;
const ux = tr.ux;
const mx = ux.mapping;
const values = usePadValues();
const view = ref<'inputs' | 'issues'>('inputs');
/** The statuses the owner can pick by hand; tested comes from the capture, shipped from Ship. */
const HAND: FactStatus[] = ['guessed', 'looked_up'];
const ask = (q: string) => window.confirm(q);

const model = computed(() => props.db.models.find((m) => m.id === props.modelId));
const inputs = computed(() => inputsOf(props.db, props.modelId));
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

// --- The layouts, one at a time: the one picked, else the connected controller's, else the first.
const layouts = computed(() => props.db.layouts.filter((l) => l.modelId === props.modelId));
const labelOf = (m: BrowserMapping) => { const l = layouts.value.find((x) => x.id === m.layoutId); return l ? mappingLabel(l, m) : whenText(m.when); };
/** Every mapping of this controller that may read a connected one, the best first, as the game would pick. */
const fits = computed(() => props.pads.flatMap((pad) => layouts.value.flatMap((layout) => props.db.mappings.flatMap((mapping) => {
  const fit = mapping.layoutId === layout.id ? scoreMapping(layout, mapping, pad, props.sys) : null;
  return fit ? [{ pad, layout, mapping, score: fit.score, here: isForHere(fit), exact: fit.quality === 'exact' }] : [];
}))).sort((a, b) => b.score - a.score));
/** A connected controller this one goes by the name of, though no mapping may read it here. */
const named = (list: ControllerLayout[]) => {
  for (const layout of list) { const pad = props.pads.find((p) => isNamed(layout, p)); if (pad) return { pad, layout }; }
  return null;
};
const picked = ref<string | null>(null);
const layout = computed(() => layouts.value.find((l) => l.id === picked.value) ?? fits.value[0]?.layout ?? named(layouts.value)?.layout ?? layouts.value[0] ?? null);
const mappings = computed(() => (layout.value ? mappingsOf(props.db, layout.value.id) : []));
/** The connected controller, read through the layout shown. here: by a mapping for this browser; else
 *  what moves shows, but tests nothing. */
const live = computed(() => {
  const fit = fits.value.find((f) => f.layout.id === layout.value?.id);
  return fit ? { pad: fit.pad, mapping: fit.mapping, here: fit.here } : null;
});
const strayPad = computed(() => (live.value || !layout.value ? null : named([layout.value])?.pad ?? null));
/** The column on the drawing: what reads the connected controller, else the one for this browser. */
const shown = computed(() => live.value?.mapping
  ?? mappings.value.find((m) => m.when.browser !== undefined && [props.sys.engine, props.sys.browser].includes(m.when.browser) && (m.when.os ?? props.sys.os) === props.sys.os)
  ?? mappings.value[0] ?? null);
/** What it reads: its own channels, and those from the mapping for any browser. */
const reads = computed(() => (shown.value ? resolvedChannels(props.db, shown.value) : []));
const here = systemText(props.sys);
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
  const channelRest = new Map((live.value ? reads.value : []).map((c) => [c.channel, c.rest]));
  v.forEach((x, i) => {
    const r = channelRest.get(i) ?? (i >= pad.axes ? 0 : rest[i] ?? 0);
    // Off its recorded rest and off where this one rested: a worn stick may rest far from the middle.
    if ((Math.abs(x - r) > 0.3 && Math.abs(x - (rest[i] ?? r)) > 0.3) || now.value - (at[i] ?? 0) < 600) out.add(i);
  });
  return out;
});
const litNow = computed(() => {
  const out = new Set<string>();
  for (const c of live.value ? reads.value : []) if (movedChannels.value.has(c.channel)) out.add(c.input);
  return out;
});
/** The inputs lit for the table: replaced only when they change, so its rows do not re-render
 *  every frame (padValues.ts). */
const lit = shallowRef(new Set<string>());
watch(litNow, (now) => {
  if (now.size !== lit.value.size || [...now].some((id) => !lit.value.has(id))) lit.value = now;
});
/** Raw channels of the connected controller, with what the mapping shown has on them. */
const liveChannels = computed(() => {
  const pad = live.value?.pad ?? strayPad.value;
  const v = pad && values.value.get(pad.index);
  if (!pad || !v) return [];
  const byChannel = new Map<number, string[]>();
  for (const c of live.value ? reads.value : []) byChannel.set(c.channel, [...(byChannel.get(c.channel) ?? []), inputLabel(c.input)]);
  return v.map((x, i) => ({
    i, value: x, button: i >= pad.axes, name: nameOf(i, pad.axes),
    mapped: byChannel.get(i)?.join(', '), moved: movedChannels.value.has(i),
  }));
});
const everUnmapped = reactive(new Set<number>());
/** Channels seen moving on this page: mapping one of them counts as tested here. */
const everMoved = reactive(new Set<number>());
watch(liveChannels, (list) => { for (const c of list) if (c.moved) { if (live.value?.here) everMoved.add(c.i); if (!c.mapped) everUnmapped.add(c.i); } });
// By its id: a save reads everything again, and what was moved still was.
watch(() => shown.value?.id, () => { everUnmapped.clear(); everMoved.clear(); });
const selected = ref<string>();
/** The input under the pointer in the table: lit on the drawing and on its raw channels. */
const hovered = ref<string>();
const hoveredChannels = computed(() => new Set(reads.value.filter((c) => c.input === hovered.value).map((c) => c.channel)));
/** Where each mapped input sits now, read from the connected controller through the mapping
 *  shown, so the drawing moves with it: sticks lean, levers slide, hats point. */
const liveValues = computed(() => {
  const out = new Map<string, LiveValue>();
  const l = live.value;
  const v = l && values.value.get(l.pad.index);
  if (!l || !v) return out;
  for (const c of reads.value) {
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
/** Nintendo Joy-Con controllers (L, R, or pair) are drawn as themselves (joyconSvg.ts). */
const joycon = computed(() => {
  const kind = joyconKind(props.db, props.modelId);
  return kind ? { kind, parts: joyconParts(props.db, props.modelId) } : null;
});
/** The Nintendo Switch Pro Controller is drawn as one (switchProSvg.ts). */
const switchPro = computed(() => (isSwitchPro(props.db, props.modelId) ? switchProParts(props.db, props.modelId) : null));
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
  if (joycon.value) {
    return joyconSvg(joycon.value.kind, inputs.value, joycon.value.parts, actionsText,
      { highlight, selected: selected.value, live: liveValues.value, titles: ux.joyconViews, columns: 1 });
  }
  if (switchPro.value) {
    return switchProSvg(inputs.value, switchPro.value, actionsText,
      { highlight, selected: selected.value, live: liveValues.value });
  }
  return controllerSvg(model.value.type, inputs.value, { highlight, selected: selected.value, live: liveValues.value, style: false });
});

// --- As the game reads it: the default actions through the mapping shown, flown by the game's own code
// (controlsFromMapping, readControls), in Mode 2 as the actions are written, on the game's sticks.
const gameMapping = computed(() => (shown.value ? controlsFromMapping(props.db, shown.value, ACTION_MODE) : {}));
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
const channelsOf = (id: string) => reads.value.filter((c) => c.input === id).map((c) => channelName(c.channel)).join(', ');
function pickOnDrawing(e: MouseEvent) {
  const id = (e.target as Element).closest('[data-input]')?.getAttribute('data-input');
  if (id) { selected.value = id; open.value = id; }
}

// --- Channels players saved in the game (telemetry) that the mapping shown doesn't have yet.
interface Hint { action: InputName; channel: number; sign?: 1 | -1; hat?: 'x' | 'y'; installs: number; input?: KnownInput }
const channelName = (c: number) => nameOf(c, live.value?.pad.axes ?? shown.value?.when.axes ?? 8);
const hints = computed<Hint[]>(() => {
  const m = shown.value;
  if (!m || !props.seen) return [];
  const names = new Set(layout.value?.names);
  const tally = new Map<string, Hint>();
  const setups = props.seen
    .filter((row) => names.has(row.key) || row.ids.some((id) => names.has(id)))
    .flatMap((row) => row.saved)
    .filter((setup) => m.when.axes === undefined || setup.axes === undefined || setup.axes === m.when.axes);
  // Browsers of another engine or OS can number the same controller's channels differently:
  // setups saved on this mapping's system come first, and alone when there are any.
  const here = setups.filter((setup) => sameSystem(setup.browser, m.when));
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
  const held = new Set(reads.value.map((c) => c.channel));
  return [...tally.values()]
    .map((h) => ({ ...h, input: inputs.value.find((i) => i.actions.some((a) => a.name === h.action)) }))
    .sort((a, b) => b.installs - a.installs || a.channel - b.channel)
    // Setups that disagree: keep the channel most setups chose for each action.
    .filter((h, i, list) => list.findIndex((x) => x.action === h.action) === i)
    .filter((h) => !held.has(h.channel) && !(h.input && (m.absent?.includes(h.input.id) || reads.value.some((c) => c.input === h.input!.id))));
});
/** Whether a saved setup's browser ("Edge 159 Windows") is on a mapping's engine and OS. */
function sameSystem(browser: string | undefined, w: MappingFor): boolean {
  const s = systemFromSummary(browser);
  return !!s && (!w.browser || w.browser === s.browser) && (!w.os || w.os === s.os);
}
/** The suggestion for an input with no channel here; the ones for actions no input has. */
const hintFor = (id: string) => hints.value.find((h) => h.input?.id === id);
const hintTexts = computed(() => new Map(hints.value.flatMap((h) => (h.input ? [[h.input.id, { channel: channelName(h.channel), installs: h.installs }] as const] : []))));
const newInputHints = computed(() => hints.value.filter((h) => !h.input));
/** Maps each hint into the mapping shown, as guessed: to the input with that action, or a new one. */
const useHints = (list: Hint[]) => shown.value && mapActions(shown.value, list.map((h) => ({ ...h, input: h.input ?? undefined })),
  (h) => appSource(`telemetry: ${(h as Hint).installs} saved setups, ${h.action} on ${channelName(h.channel)}`));
/** Maps actions to channels in a mapping, as guessed: each to the input that has the action, or to a
 *  new input named after it. */
function mapActions(m: BrowserMapping, list: (SetupChannel | Hint)[], sourceOf: (h: SetupChannel | Hint) => Source) {
  if (!list.length) return;
  const out: [RecordKind, AnyRecord][] = [];
  const facts: ChannelFact[] = [];
  const made: KnownInput[] = [];
  for (const h of list) {
    const src = sourceOf(h);
    let input = ('input' in h ? h.input : undefined) ?? inputs.value.find((i) => i.actions.some((a) => a.name === h.action)) ?? made.find((i) => i.actions.some((a) => a.name === h.action));
    if (!input) {
      const label = actionName(h.action);
      let id = `${props.modelId}/${slug(label)}`;
      while (inputs.value.some((i) => i.id === id) || made.some((i) => i.id === id)) id += '-2';
      const axes = m.when.axes ?? live.value?.pad.axes;
      const kind: KnownInput['kind'] = axes !== undefined && h.channel >= axes ? 'button'
        : actionGroup(h.action) === 'sticks' ? 'stick' : AUX_CONTROLS[h.action as AuxName].kind === 'lever' ? 'slider' : 'switch';
      input = { id, modelId: props.modelId, label, kind, order: inputs.value.length + made.length + 1,
        actions: [{ name: h.action, status: 'guessed', sources: [src] }], status: 'guessed', sources: [src], editedBy: 'owner', updatedAt: 0 };
      made.push(input);
      out.push(['input', input]);
    }
    facts.push({ input: input.id, channel: h.channel, ...(h.hat && { hat: h.hat }), ...(h.sign === -1 && { sign: -1 as const }),
      ...('rest' in h && h.rest !== undefined && { rest: Math.round(h.rest * 1000) / 1000 }), status: 'guessed', sources: [src] });
  }
  out.push(['mapping', withFacts(props.db, m, facts)]);
  emit('saveMany', out);
}

// --- Game controller files: a mapping as a setup the game loads, and a setup read back.
const fileNote = ref('');
function exportFile(m: BrowserMapping) {
  const l = layout.value, c = model.value;
  if (!l || !c) return;
  const key = l.names[0] ?? l.id;
  downloadController(key, profileFromMapping(props.db, m, c, ACTION_MODE), `${c.name} ${key}`);
}
let importInto: string | undefined;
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
  const m = mappings.value.find((x) => x.id === importInto);
  if (!file || !m) return;
  const read = readControllerFile(await file.text(), file.name);
  if (!read?.controller.mapping) { fileNote.value = ux.importUnreadable(file.name); return; }
  const { list, split } = channelsFromProfile(read.controller);
  const name = file.name.slice(0, 80);
  const pad = read.controller.madeOn?.pad;
  const other = pad && ((m.when.axes !== undefined && pad.axes !== m.when.axes) || (m.when.buttons !== undefined && pad.buttons !== m.when.buttons));
  if (other && !ask(ux.importOtherCounts(pad.axes, pad.buttons))) return;
  const axes = m.when.axes ?? pad?.axes ?? 8;
  mapActions(m, list, (h) => ownerSource(`imported ${name}: ${h.action} on ${nameOf(h.channel, axes)}`));
  fileNote.value = ux.imported(list.length, name) + (split.length ? ' ' + ux.importSplit(split.map(actionName).join(', ')) : '');
}

const merging = ref(false);

// --- Recording: every input asked for, one move at a time (RecordPanel.vue), into the mapping for this
// browser and system, or the one for any browser. One not made yet is only once something is saved.
const recording = ref(false);
/** The controller to record, and through which layout: the one shown if it has it. */
const connected = computed(() => {
  const l = layout.value;
  const pad = live.value?.pad ?? strayPad.value;
  if (l && pad) return { pad, layout: l };
  return fits.value[0] ?? named(layouts.value);
});
/** The mappings a recording can go into here, the likeliest first. */
function recordInto(pad: LivePad, l: ControllerLayout): BrowserMapping[] {
  const src = appSource(`connected: ${pad.id.slice(0, 120)}`);
  const any = anyBrowserMapping(props.db, l.id);
  const own = fits.value.find((f) => f.pad === pad && f.layout.id === l.id && f.exact && f.here && !isAnyBrowser(f.mapping.when))?.mapping;
  const forHere = own ?? newMapping(props.db, l.id, whenHere(pad, props.sys), src);
  if (!any) return own ? [own, newMapping(props.db, l.id, whenAny(pad), src)] : [newMapping(props.db, l.id, whenAny(pad), src), forHere];
  // One that says other counts, or is for WebXR, is not read here: it is left alone.
  if (!fits.value.some((f) => f.pad === pad && f.mapping.id === any.id && f.here)) return [forHere];
  // Tested in this browser or one with its engine: recording again is about it, and no other browser's word is lost.
  const made = any.tested && systemFromSummary(`${any.tested.browser} ${any.tested.os}`);
  const madeHere = made && made.os === props.sys.os && made.browser === props.sys.engine;
  return !own && (!any.channels.length || madeHere) ? [any, forHere] : [forHere, any];
}
/** What it asks for: the controller's inputs, or the usual sticks while it has none. */
const toRecord = computed(() => (inputs.value.length || !model.value ? inputs.value : starterInputs(model.value)));
const recordingNow = computed(() => {
  const c = connected.value;
  return recording.value && c && c.layout.id === layout.value?.id ? { ...c, into: recordInto(c.pad, c.layout) } : null;
});
function startRecording(first?: BrowserMapping) {
  const c = connected.value;
  if (!c) return;
  picked.value = c.layout.id;
  recordFirst.value = first?.id;
  if (toRecord.value.length) recording.value = true;
  else emit('capture', recordInto(c.pad, c.layout)[0], c.pad.index);
}
/** The mapping it was asked to record into, from its column's menu. */
const recordFirst = ref<string>();
const into = computed(() => [...recordingNow.value?.into ?? []].sort((a, b) => Number(b.id === recordFirst.value) - Number(a.id === recordFirst.value)));
/** Saves a recording, with the usual sticks it was made of when the controller had no inputs. */
function saveRecording(m: BrowserMapping) {
  const made = inputs.value.length ? [] : toRecord.value.filter((i) => m.channels.some((c) => c.input === i.id));
  emit('saveMany', [...made.map((i): [RecordKind, AnyRecord] => ['input', i]), ['mapping', m]]);
  recording.value = false;
}
let opened = false; // once: not again when it is unplugged and back
watch(() => props.record && !!connected.value, (go) => { if (go && !opened) { opened = true; startRecording(); } }, { immediate: true });

// --- A live channel clicked: which input is on it, in the mapping shown.
const chan = ref<number | null>(null);
/** The channel whose click opened the input's dialog, to offer another input for it there. */
const openedFrom = ref<number | null>(null);
function otherInput() {
  const i = openedFrom.value;
  cell.value = null;
  if (i !== null) openChannel(i, true);
}
function editHeld(id: string) {
  chan.value = null;
  if (shown.value) cell.value = { mapping: shown.value.id, input: id };
}
const chanModal = ref<InstanceType<typeof Modal>>();
const chanForm = reactive({ input: '', label: '', kind: 'switch' as KnownInput['kind'], invert: false });
const chanInfo = computed(() => liveChannels.value.find((c) => c.i === chan.value));
/** A channel with one input opens that input, to change its mapping or the control; a free one
 *  (or other: another input for it) asks which input it is. */
function openChannel(i: number, other = false) {
  if (!shown.value || !live.value) return;
  const held = [...new Set(reads.value.filter((c) => c.channel === i).map((c) => c.input))];
  if (!other && held.length === 1 && inputs.value.some((x) => x.id === held[0])) {
    openedFrom.value = i;
    cell.value = { mapping: shown.value.id, input: held[0] };
    return;
  }
  chan.value = i;
  const on = reads.value.find((c) => c.channel === i);
  Object.assign(chanForm, { input: on?.input ?? '', label: '', kind: i >= live.value.pad.axes ? 'button' : 'switch', invert: on?.sign === -1 });
}
function saveChannelPick() {
  const m = shown.value, pad = live.value?.pad, i = chan.value;
  if (!m || !pad || i === null) return;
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
  const rest = firstSeen.get(pad.index)?.[i];
  const fact: ChannelFact = {
    input: id, channel: i, ...(chanForm.invert && i < pad.axes && { sign: -1 as const }), ...(seen && rest !== undefined && { rest: Math.round(rest * 1000) / 1000 }),
    status: seen ? 'tested' : 'guessed', ...(seen && { tested: testedByMe(props.sys) }), sources: [ownerSource(`picked from the live channel: ${chanInfo.value?.name ?? i}`)],
  };
  list.push(['mapping', withFacts(props.db, m, [fact])]);
  emit('saveMany', list);
  chanModal.value?.close();
}
const chanHeld = computed(() => (chan.value === null ? [] : inputs.value.filter((i) => reads.value.some((c) => c.channel === chan.value && c.input === i.id))));
const chanOthers = computed(() => (chan.value === null ? [] : reads.value.filter((c) => c.channel === chan.value).map((c) => inputLabel(c.input))));

// --- Inputs. One opens in a dialog of its own, for every mapping; a cell of the table in another, for
// that mapping alone.
const open = ref<string | null>(null);
const openInput = computed(() => inputs.value.find((i) => i.id === open.value) ?? null);
const cell = ref<{ mapping: string; input: string } | null>(null);
watch(cell, (c) => { if (!c) openedFrom.value = null; });
const openCell = computed(() => {
  const mapping = props.db.mappings.find((m) => m.id === cell.value?.mapping), input = inputs.value.find((i) => i.id === cell.value?.input);
  return mapping && input ? { mapping, input, isShown: mapping.id === shown.value?.id } : null;
});
/** One place up or down the list, which is also who wins when two inputs do the same thing. */
function moveInput(id: string, by: -1 | 1) {
  const list = [...inputs.value];
  const at = list.findIndex((i) => i.id === id);
  if (at < 0 || !list[at + by]) return;
  list.splice(at + by, 0, ...list.splice(at, 1));
  emit('saveMany', list.flatMap((i, n): [RecordKind, AnyRecord][] => (i.order === n + 1 ? [] : [['input', { ...i, order: n + 1 }]])));
}
function removeInput(i: KnownInput) {
  if (!ask(ux.removeInput(i.label))) return;
  open.value = null;
  emit('remove', 'input', i.id);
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
/** What another controller's inputs or another mapping's channels are copied into (CopyDialog.vue). */
const copying = ref<'inputs' | BrowserMapping | null>(null);

// --- Layouts and their mappings.
const allMappings = computed(() => layouts.value.flatMap((l) => mappingsOf(props.db, l.id)));
const addingLayout = ref(false);
function addLayout(v: { kind: ControllerLayout['kind']; via?: string }) {
  const known = layoutLike(props.db, props.modelId, v.kind, v.via);
  const l = known ?? newLayout(props.modelId, v.kind, v.via, [], ownerSource());
  picked.value = l.id;
  if (!known) emit('save', 'layout', l);
}
const removeLayout = (l: ControllerLayout) => ask(tr.removeLayout) && emit('remove', 'layout', l.id);
/** What a mapping is for: one being changed, or a new one. */
const editingFor = ref<BrowserMapping | 'new' | null>(null);
const newWhen = computed<MappingFor>(() => {
  const any = mappings.value.find((m) => isAnyBrowser(m.when));
  const pad = live.value?.pad ?? strayPad.value;
  const { standard, axes, buttons } = pad ?? any?.when ?? {};
  const counts = Object.fromEntries(Object.entries({ standard, axes, buttons }).filter(([, v]) => v !== undefined));
  const { engine, browser, os, platform } = props.sys;
  return any ? { browser: engine === 'other' ? browser : engine, os, platform, ...counts } : counts;
});
function saveFor(when: MappingFor) {
  const m = editingFor.value, l = layout.value;
  if (m === 'new') { if (l) emit('save', 'mapping', newMapping(props.db, l.id, when, ownerSource())); } else if (m) emit('save', 'mapping', { ...m, when });
}
function column(what: ColumnAction, m: BrowserMapping) {
  if (what === 'for') editingFor.value = m;
  else if (what === 'record') startRecording(m);
  else if (what === 'capture') { if (live.value) emit('capture', m, live.value.pad.index); }
  else if (what === 'copy') copying.value = m;
  else if (what === 'export') exportFile(m);
  else if (what === 'import') { importInto = m.id; fileInput.value?.click(); }
  else if (what === 'remove') { if (ask(mx.removeConfirm(whenText(m.when)))) emit('remove', 'mapping', m.id); }
  else if (what === 'repeats') {
    const n = inputs.value.filter((i) => sameAsAnyBrowser(props.db, m, i.id)).length;
    if (ask(mx.dropRepeatsConfirm(n))) emit('save', 'mapping', withoutRepeats(props.db, m));
  } else {
    const { put, remove } = asAnyBrowser(props.db, m);
    if (ask(mx.makeAnyConfirm(whenText(m.when), remove.length > 0))) emit('replaceMappings', put, remove);
  }
}

// --- The game: a controller goes in whole, with every mapping that reads something.
const shippable = computed(() => allMappings.value.filter((m) => resolvedChannels(props.db, m).length));
const inGame = computed(() => allMappings.value.some((m) => m.status === 'shipped'));
/** Shipped here, but changed since the game's files were written, or with a mapping added. */
const gameBehind = computed(() => inGame.value && (shippable.value.some((m) => m.status !== 'shipped')
  || (!!props.game && !gameIsCurrent(props.game, props.db, props.modelId))));
/** A mapping with what was moved on this page marked as tested here. */
function withMoved(m: BrowserMapping): BrowserMapping {
  const moved = live.value?.here && live.value.mapping.id === m.id ? m.channels.filter((c) => !isTrusted(c.status) && everMoved.has(c.channel)) : [];
  return moved.length ? withFacts(props.db, m, moved.map((c) => ({ ...c, status: 'tested' as const, tested: testedByMe(props.sys) }))) : m;
}
/** Puts the controller in the game or takes it out: its mappings' status here, and the game's own file. The
 *  actions are the owner's choices, not facts to test: only the channels count. */
function ship(on: boolean) {
  const list = (on ? shippable.value : allMappings.value.filter((m) => m.status === 'shipped')).map(withMoved);
  const unsure = [...new Set(list.flatMap((m) => m.channels.filter((c) => !isTrusted(c.status)).map((c) => `${inputLabel(c.input)} (${labelOf(m)})`)))];
  if (on && unsure.length && !ask(tr.shipUnconfirmed(unsure.length, unsure.slice(0, 12).join(', ') + (unsure.length > 12 ? '…' : '')))) return;
  const next = list.map((m): [RecordKind, AnyRecord] => ['mapping', { ...m, status: on ? 'shipped' : m.tested ? 'tested' : 'guessed' }]);
  if (props.game) emit('toGame', props.modelId, next);
  else emit('saveMany', next);
}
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
      <button v-if="connected && !recordingNow" type="button" class="primary" :disabled="busy" :title="ux.record.tip" @click="startRecording()">● {{ ux.record.open }}</button>
      <MoreMenu>
        <button type="button" :title="tr.tips.editDetails" @click="editingDetails = true">{{ ux.editDetails }}</button>
        <button v-if="live?.here" type="button" :title="ux.record.captureTip" @click="emit('capture', live.mapping, live.pad.index)">{{ ux.record.capture }}</button>
        <button type="button" :title="tr.tips.loadSeedOne" :disabled="busy" @click="emit('loadSeed', model.id)">{{ tr.loadSeedOne }}</button>
        <button v-if="db.models.length > 1" type="button" :title="ux.merge.tip" @click="merging = true">{{ ux.merge.open }}</button>
        <button v-if="inGame" type="button" :disabled="busy" :title="tr.tips.unship" @click="ship(false)">{{ tr.unship }}</button>
        <hr>
          <button type="button" :disabled="busy" :title="tr.tips.portableExport" @click="emit('exportPortable', model.id)">{{ ux.exportController }}</button>
          <button type="button" :disabled="busy" :title="tr.tips.portableImportController" @click="portableInput?.click()">{{ ux.importController }}</button>
      </MoreMenu>
      <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="importFile">
      <input ref="portableInput" type="file" accept=".json,application/json" hidden @change="importPortableFile">
    </div>

    <RecordPanel v-if="recordingNow" :key="`${recordingNow.layout.id} ${recordFirst}`" :db="db" :inputs="toRecord" :into="into" :where="layoutName(recordingNow.layout)" :pad="recordingNow.pad" :sys="sys" :busy="busy"
      @pause="(on, pad) => emit('pause', on, pad)" @asks="(id) => (selected = id)" @save="saveRecording" @close="recording = false"
      @capture="(m) => emit('capture', m, recordingNow!.pad.index)">
      <template #drawing><Live><div class="drawing" v-html="svg" /></Live></template>
    </RecordPanel>
    <template v-else>

    <div class="layout-bar">
      <div class="seg" role="tablist" :aria-label="tr.layouts">
        <button v-for="l in layouts" :key="l.id" type="button" role="tab" :aria-selected="view === 'inputs' && l.id === layout?.id" :title="`${layoutName(l)}\n\n${ux.lay.tabTip}`"
          :class="{ on: view === 'inputs' && l.id === layout?.id }" @click="picked = l.id; view = 'inputs'">{{ layoutName(l) }}<span v-if="fits.some((f) => f.layout.id === l.id)" class="dot-live" :title="ux.modelConnectedTip" /></button>
        <button type="button" role="tab" :aria-selected="view === 'issues'" :title="ux.viewIssuesTip" :class="{ on: view === 'issues' }" @click="view = 'issues'">{{ ux.viewIssues(issues.length) }}</button>
      </div>
      <button type="button" class="sm" :disabled="busy" :title="ux.lay.newTip" @click="addingLayout = true">＋ {{ ux.lay.new }}</button>
      <span class="grow" />
      <button v-if="gameBehind" type="button" class="primary" :disabled="busy" :title="tr.tips.shipChanges" @click="ship(true)">🚀 {{ tr.shipChanges }}</button>
      <button v-else-if="!inGame && shippable.length" type="button" :disabled="busy" :title="tr.tips.ship" @click="ship(true)">🚀 {{ ux.notInGame }}</button>
    </div>
    <p v-if="fileNote" class="callout info small" role="status" style="margin-bottom: 14px">{{ fileNote }}
      <button type="button" class="sm ghost" :aria-label="tr.closeDialog" :title="tr.closeDialog" @click="fileNote = ''">✕</button></p>

    <template v-if="view === 'inputs' && layout">
      <details class="panel lay" :open="!layout.names.length">
        <summary class="panel-head"><span class="small">{{ ux.lay.names(layout.names.length) }}<span v-if="layout.names.length" class="muted"> · {{ layout.names[0] }}</span></span></summary>
        <div class="panel-body">
          <p v-if="!layout.names.length" class="callout warn small">{{ ux.lay.noNames }}</p>
          <p v-if="layout.notes" class="small muted">{{ layout.notes }}</p>
          <LayoutNames :layout="layout" :model-id="modelId" :seen="seen" :pads="pads" :busy="busy" @save="(l) => emit('save', 'layout', l)" />
          <div><button type="button" class="sm danger" :disabled="busy" :title="tr.tips.removeLayout" @click="removeLayout(layout)">{{ ux.lay.remove }}</button></div>
        </div>
      </details>
      <div v-if="live && !live.here" class="callout warn row" role="status" style="margin-bottom: 14px">
        <span class="grow">{{ ux.elsewhereNote(whenText(live.mapping.when), here) }}</span>
        <button type="button" class="sm" :disabled="busy" :title="ux.record.tip" @click="startRecording()">● {{ ux.record.open }}</button>
      </div>
      <p v-if="strayPad" class="callout warn" style="margin-bottom: 14px">{{ tr.noMappingForPad(strayPad.info.name ?? strayPad.id) }}</p>
    </template>
    <!-- The layout: its inputs, and their channels in each mapping. -->
    <div v-if="view === 'inputs'" class="workspace">
      <aside class="side"><Live>
        <div class="panel">
          <div class="panel-head">
            <h3>{{ ux.drawingTitle }}</h3>
            <button v-if="!remoteHand && !xboxParts && !hotas && !joycon && !switchPro" type="button" class="sm" :disabled="!inputs.length" :title="tr.tips.editDrawing" @click="editingDrawing = true">✎ {{ ux.editDrawing }}</button>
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
            <button type="button" class="sm" :disabled="busy" :title="tr.tips.copyInputs" @click="copying = 'inputs'">⧉ {{ ux.copyOpen }}</button>
            <button v-if="inputs.length" type="button" class="sm danger" :disabled="busy" :title="ux.deleteAllTip" @click="removeAllInputs">🗑 {{ ux.deleteAll }}</button>
          </span>
        </div>
        <div v-if="model.type === 'radio' && inputs.some((i) => !reads.some((c) => c.input === i.id))" class="panel-body" style="padding-bottom: 0"><p class="callout info small">{{ tr.radioChannels }}</p></div>
        <div v-if="!layout" class="panel-body"><div class="empty"><span>{{ ux.lay.none }}</span></div></div>
        <div v-else-if="!inputs.length" class="panel-body"><div class="empty"><span>{{ ux.noInputs }}</span></div></div>
        <LayoutTable v-else :db="db" :layout-id="layout.id" :busy="busy" :shown="shown?.id" :live-id="live?.here ? live.mapping.id : undefined"
          :lit="lit" :selected="selected" :hovered="hovered" :parts="parts" :hints="hintTexts"
          @input="(id) => (open = id)" @cell="(mapping, input) => (cell = { mapping, input })" @hover="(id) => (hovered = id)" @action="addAction" @drop-action="dropAction"
          @hint="(id) => useHints([hintFor(id)!])" @column="column" @add="editingFor = 'new'" />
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
    <CopyDialog v-if="copying" :db="db" :model-id="modelId" :busy="busy" :target="copying === 'inputs' ? null : { mapping: copying, text: labelOf(copying) }"
      :others="allMappings.filter((m) => copying !== 'inputs' && m.id !== copying?.id && resolvedChannels(db, m).length).map((m) => ({ mapping: m, text: labelOf(m) }))"
      @inputs="(list) => emit('saveMany', list.map((i) => ['input', i]))" @mapping="(m) => emit('save', 'mapping', m)" @close="copying = null" />
    <MappingDialog v-if="editingFor && layout" :title="editingFor === 'new' ? mx.add : mx.editFor" :subtitle="editingFor === 'new' ? layoutName(layout) : labelOf(editingFor)" :busy="busy"
      :when="editingFor === 'new' ? newWhen : editingFor.when" :others="mappings.filter((m) => editingFor === 'new' || m.id !== editingFor?.id)" @save="saveFor" @close="editingFor = null" />
    <IssueDialog v-if="editingIssue" :db="db" :busy="busy" :issue="editingIssue === 'new' ? null : editingIssue" :model-id="modelId" :sys="sys"
      @save="(i) => { emit('save', 'issue', i); editingIssue = null; }" @close="editingIssue = null" />

    <DrawingEditor v-if="editingDrawing && model" :type="model.type" :model-name="model.name" :inputs="inputs" :busy="busy"
      @save-many="(list) => emit('saveMany', list)" @close="editingDrawing = false" />
    <InputDialog v-if="openInput" :key="openInput.id" :input="openInput" :model-name="model.name" :busy="busy" :mappings="allMappings.length" :layouts="layouts.length"
      :part="parts.get(openInput.id)" :first="inputs[0].id === openInput.id" :last="inputs[inputs.length - 1].id === openInput.id"
      @save="(i) => emit('save', 'input', i)" @move="(by) => moveInput(openInput!.id, by)" @remove="removeInput(openInput)" @close="open = null" />
    <ChannelDialog
      v-if="openCell"
      :key="`${openCell.mapping.id} ${openCell.input.id}`"
      :db="db" :mapping="openCell.mapping" :where="labelOf(openCell.mapping)" :input="openCell.input" :inputs="inputs"
      :pad="openCell.isShown ? live?.pad : undefined" :here="openCell.isShown && !!live?.here" :elsewhere="!openCell.isShown && !!live" :sys="sys" :busy="busy" :part="parts.get(openCell.input.id)"
      :suggest="openCell.isShown ? hintTexts.get(openCell.input.id) : undefined"
      :from-channel="openedFrom === null ? undefined : channelName(openedFrom)"
      @use-suggestion="useHints([hintFor(openCell.input.id)!])"
      @save="(m) => emit('save', 'mapping', m)"
      @pause="(on: boolean, pad: number) => emit('pause', on, pad)"
      @other-input="otherInput"
      @edit-input="open = openCell.input.id; cell = null"
      @close="cell = null"
    />

    <Modal v-if="chan !== null && chanInfo" ref="chanModal" :title="ux.whichOn(chanInfo.name)" :subtitle="shown ? labelOf(shown) : ''" @close="chan = null">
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

    <NewControllerDialog v-if="addingLayout" :title="ux.lay.new" :subtitle="model.name" :submit="tr.add" :busy="busy" ask-connection
      @done="addLayout" @close="addingLayout = false" />
  </div>
  <div v-else class="empty"><span>{{ tr.notFound }}</span></div>
</template>
