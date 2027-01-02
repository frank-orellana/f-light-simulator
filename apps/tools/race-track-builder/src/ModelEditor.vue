<script setup lang="ts">
// The model editor (docs/MODELS.md): a model in 3D, its parts in a list, and the picked part's
// fields. Every change is a core edit (model/edits.ts), checked before it is kept, so what is on
// screen can always be saved. Its models come from the server, not from core's list: the page
// would load again at each save.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { History } from '@f-light/core/editor/history';
import {
  addModel, addPart, duplicatePart, groupPart, newModel, partAt, partPaths, posePart, removePart, resizePart, takeAgain, updatePart, type MadeShape, type PartPatch,
} from '@f-light/core/model/edits';
import { measureAirplane } from '@f-light/core/model/aircraft';
import { DETAILS, levelFor, type Detail } from '@f-light/core/levels';
import { trianglesOf, type Pieces } from '@f-light/core/model/mesh';
import { filesOf, isIn, levelsOf, MODEL_CATEGORIES, MODEL_THEMES, ModelError, parseModel, type Model, type ModelCategory, type ModelPlacing, type ModelTheme } from '@f-light/core/model/model';
import { MODEL_ID, modelToJson } from '@f-light/core/model/modelJson';
import { modelBounds, solidBoxes } from '@f-light/core/model/solids';
import { answerAgent, Refuse } from './agentBridge';
import { revisionOf, type EditorState } from './agentProtocol';
import { readCollapsed, keepCollapsed } from './collapsed';
import { hasSeasons } from './forestTrees';
import { setLanguage, t } from './i18n';
import { modelName, nameInSpanish, spanishName } from './i18n/modelNames';
import ImportPanel from './ImportPanel.vue';
import { season } from './lastLooked';
import MaterialsPanel from './MaterialsPanel.vue';
import ModelCatalogue from './ModelCatalogue.vue';
import { createModelView, type HandleChange, type HandleMode, type ModelView, type ViewOptions } from './modelView';
import { deleteModel, importModel, loadModels, loadPieces, loadSurfaces, onModelsChanged, saveModel, type Surface } from './modelsServer';
import PartPanel from './PartPanel.vue';
import { partStates, type PartState } from './partSections';
import SeasonSelect from './SeasonSelect.vue';
import { dropUnsaved, keepUnsaved, readUnsavedModel, unsavedModelKey, type UnsavedModel } from './unsaved';

setLanguage(null);
const tm = computed(() => t.model);
const tb = computed(() => t.builder);
const tc = computed(() => t.catalogue);

const SHAPES: MadeShape[] = ['box', 'cylinder', 'sphere', 'tube', 'plate', 'lathe', 'wing', 'loft', 'foliage'];
const canvas = ref<HTMLCanvasElement>();
let view: ModelView | undefined;

const models = shallowRef<Model[]>([]);
const surfaces = ref<Surface[]>([]);
/** The outside files the open model has pieces of, and what is in them. */
let piecesFiles = '';
const pieces = shallowRef<Pieces>();
const edits = new History(newModel('new'));
/** The model kept; while something is dragged, the view alone shows what it would be (preview). */
const model = shallowRef<Model>(edits.value);
/** As it is on disk; null: never saved. */
const saved = shallowRef<Model | null>(edits.value);
/** The Spanish name a model never saved will have. */
const newName = ref('');
/** The file on disk, when it changed under unsaved work: which to keep is asked. */
const conflict = shallowRef<Model | null>(null);
const picked = ref<string | null>(null);
/** Under the pointer, in the 3D view or in the list. */
const hovered = ref<string | null>(null);
/** The groups whose parts the list does not show. */
const collapsed = ref(new Set<string>());
/** The sections of parts not drawn now that are open; folded at first. */
const opened = ref(new Set<PartState>());
const mode = ref<HandleMode>('move');
const options = ref<ViewOptions>({ detail: 'high', model: true, triangles: false, shadows: false, solids: false, person: true, snap: true, seat: false, season: season.value });
const message = ref('');
const busy = ref(false);
const canUndo = ref(false);
const canRedo = ref(false);
/** Counts refused edits: the fields are made again, showing what is still there. */
const refused = ref(0);
const dirty = computed(() => model.value !== saved.value);

const part = computed(() => (picked.value === null ? undefined : partAt(model.value.parts, picked.value)));
/** The model the picked group is a copy of. */
const copyOf = computed(() => (part.value?.shape === 'group' ? part.value.from : undefined));
/** The solid group round the picked part: its one box has the part in it. */
const solidGroup = computed(() => {
  const names = picked.value?.split('/').slice(0, -1) ?? [];
  return names.find((_, i) => partAt(model.value.parts, names.slice(0, i + 1).join('/'))?.solid);
});
/** The groups a part is in, from the model down. */
const groupsOf = (path: string) => path.split('/').slice(0, -1).map((_, i, names) => names.slice(0, i + 1).join('/'));
const rows = computed(() => partPaths(model.value.parts).map((path) => ({ path, part: partAt(model.value.parts, path)!, depth: path.split('/').length - 1 })));
const rowsShown = computed(() => rows.value.filter((r) => !groupsOf(r.path).some((group) => collapsed.value.has(group))));
/** The model's levels of detail, and the one shown: the picked one, or the nearest once the model has it no more. */
const levels = computed(() => levelsOf(model.value));
const level = computed(() => levelFor(options.value.detail, levels.value));
/** The levels the model has without what the picked part says. */
const levelsWithout = computed(() => (part.value?.detail ? levelsOf(updatePart(model.value, picked.value!, { detail: undefined })) : levels.value));
const states = computed(() => partStates(model.value.parts, level.value));
/** A part is listed where the whole of its outermost group belongs, so groups stay in one piece. */
const sectionOf = (path: string) => states.value.get(path.split('/')[0])!;
/** What is drawn, then what is not and why. count: parts, without the groups they are in. */
const sections = computed(() => (['drawn', 'other', 'never'] as const).map((state) => {
  const listed = rowsShown.value.filter((r) => sectionOf(r.path) === state);
  const others = levels.value.filter((l) => l !== level.value && listed.some((r) => isIn(r.part, l)));
  return {
    state, title: state === 'drawn' ? '' : state === 'never' ? tm.value.neverDrawn : tm.value.onlyIn(others), tip: state === 'never' ? tm.value.tips.neverDrawn : tm.value.tips.otherDetail,
    open: state === 'drawn' || opened.value.has(state), rows: listed,
    count: rows.value.filter((r) => r.part.shape !== 'group' && sectionOf(r.path) === state).length,
  };
}).filter((s) => s.state === 'drawn' || s.rows.length));
/** The row of a part: its own, or the collapsed group it is in. */
const rowOf = (path: string | null) => path && (groupsOf(path).find((group) => collapsed.value.has(group)) ?? path);
const pickedRow = computed(() => rowOf(picked.value));
const hoveredRow = computed(() => rowOf(hovered.value));
const textOf = (e: unknown) => (e instanceof ModelError ? e.problems.join('; ') : e instanceof Error ? e.message : String(e));

const counts = computed(() => new Map(levels.value.map((l) => [l, trianglesOf(model.value, l, pieces.value)])));
/** A part's triangles in the level shown, or in the finest it is in; none if nobody sees it. */
const countOf = (path: string) => [level.value, ...[...DETAILS].reverse()].map((l) => counts.value.get(l)?.get(path)).find((n) => n !== undefined);
const triangles = computed(() => `${tm.value.triangles(levels.value.map((l) => [l, counts.value.get(l)!.get('')!.toLocaleString()]))} · ${tc.value.details.materials(Object.keys(model.value.materials).length)}`);
const size = computed(() => {
  const { min, max } = modelBounds(model.value);
  const [x, y, z] = [0, 1, 2].map((i) => (Math.round((max[i] - min[i]) * 100) / 100).toLocaleString());
  return tm.value.size(x, y, z);
});

/** What only an aircraft has (wings, roles, controls, masses) is not offered for anything else. */
const isAircraft = computed(() => model.value.category === 'aircraft' || !!model.value.aircraft);
const shapesToAdd = computed(() => SHAPES.filter((s) => s !== 'wing' || isAircraft.value));
/** The pilot's eye is where the cockpit's origin is. */
const hasSeat = computed(() => rows.value.some((r) => r.part.role === 'cockpit'));

/** What can be hit; an aircraft's file has none, its contacts are in its flight data. */
const hasSolids = computed(() => solidBoxes(model.value).length > 0);
/** Something besides the model itself is shown: it can be hidden. */
const hasOther = computed(() => options.value.triangles || (options.value.solids && hasSolids.value));
const modelShown = computed(() => options.value.model || !hasOther.value);

/** What the aircraft measures, or what it still needs. */
const flight = computed(() => {
  if (!model.value.aircraft) return undefined;
  if (!model.value.aircraft.motor) return { lines: [tm.value.flight.lookOnly] };
  const show = (v: number, digits: number) => v.toLocaleString(undefined, { maximumFractionDigits: digits });
  try {
    const { mass, wing, stabiliser, body } = measureAirplane(model.value), area = wing.span * wing.chord;
    return {
      lines: [
        tm.value.flight.mass(show(mass, 2)),
        tm.value.flight.wing(show(wing.span, 2), show(area, 3)),
        tm.value.flight.loading(show(mass / area, 1)),
        // Behind the leading edge, as a kit's plan gives it.
        tm.value.flight.balance(show((0.25 - wing.at[2] / wing.chord) * 100, 0)),
        tm.value.flight.tail(show(wing.at[2] - stabiliser.at[2], 2)),
        tm.value.flight.length(show((body.ends?.[0] ?? 0) - (body.ends?.[1] ?? 0), 2)),
      ],
    };
  } catch (e) {
    return { problem: tm.value.flight.missing(textOf(e)) };
  }
});

// ---- Edits ----

function show(next: Model) {
  model.value = next;
  canUndo.value = edits.canUndo;
  canRedo.value = edits.canRedo;
  view?.show(next);
  // The picked part may be gone (undo of an add, a delete): its group, if that is there.
  let path = picked.value;
  while (path && !partAt(next.parts, path)) path = path.split('/').slice(0, -1).join('/');
  if ((path || null) !== picked.value) pick(path || null);
  if (hovered.value && !partAt(next.parts, hovered.value)) hover(null);
  readPieces(next).catch(console.error);
}
/** Every change goes through here: checked, kept for undo, drawn. False: refused, nothing changed. */
function edit(next: Model, select?: string): boolean {
  try {
    if (next !== edits.value) parseModel(next);
  } catch (e) {
    message.value = tm.value.refused(textOf(e));
    refused.value++;
    show(edits.value);
    return false;
  }
  message.value = '';
  show(edits.apply(next));
  if (select !== undefined) pick(select);
  return true;
}
/** Shows an edit still being made. */
function preview(next: Model) {
  try {
    view?.show(parseModel(next));
  } catch { /* half way there */ }
}
function pick(path: string | null) {
  picked.value = path;
  view?.select(path);
  // Its row shows, whatever was collapsed.
  for (const group of path ? groupsOf(path) : []) if (collapsed.value.has(group)) toggleGroup(group);
  const section = path && sectionOf(path);
  if (section) opened.value.add(section);
}
function hover(path: string | null) {
  hovered.value = path;
  view?.hover(path);
}
function toggleGroup(path: string) {
  if (!collapsed.value.delete(path)) collapsed.value.add(path);
  keepCollapsed(model.value.id, collapsed.value);
}
function toggleSection(state: PartState) {
  if (!opened.value.delete(state)) opened.value.add(state);
}
const undo = () => show(edits.undo());
const redo = () => show(edits.redo());

/** Where a new part goes: the group picked, or the one the picked part is in. */
const groupForNew = () => (part.value?.shape === 'group' ? picked.value! : (picked.value ?? '').split('/').slice(0, -1).join('/'));
function add(shape: MadeShape) {
  const res = addPart(edits.value, shape, groupForNew());
  edit(res.model, res.path);
}
/** The other models, for a copy of one in this one. */
const others = computed(() => models.value.filter((m) => m.id !== model.value.id));
function onAddModel(id: string) {
  const other = others.value.find((m) => m.id === id);
  if (!other) return;
  const res = addModel(edits.value, other, groupForNew());
  edit(res.model, res.path);
}
function patch(change: PartPatch) {
  const path = picked.value;
  if (path === null) return;
  const next = updatePart(edits.value, path, change);
  // A new name: the same part, still picked.
  edit(next, change.id === undefined ? undefined : [...path.split('/').slice(0, -1), change.id].join('/'));
}
function act(what: 'duplicate' | 'group' | 'copyName' | 'remove' | 'takeAgain') {
  const path = picked.value;
  if (path === null) return;
  if (what === 'remove') edit(removePart(edits.value, path));
  else if (what === 'takeAgain') {
    const other = models.value.find((m) => m.id === copyOf.value);
    if (other) edit(takeAgain(edits.value, path, other));
  } else if (what === 'copyName') copyName(`${model.value.id}: ${path}`);
  else {
    const res = (what === 'duplicate' ? duplicatePart : groupPart)(edits.value, path);
    edit(res.model, res.path);
  }
}
/** A part's name for an agent; on the LAN over http there is no clipboard, so the message shows it. */
function copyName(name: string) {
  navigator.clipboard?.writeText(name).catch(console.error);
  message.value = tm.value.copied(name);
}
function setCategory(category: string) {
  const next: Model = { ...edits.value, category: category as ModelCategory };
  if (!category) delete next.category;
  edit(next);
}
function setTheme(theme: ModelTheme, on: boolean) {
  const themes = MODEL_THEMES.filter((k) => (k === theme ? on : edits.value.themes?.includes(k)));
  const next: Model = { ...edits.value, themes };
  if (!themes.length) delete next.themes;
  edit(next);
}
function setPlacing(change: Partial<ModelPlacing> | null) {
  const placing = change && { surface: 'concrete' as const, ...edits.value.placing, ...change };
  const next: Model = { ...edits.value, placing: placing ?? undefined };
  if (!placing) delete next.placing;
  else for (const k of ['stretch', 'bends'] as const) if (!placing[k]) delete placing[k];
  edit(next);
}

let previewAt = 0;
function onDrag(change: HandleChange, done: boolean) {
  const path = picked.value;
  if (path === null || (!done && performance.now() - previewAt < 40)) return;
  previewAt = performance.now();
  const next = 'factors' in change ? resizePart(edits.value, path, change.factors) : posePart(edits.value, path, change.at, change.axes);
  if (done) edit(next);
  else preview(next);
}
function setMode(next: HandleMode) {
  mode.value = next;
  view?.setMode(next);
}
function setOption(change: Partial<ViewOptions>) {
  options.value = { ...options.value, ...change };
  view?.setOptions(options.value);
}

/** Hides the model, leaving its solid boxes or triangles: its boxes, if neither shows yet. */
function toggleModel() {
  const other = hasOther.value ? {} : hasSolids.value ? { solids: true } : { triangles: true };
  setOption(modelShown.value ? { model: false, ...other } : { model: true });
}

/** The aircraft that can stand beside the model, for scale; and the one that does. */
const aircraft = computed(() => models.value.filter((m) => m.category === 'aircraft'));
const besideId = ref('');
watch([besideId, aircraft], () => setOption({ beside: aircraft.value.find((m) => m.id === besideId.value) }));

watch(season, (next) => setOption({ season: next }));

// ---- Changes not saved yet (unsaved.ts) ----

/** The model whose kept changes are this window's: those of another window are not dropped here. */
let keptId: string | null = null;
let keepTimer: ReturnType<typeof setTimeout> | undefined;
/** Keeps this browser's copy as the model is now; false when it is not safe there. */
function keepNow() {
  clearTimeout(keepTimer);
  const { id } = edits.value;
  if (dirty.value) {
    keptId = id;
    return keepUnsaved(unsavedModelKey(id), { at: Date.now(), base: saved.value && revisionOf(saved.value), model: edits.value, spanishName: newName.value });
  }
  if (keptId === id) dropUnsaved(unsavedModelKey(id));
  keptId = null;
  return true;
}
watch([model, saved, newName], () => {
  clearTimeout(keepTimer);
  keepTimer = setTimeout(keepNow, 400);
});
/** Kept changes come back when the model is opened again. One never saved is in no list to open it from: that is asked. */
const mayClose = () => (keepNow() && (!dirty.value || !!saved.value)) || confirm(tb.value.leave);

// ---- Files ----

/** Until they are here, or if they cannot be read, mesh parts show as boxes. */
async function readPieces(of: Model) {
  const files = filesOf(of), key = files.join();
  if (key === piecesFiles) return;
  piecesFiles = key;
  const take = (got: Pieces | undefined) => {
    if (key !== piecesFiles) return; // another model was opened meanwhile
    pieces.value = got;
    view?.setPieces(got);
    view?.show(model.value);
  };
  if (!files.length) return take(undefined);
  try {
    take(new Map((await Promise.all(files.map(loadPieces))).flatMap((got) => [...got])));
  } catch (e) {
    if (key === piecesFiles) piecesFiles = '';
    message.value = tm.value.loadFailed(textOf(e));
  }
}
/** Opens a model, with the changes this browser kept to it as one step to undo; fresh: without them. */
function start(next: Model, onDisk: boolean, fresh = false) {
  let kept: UnsavedModel | null = null;
  try {
    if (!fresh) kept = readUnsavedModel(next.id);
  } catch (e) {
    message.value = tm.value.draftBroken(textOf(e)); // left where it is, until this model is edited
  }
  pick(null);
  hover(null);
  opened.value.clear();
  conflict.value = null;
  edits.reset(next);
  saved.value = onDisk ? next : null;
  newName.value = spanishName(next.id) ?? kept?.spanishName ?? '';
  collapsed.value = readCollapsed(next.id);
  if (options.value.seat) setOption({ seat: false });
  keptId = kept && next.id;
  if (kept && modelToJson(kept.model) !== modelToJson(next)) {
    edits.apply(kept.model);
    message.value = tm.value.draftRestored(new Date(kept.at).toLocaleString());
    if (onDisk && kept.base !== revisionOf(next)) conflict.value = next;
  }
  show(edits.value);
  view?.frame();
  const url = new URL(location.href);
  url.searchParams.set('model', next.id);
  window.history.replaceState(null, '', url);
}
/** The catalogue is open: to open a model, or to add a copy of one. */
const browsing = ref<'open' | 'add' | null>(null);
/** On a phone (compact.css) the tools and the panels open one at a time, beside a view that is always there. */
const sheet = ref<'tools' | 'parts' | 'part' | null>(null);
const toggleSheet = (name: NonNullable<typeof sheet.value>) => { sheet.value = sheet.value === name ? null : name; };
function onBrowsed(id: string) {
  const what = browsing.value;
  browsing.value = null;
  if (what === 'add') onAddModel(id);
  else if (id !== model.value.id) onPickModel(id);
}
function onPickModel(id: string) {
  const next = models.value.find((m) => m.id === id);
  if (!next || !mayClose()) return;
  message.value = '';
  start(next, true);
}
const newId = ref('');
function create() {
  const id = newId.value.trim();
  if (!MODEL_ID.test(id)) return void (message.value = tm.value.newModelId);
  if (models.value.some((m) => m.id.toLowerCase() === id.toLowerCase())) return void (message.value = tm.value.idTaken);
  if (!mayClose()) return;
  message.value = '';
  newId.value = '';
  start(newModel(id), false);
}
async function bringIn(id: string, file: File, about: Record<string, string>) {
  if (busy.value || !mayClose()) return;
  busy.value = true;
  message.value = tm.value.importing;
  try {
    const next = await importModel(id, file, about);
    surfaces.value = await loadSurfaces();
    start(next, false, true);
    message.value = tm.value.imported;
  } catch (e) {
    const why = textOf(e), known: Record<string, string> = { id: tm.value.newModelId, taken: tm.value.idTaken, credit: tm.value.creditNeeded };
    message.value = tm.value.importFailed(Object.hasOwn(known, why) ? known[why] : why);
  } finally {
    busy.value = false;
  }
}
async function load() {
  const read = await loadModels();
  models.value = read.models;
  if (read.problems.length) message.value = tm.value.badFiles(read.problems.join(' | '));
}
/** Gives the server's code or words for what went wrong. */
async function save(): Promise<string | undefined> {
  if (busy.value || !dirty.value) return;
  if (!saved.value && !newName.value.trim()) {
    message.value = tm.value.spanishNameNeeded;
    return 'name';
  }
  busy.value = true;
  message.value = tb.value.saving;
  const sent = edits.value;
  try {
    const res = await saveModel(sent, newName.value);
    if (!saved.value) nameInSpanish(sent.id, newName.value.trim());
    saved.value = sent;
    conflict.value = null;
    message.value = res.new ? tm.value.savedNew(sent.id) : tm.value.saved(sent.id);
    await load();
  } catch (e) {
    const why = textOf(e), known: Record<string, string> = { taken: tm.value.idTaken, name: tm.value.spanishNameNeeded, nameTaken: tm.value.spanishNameTaken };
    message.value = tb.value.saveFailed(Object.hasOwn(known, why) ? known[why] : why);
    return why;
  } finally {
    busy.value = false;
  }
}
async function remove() {
  const { id } = model.value;
  if (busy.value || !saved.value || !confirm([tm.value.deleteAsk(id), ...(dirty.value ? [tm.value.deleteUnsaved] : [])].join('\n\n'))) return;
  busy.value = true;
  try {
    let res = await deleteModel(id, false);
    if ('uses' in res && !res.uses.length && confirm(tm.value.deleteMentions(id, res.mentions.join('\n')))) res = await deleteModel(id, true);
    if ('uses' in res) message.value = res.uses.length ? tm.value.deleteInUse(id, res.uses.join(', ')) : '';
    else await onDeleted(tm.value.deleted(id, res.kept));
  } catch (e) {
    message.value = tm.value.deleteFailed(textOf(e));
  } finally {
    busy.value = false;
  }
}
/** The open model is gone: another takes its place. */
async function onDeleted(text: string) {
  dropUnsaved(unsavedModelKey(model.value.id));
  await load();
  start(models.value[0] ?? newModel('new'), true);
  message.value = text;
}

/** A model file changed on disk: an agent's edit shows here at once, as one more to undo. */
async function onDiskChange() {
  if (busy.value) return; // our own save, which reads them again
  try {
    await load();
  } catch (e) {
    return void (message.value = tm.value.loadFailed(textOf(e)));
  }
  const file = models.value.find((m) => m.id === model.value.id), text = file && modelToJson(file);
  if (!file) {
    if (saved.value) message.value = tm.value.fileGone;
    saved.value = null;
    return;
  }
  if (text === modelToJson(edits.value)) {
    saved.value = edits.value;
    conflict.value = null;
  } else if (saved.value && text === modelToJson(saved.value)) conflict.value = null;
  else if (dirty.value) conflict.value = file;
  else takeFile(file);
}
function takeFile(file: Model) {
  if (!edit(file)) return;
  saved.value = file;
  conflict.value = null;
  message.value = tm.value.fileChanged;
}
onModelsChanged(() => { onDiskChange().catch(console.error); });

// ---- An agent (docs/MODELS.md, "Working with an agent") ----

const stateForAgent = (): EditorState => ({ model: edits.value, unsaved: dirty.value, neverSaved: !saved.value, picked: picked.value, camera: view!.camera() });
/** What an agent asks for would lose the user's work, or come in the middle of a save. */
function mayLeave() {
  if (busy.value) throw new Refuse('busy');
  if (dirty.value) throw new Refuse('unsaved');
}
const startAgent = () => answerAgent({
  state: stateForAgent,
  change({ revision, model: next }) {
    if (busy.value) throw new Refuse('busy');
    if (next.id !== edits.value.id) throw new Refuse('otherModel');
    if (revision !== revisionOf(edits.value)) throw new Refuse('revision');
    if (!edit(next)) throw new Refuse({ problem: message.value });
    message.value = tm.value.agentChanged;
    return stateForAgent();
  },
  async open({ id }) {
    if (id === edits.value.id) return stateForAgent();
    mayLeave();
    await load();
    mayLeave(); // the user may have begun something meanwhile
    const next = models.value.find((m) => m.id === id);
    if (!next) throw new Refuse('noModel');
    message.value = '';
    start(next, true);
    return stateForAgent();
  },
  create({ model: next, spanishName: name }) {
    mayLeave();
    start(next, false, true);
    newName.value = name;
    message.value = tm.value.agentCreated;
    return stateForAgent();
  },
  async save({ id, spanishName: name }) {
    if (busy.value) throw new Refuse('busy');
    if (id !== edits.value.id) throw new Refuse('otherModel');
    if (name && !saved.value) newName.value = name;
    const problem = await save();
    if (problem) throw new Refuse({ problem });
    return stateForAgent();
  },
  picture: ({ side }) => view!.picture(side),
  async deleted({ id, kept }) {
    if (id === edits.value.id) await onDeleted(tm.value.deleted(id, kept));
    return stateForAgent();
  },
});
let stopAgent: (() => void) | undefined;

// ---- Keys ----

function onKey(e: KeyboardEvent) {
  const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && key === 's') {
    // From a field too: leaving it first keeps what was typed.
    (document.activeElement as HTMLElement | null)?.blur();
    save().catch(console.error);
  } else if ((e.target as HTMLElement).closest('input, select, textarea')) return;
  else if (ctrl && key === 'z' && !e.shiftKey) undo();
  else if (ctrl && (key === 'y' || key === 'z')) redo();
  else if (ctrl && key === 'd') act('duplicate');
  else if (ctrl) return;
  else if (key === 'w') setMode('move');
  else if (key === 'e') setMode('turn');
  else if (key === 'r') setMode('resize');
  else if (key === 'g') setOption({ snap: !options.value.snap });
  else if (key === 'f') view?.frame();
  else if (key === 'delete' || key === 'backspace') act('remove');
  else if (key === 'escape') pick(null);
  else return;
  e.preventDefault();
}
const beforeUnload = (e: BeforeUnloadEvent) => { if (!keepNow() || (dirty.value && !saved.value)) e.preventDefault(); };

onMounted(async () => {
  document.title = `Cadet Flight tracks: ${tm.value.title}`;
  view = createModelView(canvas.value!, { pick, hover, drag: onDrag });
  view.setOptions(options.value);
  view.setMode(mode.value);
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', beforeUnload);
  try {
    surfaces.value = await loadSurfaces();
    await load();
  } catch (e) {
    message.value = tm.value.loadFailed(textOf(e));
  }
  const wanted = new URL(location.href).searchParams.get('model');
  const first = models.value.find((m) => m.id === wanted) ?? models.value[0];
  // One never saved is only in this browser.
  if (first && wanted && first.id !== wanted && localStorage.getItem(unsavedModelKey(wanted))) start(newModel(wanted), false);
  else if (first) start(first, true);
  stopAgent = startAgent();
});
onBeforeUnmount(() => {
  keepNow(); // the code was changed: the page goes on with a new editor
  stopAgent?.();
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', beforeUnload);
  view?.dispose();
});
</script>

<template>
  <div class="builder" :class="sheet && `with-${sheet}`">
    <header class="bar">
      <b class="title wide">{{ tm.title }}</b>
      <a href="?" class="wide" :title="tm.tips.tracks">{{ tm.tracks }}</a>
      <span class="group model" :title="tm.tips.model">
        <span class="wide">{{ tm.model }}</span>
        <button class="which" @click="browsing = 'open'">{{ modelName(model.id) }} ▾</button>
      </span>
      <span class="group">
        <button :disabled="!canUndo" :title="tb.tips.undo" :aria-label="tb.undo" @click="undo">↶ <span class="wide">{{ tb.undo }}</span></button>
        <button :disabled="!canRedo" :title="tb.tips.redo" :aria-label="tb.redo" @click="redo">↷ <span class="wide">{{ tb.redo }}</span></button>
      </span>
      <div class="toolbox">
        <span class="group" role="group">
          <button :aria-pressed="mode === 'move'" :title="tm.tips.move" @click="setMode('move')">{{ tb.move }} <span class="wide">(W)</span></button>
          <button :aria-pressed="mode === 'turn'" :title="tm.tips.turn" @click="setMode('turn')">{{ tb.turn }} <span class="wide">(E)</span></button>
          <button :aria-pressed="mode === 'resize'" :title="tm.tips.resize" @click="setMode('resize')">{{ tm.resize }} <span class="wide">(R)</span></button>
          <button :aria-pressed="options.snap" :title="tm.tips.snap" @click="setOption({ snap: !options.snap })">{{ tm.snap }} <span class="wide">(G)</span></button>
        </span>
        <span class="group">
          <span>{{ tb.add }}:</span>
          <button v-for="s in shapesToAdd" :key="s" :title="`${tm.tips.shapes[s]}. ${tm.tips.add}`" @click="add(s)">{{ tm.shapes[s] }}</button>
          <button v-if="others.length" :title="tm.tips.addModel" @click="browsing = 'add'">{{ tm.addModel }}</button>
        </span>
        <span class="group" role="group">
          <button :aria-pressed="modelShown" :title="tm.tips.showModel" @click="toggleModel">{{ tm.showModel }}</button>
          <button :aria-pressed="options.triangles" :title="tm.tips.triangles" @click="setOption({ triangles: !options.triangles })">{{ tm.showTriangles }}</button>
          <button :aria-pressed="options.solids" :disabled="!hasSolids" :title="hasSolids ? tm.tips.solids : model.aircraft ? tm.tips.solidsAircraft : tm.tips.solidsNone" @click="setOption({ solids: !options.solids })">{{ tm.solids }}</button>
          <select :value="level" :title="tm.tips.level" :aria-label="tm.tips.level" @change="setOption({ detail: ($event.target as HTMLSelectElement).value as Detail })">
            <option v-for="l in levels" :key="l" :value="l">{{ tm.levels[l] }}</option>
          </select>
          <button :aria-pressed="options.shadows" :title="tm.tips.shadows" @click="setOption({ shadows: !options.shadows })">{{ tm.shadows }}</button>
          <button :aria-pressed="options.person" :title="tm.tips.person" @click="setOption({ person: !options.person })">{{ tm.person }}</button>
          <select v-model="besideId" :title="tm.tips.beside" :aria-label="tm.tips.beside">
            <option value="">{{ tm.noAircraft }}</option>
            <option v-for="m in aircraft" :key="m.id" :value="m.id">{{ modelName(m.id) }}</option>
          </select>
          <SeasonSelect v-if="hasSeasons(model)" />
          <button v-if="hasSeat || options.seat" :aria-pressed="options.seat" :title="tm.tips.fromSeat" @click="setOption({ seat: !options.seat })">{{ tm.fromSeat }}</button>
        </span>
        <p class="hint narrow">{{ tm.helpTouch }}</p>
        <a href="?" class="narrow">{{ tm.tracks }}</a>
      </div>
      <span class="spacer" />
      <span v-if="dirty" class="dirty wide" :title="tm.tips.unsaved">{{ tb.unsaved }}</span>
      <button class="primary" :disabled="busy || !dirty" :title="tm.tips.save" @click="save">{{ tm.save }}</button>
    </header>

    <aside class="left">
      <section>
        <h2>{{ tm.parts }}</h2>
        <template v-for="s in sections" :key="s.state">
          <button v-if="s.title" class="away-title" :class="{ on: !s.open && pickedRow && sectionOf(pickedRow) === s.state }" :aria-expanded="s.open" :title="s.tip" @click="toggleSection(s.state)">
            <span class="fold">{{ s.open ? '▾' : '▸' }}</span>{{ s.title }} <span class="hint">{{ s.count }}</span>
          </button>
          <ul v-if="s.open" class="steps">
            <li
              v-for="r in s.rows" :key="r.path" :class="{ on: r.path === pickedRow, under: r.path === hoveredRow, away: s.state === 'drawn' && states.get(r.path) !== 'drawn' }" :style="{ paddingLeft: `${4 + r.depth * 14}px` }"
              @pointerenter="$event.pointerType !== 'touch' && hover(r.path)" @pointerleave="hover(null)"
            >
              <button
                v-if="r.part.shape === 'group'" class="fold" :aria-expanded="!collapsed.has(r.path)" :title="collapsed.has(r.path) ? tm.tips.expand : tm.tips.collapse"
                :aria-label="collapsed.has(r.path) ? tm.tips.expand : tm.tips.collapse" @click="toggleGroup(r.path)"
              >{{ collapsed.has(r.path) ? '▸' : '▾' }}</button>
              <span v-else class="fold" />
              <button class="link" :title="tm.tips.pickPart" @click="pick(r.path)">{{ r.part.id }} <span class="hint">{{ tm.shapes[r.part.shape] }}</span></button>
              <span v-if="countOf(r.path) !== undefined" class="hint" :title="states.get(r.path) === 'other' ? tm.otherTriangles : tm.partTriangles">{{ countOf(r.path)!.toLocaleString() }} △</span>
            </li>
          </ul>
        </template>
      </section>
      <MaterialsPanel :key="`${model.id} ${refused}`" :model="model" :models="models" :surfaces="surfaces" @preview="preview" @change="edit" @surfaces="loadSurfaces().then((names) => surfaces = names)" />
      <section v-if="flight" :title="tm.tips.flight">
        <h2>{{ tm.flight.title }}</h2>
        <p v-if="flight.problem" class="hint">{{ flight.problem }}</p>
        <div v-for="line in flight.lines" :key="line">{{ line }}</div>
      </section>
      <section>
        <h2>{{ tc.category }}</h2>
        <label :title="tc.editTip">{{ tc.category }}
          <select :value="model.category ?? ''" @change="setCategory(($event.target as HTMLSelectElement).value)">
            <option value="">{{ tc.noCategory }}</option>
            <option v-for="k in MODEL_CATEGORIES" :key="k" :value="k">{{ tc.categories[k] }}</option>
          </select>
        </label>
        <label v-if="!saved" :title="tm.tips.spanishName">{{ tm.spanishName }}<input v-model="newName"></label>
        <label v-for="k in MODEL_THEMES" :key="k" class="check" :title="tc.themesTip"><input type="checkbox" :checked="model.themes?.includes(k)" @change="setTheme(k, ($event.target as HTMLInputElement).checked)">{{ tc.themes[k] }}</label>
      </section>
      <section>
        <h2>{{ tm.onMaps }}</h2>
        <label :title="tm.tips.surface">{{ tm.surface }}
          <select :value="model.placing?.surface ?? ''" @change="setPlacing(($event.target as HTMLSelectElement).value ? { surface: ($event.target as HTMLSelectElement).value as ModelPlacing['surface'] } : null)">
            <option value="">{{ tm.noMaps }}</option>
            <option v-for="(name, k) in tm.surfaces" :key="k" :value="k">{{ name }}</option>
          </select>
        </label>
        <label v-if="model.placing" class="check" :title="tm.tips.stretch">
          <input type="checkbox" :checked="model.placing.stretch" @change="setPlacing({ stretch: ($event.target as HTMLInputElement).checked })">{{ tm.stretch }}
        </label>
        <label v-if="model.placing" class="check" :title="tm.tips.bends">
          <input type="checkbox" :checked="model.placing.bends" @change="setPlacing({ bends: ($event.target as HTMLInputElement).checked })">{{ tm.bends }}
        </label>
      </section>
      <section>
        <h2>{{ tm.newModel }}</h2>
        <label :title="tm.tips.newModelId">{{ tm.newModelId }}<input v-model="newId" placeholder="slide" spellcheck="false" @keydown.enter="create"></label>
        <button :title="tm.tips.newModel" @click="create">{{ tm.newModel }}</button>
      </section>
      <ImportPanel :busy="busy" @bring="bringIn" />
      <section>
        <button class="danger" :disabled="busy || !saved" :title="tm.tips.delete" @click="remove">{{ tm.delete }}</button>
      </section>
    </aside>

    <main class="view">
      <canvas ref="canvas" />
      <p class="help">{{ size }} · {{ triangles }}<span class="wide"><br>{{ tm.help }}</span></p>
      <div v-if="conflict" class="message">
        {{ tm.fileConflict }}
        <div class="buttons">
          <button :title="tm.tips.useFile" @click="takeFile(conflict)">{{ tm.useFile }}</button>
          <button :title="tm.tips.keepMine" @click="conflict = null">{{ tm.keepMine }}</button>
        </div>
      </div>
      <p v-else-if="message" class="message" @click="message = ''">{{ message }}</p>
    </main>

    <aside class="right">
      <PartPanel
        v-if="part && picked !== null" :key="`${picked} ${refused}`" :part="part" :path="picked" :materials="Object.keys(model.materials)"
        :aircraft="isAircraft" :placed="!!model.placing" :solid-group="solidGroup" :levels="levels" :levels-without="levelsWithout" :original="models.some((m) => m.id === copyOf)"
        @patch="patch" @pick="pick" @do="act"
      />
      <p v-else class="hint">{{ tm.nothingPicked }}</p>
    </aside>
    <nav class="sheets narrow">
      <button :aria-expanded="sheet === 'tools'" @click="toggleSheet('tools')">{{ tm.sheets.tools }}</button>
      <button :aria-expanded="sheet === 'parts'" @click="toggleSheet('parts')">{{ tm.parts }}</button>
      <button :aria-expanded="sheet === 'part'" @click="toggleSheet('part')">{{ part?.id ?? tm.sheets.part }}</button>
    </nav>
    <ModelCatalogue v-if="browsing" :models="browsing === 'add' ? others : models" :current="model.id" :title="browsing === 'add' ? tc.addTitle : tc.open" @pick="onBrowsed" @close="browsing = null" />
  </div>
</template>

<style>
html, body, #app { margin: 0; height: 100%; background: #0d141b; color: #e6edf3; font: 13px/1.4 system-ui, sans-serif; }
</style>
<style scoped src="./panels.css"></style>
<style scoped src="./compact.css"></style>
