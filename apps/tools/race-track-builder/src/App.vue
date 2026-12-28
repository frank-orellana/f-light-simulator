<script setup lang="ts">
// The track builder (docs/RACING.md, "Track builder"): a map with its track, and panels to
// change it. Every change is a core edit (editor/edits.ts) kept in a History for undo.
import { combine, separate, onMap as permanent, localId } from './scopes';
import { OBJECTS_VERSION } from '@f-light/core/props';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { canSave, checkTrack, type TrackIssue } from '@f-light/core/editor/checks';
import {
  addGate, addStep, moveStep, newTrack, removeStep, reverseStep, twoWayStep, setSettings, type ItemRef, type TrackSettings,
} from '@f-light/core/editor/edits';
import { History } from '@f-light/core/editor/history';
import { testFromSlot, testFromStep, testTrackHash } from '@f-light/core/editor/testRun';
import type { GateKind, GateSide } from '@f-light/core/gates';
import { insideField, type FieldMap } from '@f-light/core/map';
import {    type MapObject } from '@f-light/core/props';
import { MAPS } from '@f-light/core/maps';
import type { Vec3 } from '@f-light/core/math';
import { countedSteps, type RaceGate, type RaceTrack, type StartSlot } from '@f-light/core/race/track';
import { AIRCRAFT, isFlyable } from '@f-light/core/aircraft';
import { setLanguage, t } from './i18n';
import { modelName } from './i18n/modelNames';
import { countOf } from './modelCounts';
import RoadEditor from './RoadEditor.vue';
import CompareVersions from './CompareVersions.vue';
import ReleaseReview from './ReleaseReview.vue';
import {  findPoint } from './roads';
import {   roofOf, standing } from './buildings';
import {  isBuildingKind } from '@f-light/core/buildings';
import ModelCatalogue from './ModelCatalogue.vue';
import { loadTerrain } from '@web/render/field';
import { loadPlaceCatalog, resolveMap } from '@web/platform/places';
import ToolBar from './ToolBar.vue';
import { useGateEditing } from './useGateEditing';
import { useObjectEditing } from './useObjectEditing';
import { releasedOf, sameScenery, useReleaseWorkflow, type Entry, type MapEntry, type Version } from './useReleaseWorkflow';
import { dropUnsaved, keepUnsaved, readUnsaved, unsavedKey, type Unsaved } from './unsaved';
import { createViewport, LAYERS, type GizmoMode, type Layer, type Layers, type Selection, type Viewport } from './viewport';

setLanguage(null);
const tb = computed(() => t.builder);

const KINDS: GateKind[] = ['square', 'startFinish', 'arch', 'ring', 'pole', 'bar', 'checkpoint'];
const DEG = 180 / Math.PI;
const round = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;

const canvas = ref<HTMLCanvasElement>();
const cameraHeading = ref(0);
let viewport: Viewport | undefined;
/** The view, for the panels that place things where it looks. */
const view = shallowRef<Viewport>();
let map: FieldMap | undefined;

const entries = shallowRef<Entry[]>([]);
const tracks = computed(() => entries.value.map((entry) => entry.track));
const current = computed(() => mapOnly.value ? undefined : entries.value.find((entry) => entry.track.id === track.value.id));
const edits = new History(newTrack('new', 'town'));
const track = shallowRef<RaceTrack>(edits.value);
/** It as edited, without a drag under way. */
const edited = shallowRef<RaceTrack>(edits.value);
const selection = ref<Selection | null>(null);
/** What the view shows (viewport.ts, LAYERS), and which version of the place: only to look at. */
const layers = ref<Layers>({ base: true, mapObjects: true, raceObjects: true, gates: true, line: true });
type Preview = 'race' | 'free' | 'released';
const preview = ref<Preview>('race');
const hiddenLayers = computed(() => LAYERS.filter((k) => !layers.value[k]).length);
const inFree = (layer: Layer) => layer === 'base' || layer === 'mapObjects';
const layerOf = (sel: Selection): Layer => (sel.type === 'building' ? 'base' : sel.type === 'object' || sel.type === 'point' ? (permanent(sel.id) ? 'mapObjects' : 'raceObjects') : 'gates');
/** The released course, when it is on the map shown. */
const releasedHere = computed(() => {
  const live = releasedOf(current.value);
  return live?.map === track.value.map ? live : null;
});
function setLayers(next: Layers) {
  layers.value = next;
  viewport?.setLayers(preview.value === 'free'
    ? Object.fromEntries(LAYERS.map((k) => [k, inFree(k) && next[k]])) as Layers : next);
}
function setPreview(next: Preview) {
  if (next === preview.value || (next === 'released' && !releasedHere.value)) return;
  const from = preview.value;
  preview.value = next;
  if (next !== 'race') pick(null);
  if (next === 'released') viewport?.setTrack(combine(releasedHere.value!, working.value.live));
  else if (from === 'released') viewport?.setTrack(track.value);
  if (next === 'free' || from === 'free') setLayers(layers.value);
}

/** Others picked along with the selection (Shift+click): they move, turn and go with it. */
const others = ref<Selection[]>([]);
const same = (a: Selection, b: Selection | null) => !!b && a.type === b.type && a.id === b.id;
const isPicked = (type: Selection['type'], id: string) =>
  same({ type, id }, selection.value) || others.value.some((o) => o.type === type && o.id === id);
const mode = ref<GizmoMode>('select');
const message = ref('');
const busy = ref(false);
const canUndo = ref(false);
const canRedo = ref(false);

const issues = computed<TrackIssue[]>(() => checkTrack(track.value, {
  groundAt: map && viewport ? viewport.groundAt : undefined,
  inArea: map ? (x, z) => insideField(map!, x, z) : undefined,
}));
const saveable = computed(() => canSave(issues.value));

const gate = computed<RaceGate | undefined>(() =>
  selection.value?.type === 'gate' ? track.value.gates.find((g) => g.id === selection.value!.id) : undefined);
const slot = computed<StartSlot | undefined>(() =>
  selection.value?.type === 'slot' ? track.value.slots.find((s) => s.id === selection.value!.id) : undefined);
const object = computed<MapObject | undefined>(() =>
  selection.value?.type === 'object' ? track.value.scenery?.objects.find((o) => o.id === selection.value!.id) : undefined);
const building = computed(() => (selection.value?.type === 'building' && map ? standing(map.structures, track.value, selection.value.id) : undefined));
const roadPoint = computed(() => (selection.value?.type === 'point' ? findPoint(track.value, selection.value.id) : undefined));
const sideOptions = computed<GateSide[]>(() => (gate.value?.kind === 'pole' ? ['left', 'right'] : ['above', 'below']));
const raceable = AIRCRAFT.filter((a) => isFlyable(a));

/** Every change goes through here: kept for undo, drawn, checked. */
function edit(next: RaceTrack) {
  if (next === track.value || opening.value) return;
  if (mapOnly.value && next.scenery === track.value.scenery) {
    message.value = tb.value.props.needCourse;
    return;
  }
  // The released scenery is only looked at: its changes are made in the draft.
  if (version.value === 'released' && !sameScenery(separate(next, working.value.live).scenery, working.value.live)) {
    show(edits.value);
    if (confirm(tb.value.version.locked)) setVersion('draft');
    return;
  }
  show(edits.apply(next));
}
/** Picked alone: a road's point, a building of the map. */
const alone = (s: Selection | null) => s?.type === 'point' || s?.type === 'building';
/** What moves and goes as a group. */
const movable = (list: Selection[]) => list.filter((s): s is ItemRef => !alone(s));
/** The gate, slot or object picked, in this track. */
const itemIn = (t: RaceTrack, s: Selection) => alone(s) ? undefined :
  (s.type === 'gate' ? t.gates : s.type === 'slot' ? t.slots : t.scenery?.objects ?? []).find((x) => x.id === s.id);
function show(next: RaceTrack) {
  setPreview('race'); // editing goes back to the course being edited
  track.value = edited.value = next;
  viewport?.setTrack(next);
  canUndo.value = edits.canUndo;
  canRedo.value = edits.canRedo;
  // The selection may be gone (undo of an add, a delete).
  const exists = (s: Selection) => !!(s.type === 'point' ? findPoint(next, s.id) : s.type === 'building' ? map && standing(map.structures, next, s.id) : itemIn(next, s));
  const sel = selection.value;
  const kept = others.value.filter(exists);
  if (sel && !exists(sel)) pick(kept.pop() ?? null, false, kept);
  else if (kept.length !== others.value.length) pick(sel, false, kept);
}
/**
 * Picks a gate, slot or race-only object (null: none). add (Shift+click): picks it along with the others, or
 * leaves it out if it was picked; the last one picked gets the gizmos and the panel.
 */
function pick(next: Selection | null, add = false, keep: Selection[] = []) {
  if (alone(next) || alone(selection.value)) add = false;
  let rest = keep;
  if (add && next) {
    const all = [...others.value, ...(selection.value ? [selection.value] : [])];
    if (all.some((s) => same(s, next))) {
      rest = all.filter((s) => !same(s, next));
      next = rest.pop() ?? null;
    } else rest = all;
  }
  if (next) {
    setPreview('race');
    // What is picked is always shown.
    if (!layers.value[layerOf(next)]) setLayers({ ...layers.value, [layerOf(next)]: true });
  }
  selection.value = next;
  others.value = next ? rest : [];
  viewport?.select(next, others.value);
}
/** Every gate picked (Ctrl+A). */
function pickAllGates() {
  const all = track.value.gates.map((g): Selection => ({ type: 'gate', id: g.id }));
  pick(all.pop() ?? null, false, all);
}
const undo = () => show(edits.undo());
const redo = () => show(edits.redo());

// ---- Loading ----

async function fetchTracks(): Promise<Entry[]> {
  const res = await fetch('/builder-api/tracks');
  if (!res.ok) throw new Error(res.statusText);
  return res.json();
}
async function loadTracks() {
  entries.value = await fetchTracks();
}

let catalog: Awaited<ReturnType<typeof loadPlaceCatalog>['all']> = [];
/** Maps a new track can go on: the hand-made ones and every place in the catalog. */
const mapIds = ref<string[]>(MAPS.map((m) => m.id));
const empty = { map: 'town', version: OBJECTS_VERSION, objects: [], roads: [] };
const working = shallowRef<MapEntry>({ paired: null, layer: empty, live: empty, from: null, token: '', draft: false, stale: false });
const mapOnly = ref(false);
const placeOnMap = ref(false);
const mapName = (id: string) => (id in tb.value.mapNames ? tb.value.mapNames[id as 'town'] : catalog.find((p) => p.slug === id)?.name ?? id);
async function fetchMap(id: string): Promise<MapEntry> {
  const response = await fetch('/builder-api/tracks/map/' + encodeURIComponent(id));
  if (!response.ok) throw new Error(tb.value.loadFailed);
  return response.json();
}
async function useMap(id: string) {
  const entry = await fetchMap(id);
  const resolved = await resolveMap(id, catalog);
  if (resolved.id !== id) throw new Error(tb.value.loadFailed);
  const terrain = await loadTerrain(resolved);
  working.value = entry;
  releaseFlow.resetMapState();
  placeOnMap.value = localStorage.getItem('builder.scope.' + id) === 'map';
  // The combined editing snapshot owns both layers, including their roads.
  map = { ...terrain, objects: undefined };
  viewport?.setMap(map);
}

// ---- The race and the map's scenery, each with its own draft (useReleaseWorkflow.ts) ----
const releaseFlow = useReleaseWorkflow({
  tb, entries, current, working, edits, track, edited, mapOnly, mapIds, busy, message, issues, saveable,
  getMap: () => map,
  getViewport: () => viewport,
  mapName, itemIn, pick, show, edit, setPreview,
  focusSelection: () => focusSelection(),
  fetchTracks, fetchMap, open, openMap, addressOf,
});
const {
  version, held, layer, parts, dirtyRace, dirtyScenery, dirty, raceDraft, sceneryDraft,
  raceState, sceneryState, tiedHere, setVersion, against, comparing, choices,
  compared, choose, compare, findClashes, applyMerge, showDifference, save,
  reviewing, ticks, tick, reviewRelease, reviewed, release, showProblem, openTied,
  reviewLink, exportJson, importInput, importJson,
} = releaseFlow;

// ---- Edits not saved yet (unsaved.ts) ----

const baseOf = () => `${current.value?.token ?? 'new'} ${working.value.token}`;
/** Edits kept from before, waiting for a yes or no; nothing else is kept until then. */
const offer = shallowRef<Unsaved | null>(null);
const offerDialog = ref<HTMLDialogElement>();
let keepTimer: ReturnType<typeof setTimeout> | undefined;
/** Keeps this browser's copy as the edits are now; false when they are not safe there. */
function keepNow() {
  clearTimeout(keepTimer);
  keepTimer = undefined;
  if (offer.value) return true;
  const key = unsavedKey(track.value, mapOnly.value);
  if (dirty.value) return keepUnsaved(key, { at: Date.now(), base: baseOf(), track: combine(parts.value.course, parts.value.scenery),
    from: mapOnly.value || current.value ? combine(current.value?.track ?? parts.value.course, working.value.layer) : null });
  dropUnsaved(key);
  return true;
}
watch([edited, held, dirty], () => {
  if (offer.value || opening.value) return;
  clearTimeout(keepTimer);
  keepTimer = setTimeout(keepNow, 400);
});
function offerUnsaved(next: RaceTrack) {
  offer.value = readUnsaved(unsavedKey(next, mapOnly.value));
  if (offer.value) nextTick(() => offerDialog.value?.showModal()).catch(console.error);
}
function answerOffer(restore: boolean) {
  const kept = offer.value;
  offer.value = null;
  if (!restore || !kept) return void keepNow();
  const changed = kept.base !== baseOf();
  edit(kept.track);
  if (!changed || !kept.from) return;
  const was = separate(kept.from, working.value.layer);
  findClashes(was.course, was.scenery);
}

/** A track is on its way: an edit now would be of the last one, and lost. */
const opening = ref(false);
async function open(next: RaceTrack) {
  if (!keepNow() && !confirm(tb.value.leave)) return false;
  pick(null);
  message.value = '';
  setPreview('race');
  opening.value = true;
  try { await useMap(next.map); } finally { opening.value = false; }
  mapOnly.value = false;
  offerUnsaved(next);
  next = combine(next, working.value.layer);
  edits.reset(next);
  newMap.value = next.map; // a new track goes on this map unless another is picked
  show(next);
  const at = next.slots[0]?.position ?? next.gates[0]?.position ?? [0, 0, 0];
  viewport?.focus([at[0], viewport.groundAt(at[0], at[2]), at[2]], 90);
  addressOf(next.id);
  return true;
}
function addressOf(id: string) {
  const url = new URL(location.href);
  url.searchParams.delete('map');
  url.searchParams.set('track', id);
  window.history.replaceState(null, '', url);
}

/** A map's scenery on its own, with no race. */
async function openMap(id: string) {
  if (!keepNow() && !confirm(tb.value.leave)) return false;
  pick(null);
  message.value = '';
  setPreview('race');
  opening.value = true;
  try { await useMap(id); } finally { opening.value = false; }
  mapOnly.value = true;
  placeOnMap.value = true;
  newMap.value = id;
  const blank = { ...newTrack('new', id), gates: [], slots: [], sequence: [] };
  offerUnsaved(blank);
  edits.reset(combine(blank, working.value.layer));
  show(edits.value);
  viewport?.focus(newMapStart(), 90);
  const url = new URL(location.href);
  url.searchParams.delete('track');
  url.searchParams.set('map', id);
  window.history.replaceState(null, '', url);
  return true;
}

/** What is open, in the list to open from: a race's id, or map/ and the map's. */
const opened = computed(() => (mapOnly.value ? 'map/' + track.value.map : track.value.id));
async function onPickTrack(e: Event) {
  const list = e.target as HTMLSelectElement;
  const next = tracks.value.find((x) => x.id === list.value);
  try {
    if (next) await open(next);
    else if (permanent(list.value)) await openMap(localId(list.value));
  } catch (err) {
    console.error(err);
    message.value = tb.value.loadFailed;
  }
  list.value = opened.value; // it stays where it was if that did not open
}

const newId = ref('');
const newMap = ref(MAPS[0].id);
/** Where a new track starts on another map: the map's start (its runway). */
function newMapStart(): Vec3 {
  const [x, , z] = map!.start;
  return [x, viewport!.groundAt(x, z), z];
}
function createTrack() {
  const id = newId.value.trim();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(id)) return void (message.value = tb.value.newTrackId);
  if (tracks.value.some((x) => x.id === id)) return void (message.value = tb.value.idTaken);
  if (!keepNow() && !confirm(tb.value.leave)) return;
  (async () => {
    const otherMap = map?.id !== newMap.value;
    await useMap(newMap.value);
    if (otherMap) viewport!.focus(newMapStart(), 90);
    const at = viewport!.target();
    const fresh = newTrack(id, newMap.value, at, viewport!.facing());
    // A circuit needs two gates: a first one ahead of the start/finish.
    const ahead: Vec3 = [at[0] + Math.sin(viewport!.facing()) * 40, at[1], at[2] + Math.cos(viewport!.facing()) * 40];
    const withGate = addGate(fresh, 'square', ahead, viewport!.facing()).track;
    mapOnly.value = false;
    edits.reset(combine(withGate, working.value.layer));
    show(edits.value);
    newId.value = '';
    message.value = '';
    addressOf(id);
  })().catch(console.error);
}

// ---- Gates, slots, roads, and objects (useGateEditing.ts, useObjectEditing.ts) ----
watch(mode, (next) => viewport?.setMode(next));

const gatesFlow = useGateEditing({
  tb, edits, track, selection, others, gate, slot, object, building, roadPoint,
  mapOnly, placeOnMap, layer, message,
  getMap: () => map,
  getViewport: () => viewport,
  alone, movable, itemIn, edit, show, pick,
  finishObject: (res, shared) => objFlow.finishObject(res, shared),
  lookAt: (at) => objFlow.lookAt(at),
  setObject: (patch) => objFlow.setObject(patch),
});
const {
  surfaces, add, copied, copyGate, paste, snap, addStartSlot, duplicate, remove,
  focusSelection, faceNext, toGround, levels, levelIndex, numberOf, toLevel,
  setGate, setGateAxis, setGateAngle, setGateNumber, setKind, setSlot, setSlotAxis,
  wholeRoad, switchRoadScope, pickRoadPoint, onDrag,
} = gatesFlow;

const objFlow = useObjectEditing({
  tb, track, object, building, others, mapOnly, placeOnMap, layer,
  workingToken: () => working.value.token,
  message,
  getMap: () => map,
  getViewport: () => viewport,
  surfaces,
  numberOf: gatesFlow.numberOf,
  moveAxis: gatesFlow.moveAxis,
  edit, pick, focusSelection,
});
const {
  rememberScope, switchScope, visibleObjects, sceneryCount, placeable, objectKind,
  browsing, onBrowsed, placeObject, lookAt, removedBuildings, bringBack,
  setObject, moveObjectHere, objectToGround, setObjectAxis, layObject,
  kindPicked, pickedModel, bendRadius, setBend, beside, moreAlong, followRoad,
  stretches, scales, setScale,
} = objFlow;

// ---- Test flying ----
/** Where the game's dev server runs; test flights open it there, in one window kept for them. */
const GAME_KEY = 'f-light.builder.game';
const gameAddress = ref(localStorage.getItem(GAME_KEY) ?? 'http://localhost:5173/');
watch(gameAddress, (v) => localStorage.setItem(GAME_KEY, v.trim()));
function testFly(from?: 'gate' | 'slot') {
  if (!saveable.value) return void (message.value = tb.value.testNeedsFix);
  const { course, scenery } = separate(track.value, layer.value); // on the scenery shown
  let run = course;
  if (from === 'slot' && slot.value) run = testFromSlot(run, slot.value.id);
  if (from === 'gate' && gate.value && viewport) {
    const step = run.sequence.findIndex((x) => x.gate === gate.value!.id);
    if (step < 0) return;
    run = testFromStep(run, step, viewport.groundAt);
  }
  let url: URL;
  try {
    url = new URL(gameAddress.value.trim(), location.href);
  } catch {
    return void (message.value = tb.value.tips.gameAddress);
  }
  url.hash = testTrackHash({ ...run, testMap: scenery } as RaceTrack, Date.now());
  window.open(url.href, 'f-light-test')?.focus();
  message.value = tb.value.testOpened;
}
// The course list: a step dragged onto another takes its place (moveStep), as the arrows do one place at a time.
const dragFrom = ref<number | null>(null);
const dragTo = ref<number | null>(null);
function dropStep(to: number) {
  if (dragFrom.value !== null && dragFrom.value !== to) edit(moveStep(track.value, dragFrom.value, to));
  dragFrom.value = dragTo.value = null;
}
const inCourse = computed(() => !!gate.value && track.value.sequence.some((x) => x.gate === gate.value!.id));

// ---- Course and settings ----
/** The steps that must be flown; the others are checkpoints that are only waypoints. */
const counted = computed(() => new Set(countedSteps(track.value)));
const stepLabel = (gateId: string) => {
  const g = track.value.gates.find((x) => x.id === gateId);
  return g ? `${g.id} · ${tb.value.kinds[g.kind]}` : gateId;
};
function setSetting<K extends keyof TrackSettings>(key: K, value: TrackSettings[K]) {
  edit(setSettings(track.value, { [key]: value } as Partial<TrackSettings>));
}
function toggleSuggested(id: string) {
  const list = track.value.suggested ?? [];
  setSetting('suggested', list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
}
const selectValue = (e: Event) => (e.target as HTMLSelectElement).value;
const issueText = (i: TrackIssue) => (i.code === 'invalid' ? tb.value.issues.invalid(i.detail ?? '') : tb.value.issues[i.code]);
const issueWhere = (i: TrackIssue) => (i.gate ? tb.value.gate(i.gate) : i.slot ? tb.value.slot(i.slot) : '');
function pickIssue(i: TrackIssue) {
  if (i.gate) pick({ type: 'gate', id: i.gate });
  else if (i.slot) pick({ type: 'slot', id: i.slot });
  focusSelection();
}

// ---- Keys ----

function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement;
  if (reviewing.value || comparing.value || offer.value) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 's') { // from a field too: what is typed there counts first
    e.preventDefault();
    if (target.matches('input, textarea')) target.blur();
    save().catch(console.error);
    return;
  }
  if (target.closest('input, select, textarea')) return;
  if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) undo();
  else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) redo();
  else if (ctrl && e.key.toLowerCase() === 'd') duplicate();
  else if (ctrl && e.key.toLowerCase() === 'c') copyGate();
  else if (ctrl && e.key.toLowerCase() === 'v') paste();
  else if (!ctrl && e.key.toLowerCase() === 'g') snap.value = !snap.value;
  else if (ctrl && e.key.toLowerCase() === 'a') pickAllGates();
  else if (e.key === 'Delete' || e.key === 'Backspace') remove();
  else if (!ctrl && e.key.toLowerCase() === 'w') mode.value = 'move';
  else if (!ctrl && e.key.toLowerCase() === 'e') mode.value = 'select';
  else if (!ctrl && e.key.toLowerCase() === 'r') mode.value = 'turn';
  else if (!ctrl && e.key.toLowerCase() === 'f') focusSelection();
  else if (e.key === 'Escape') pick(null);
  else return;
  e.preventDefault();
}
const beforeUnload = (e: BeforeUnloadEvent) => { if (!keepNow()) e.preventDefault(); };

const sceneryPanel = ref<HTMLElement>();
/** What is open, in geodata's release catalogue, with the place it needs. */
const catalogueUrl = computed(() => `http://${location.hostname}:8790/#/releases/${encodeURIComponent(mapOnly.value ? 'scenery:' + track.value.map : 'race:' + track.value.id)}`);

onMounted(async () => {
  view.value = viewport = createViewport(canvas.value!, {
    heading: (degrees) => { cameraHeading.value = degrees; },
    select: (next, add) => { if (preview.value === 'race') pick(next, add); }, // a preview is only looked at
    drag: onDrag,
    error: (m) => { message.value = m; },
  });
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', beforeUnload);
  catalog = await loadPlaceCatalog().all.catch(() => []);
  mapIds.value = [...new Set([...MAPS.map((m) => m.id), ...catalog.map((p) => p.slug)])];
  try {
    await loadTracks();
  } catch {
    message.value = tb.value.loadFailed;
    return;
  }
  const params = new URL(location.href).searchParams;
  const wanted = params.get('track');
  // ?map=<place> (geodata's "New track here"): that map, ready for a new track on it.
  const onMap = params.get('map');
  if (onMap && !wanted && !mapIds.value.includes(onMap)) {
    message.value = tb.value.loadFailed;
    return;
  }
  if (onMap && !wanted) {
    try {
      await openMap(onMap);
    } catch {
      message.value = tb.value.loadFailed;
      return;
    }
    if (params.get('panel') === 'scenery') sceneryPanel.value?.scrollIntoView();
    reviewLink();
    return;
  }
  // A new course never saved: only this browser has it.
  const fresh = wanted && !tracks.value.some((x) => x.id === wanted) ? readUnsaved(unsavedKey({ id: wanted }, false)) : null;
  if (fresh) {
    await useMap(fresh.track.map);
    edits.reset(fresh.track);
    newMap.value = fresh.track.map;
    show(fresh.track);
    const at = fresh.track.slots[0]?.position ?? newMapStart();
    viewport?.focus([at[0], viewport.groundAt(at[0], at[2]), at[2]], 90);
    message.value = tb.value.kept.restored;
    return;
  }
  const first = tracks.value.find((x) => x.id === wanted) ?? tracks.value[0];
  if (first) await open(first);
  if (wanted === first?.id) reviewLink();
  // ?panel=scenery (geodata's "Race scenery"): the race-only objects in sight.
  if (params.get('panel') === 'scenery') sceneryPanel.value?.scrollIntoView();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', beforeUnload);
  viewport?.dispose();
});
</script>

<template>
  <div class="builder" :inert="opening">
    <ReleaseReview
      v-if="reviewing" v-bind="reviewed" :ticks="ticks" :unsaved="{ race: dirtyRace, scenery: dirtyScenery }"
      @tick="tick" @release="release().catch(console.error)" @close="reviewing = false"
      @show="(id, p) => showProblem(id, p).catch(console.error)" @issue="(i) => { reviewing = false; pickIssue(i); }"
      @open="(id) => openTied(id).catch(console.error)" @compare="reviewing = false; compare()" />
    <CompareVersions
      v-if="comparing && compared.length" :parts="compared" :choices="choices" @choose="choose" @show="showDifference"
      @apply="applyMerge().catch(console.error)" @close="comparing = false" />
    <dialog v-if="offer" ref="offerDialog" class="review" aria-labelledby="offer-heading" @cancel.prevent>
      <h2 id="offer-heading">{{ tb.kept.title }}</h2>
      <p>{{ tb.kept.text(mapOnly ? mapName(track.map) : track.id, new Date(offer.at).toLocaleString()) }}</p>
      <p v-if="offer.base !== baseOf()" class="dirty">{{ tb.kept.changed }}</p>
      <button class="primary" autofocus :title="tb.kept.restoreTip" @click="answerOffer(true)">{{ tb.kept.restore }}</button>
      <button :title="tb.kept.discardTip" @click="answerOffer(false)">{{ tb.kept.discard }}</button>
    </dialog>
    <header class="bar">
      <b class="title">{{ tb.title }}</b>
      <a href="?model" :title="tb.tips.models">{{ tb.models }}</a>
      <label class="opener">
        <span>{{ tb.open }}</span>
        <select :value="opened" :title="tb.tips.track" @change="onPickTrack">
          <option v-if="!mapOnly && !current" :value="opened">{{ track.id }}</option>
          <optgroup :label="tb.races">
            <option v-for="row in entries" :key="row.track.id" :value="row.track.id">{{ row.track.id }} · {{ mapName(row.track.map) }}</option>
          </optgroup>
          <optgroup :label="tb.mapScenery">
            <option v-for="m in mapIds" :key="m" :value="'map/' + m">{{ mapName(m) }} · {{ tb.sceneryOnly }}</option>
          </optgroup>
        </select>
      </label>
      <a :href="catalogueUrl" target="_blank" :title="tb.catalogueTip">{{ tb.catalogue }} ↗</a>
      <span class="group">
        <button :disabled="!canUndo" :title="tb.tips.undo" @click="undo">↶ {{ tb.undo }}</button>
        <button :disabled="!canRedo" :title="tb.tips.redo" @click="redo">↷ {{ tb.redo }}</button>
      </span>
      <span v-if="!mapOnly" class="group">
        <span>{{ tb.add }}:</span>
        <button v-for="k in KINDS" :key="k" :title="`${tb.tips.kinds[k]}. ${tb.tips.addHere}`" @click="add(k)">{{ tb.kinds[k] }}</button>
        <button :title="tb.tips.addSlot" @click="addStartSlot">{{ tb.addSlot }}</button>
      </span>
      <span class="spacer" />
      <button v-if="!mapOnly" :title="tb.tips.testFly" @click="testFly()">▶ {{ tb.testFly }}</button>
      <button :title="mapOnly ? tb.tips.exportScenery : tb.tips.exportJson" @click="exportJson">{{ tb.exportJson }}</button>
      <button :title="tb.tips.importJson" @click="importInput?.click()">{{ tb.importJson }}</button>
      <input ref="importInput" type="file" accept=".json,application/json" hidden @change="importJson">
      <div class="parts">
        <span class="group" :title="tb.stateTips[raceState]">
          <span class="hint">{{ tb.track }}</span>
          <b v-if="!mapOnly">{{ track.id }}</b><span v-else>{{ tb.noRace }}</span>
          <span v-if="!mapOnly" class="state" :class="raceState">{{ tb.states[raceState] }}</span>
        </span>
        <span class="group">
          <span class="hint" :title="tb.props.mapTip">{{ tb.mapScenery }} · {{ mapName(track.map) }}</span>
          <select v-if="sceneryDraft" :value="version" :disabled="tiedHere" :title="tiedHere ? tb.version.tied : tb.version.tip" :aria-label="tb.mapScenery" @change="setVersion(selectValue($event) as Version)">
            <option value="draft">{{ tb.version.draft }}</option>
            <option value="released">{{ tb.version.released }}</option>
          </select>
          <b v-else :title="tb.version.none">{{ tb.version.released }}</b>
          <span v-if="dirtyScenery || against.scenery" class="state" :class="sceneryState" :title="tb.sceneryTips[sceneryState]">{{ tb.states[sceneryState] }}</span>
          <span v-if="version === 'released'" class="hint" :title="tb.version.tip">{{ tb.version.kept }}</span>
        </span>
        <button v-if="against.race || against.scenery" :disabled="busy" :title="tb.compare.openTip" @click="compare">{{ tb.compare.open }}</button>
        <span class="spacer" />
        <button :class="{ primary: dirty }" :disabled="busy || !dirty" :title="dirty ? tb.tips.save : tb.tips.nothingToSave" @click="save">{{ tb.save }}</button>
        <button :class="{ primary: !dirty && (raceDraft || sceneryDraft) }" :disabled="busy" :title="tb.tips.release" @click="reviewRelease()">{{ tb.release }}</button>
      </div>
    </header>

    <aside class="left">
      <section v-if="!mapOnly">
        <h2>{{ tb.course }}</h2>
        <ol class="steps">
          <li
            v-for="(s, i) in track.sequence" :key="i"
            :class="{ on: isPicked('gate', s.gate), drop: dragTo === i && dragFrom !== i }"
            draggable="true" :title="tb.tips.dragStep"
            @dragstart="dragFrom = i" @dragover.prevent="dragTo = i" @drop.prevent="dropStep(i)" @dragend="dragFrom = dragTo = null"
          >
            <button class="link" :title="tb.tips.pickStep" @click="pick({ type: 'gate', id: s.gate }, $event.shiftKey); if (!$event.shiftKey) focusSelection()">
              {{ i + 1 }}. {{ stepLabel(s.gate) }}<i v-if="!counted.has(i)" :title="tb.tips.onlyWaypoint"> &middot; {{ tb.onlyWaypoint }}</i><i v-if="s.twoWay"> &middot; {{ tb.twoWay }}</i><i v-else-if="s.reverse"> · {{ tb.reversed }}</i>
            </button>
            <span class="tools">
              <button :title="tb.earlier" :disabled="i === 0" @click="edit(moveStep(track, i, i - 1))">↑</button>
              <button :title="tb.later" :disabled="i === track.sequence.length - 1" @click="edit(moveStep(track, i, i + 1))">↓</button>
              <button :title="tb.twoWayTip" :aria-pressed="!!s.twoWay" @click="edit(twoWayStep(track, i))">{{ tb.twoWay }}</button>
              <button :title="tb.reverse" @click="edit(reverseStep(track, i))">⇄</button>
              <button :title="tb.removeStep" @click="edit(removeStep(track, i))">✕</button>
            </span>
          </li>
        </ol>
      </section>
      <section v-if="!mapOnly">
        <h2>{{ tb.slots }}</h2>
        <ul class="steps">
          <li v-for="s in track.slots" :key="s.id" :class="{ on: isPicked('slot', s.id) }">
            <button class="link" :title="tb.tips.pickSlot" @click="pick({ type: 'slot', id: s.id }, $event.shiftKey); if (!$event.shiftKey) focusSelection()">{{ tb.slot(s.id) }}</button>
          </li>
        </ul>
      </section>
      <RoadEditor
        v-if="preview === 'race'" :track="track" :picked="selection?.type === 'point' ? selection.id : null"
        :shared="placeOnMap" :view="view" :map-only="mapOnly" v-model:whole="wholeRoad"
        @edit="edit" @pick="pickRoadPoint" @scope="switchRoadScope" />
      <section ref="sceneryPanel">
        <h2 :title="tb.props.scope">{{ tb.props.title }}</h2>
        <p class="hint">{{ tb.props.scope }}</p>
        <label :title="tb.props.scope">{{ tb.props.visibility }}
          <select :value="placeOnMap ? 'map' : 'race'" :disabled="mapOnly" :title="tb.props.scope" @change="rememberScope(selectValue($event) === 'map')">
            <option value="race" :title="tb.props.raceTip">{{ tb.props.race }}</option>
            <option value="map" :title="tb.props.mapTip">{{ tb.props.map }}</option>
          </select>
        </label>
        <label :title="tb.props.choose">{{ tb.props.model }}
          <button @click="browsing = 'place'">{{ objectKind ? modelName(objectKind) : '' }} ▾</button>
        </label>
        <button :title="tb.props.addTip" :disabled="!objectKind" @click="placeObject">{{ tb.props.add }}</button>
        <p v-if="visibleObjects?.length" class="hint" :title="tb.along.trianglesTip">{{ tb.along.total(visibleObjects.length, sceneryCount('high'), sceneryCount('low')) }}</p>
        <ul class="steps">
          <li v-for="obj in visibleObjects" :key="obj.id" :class="{ on: isPicked('object', obj.id) }">
            <button class="link" :title="tb.props.pick" @click="pick({ type: 'object', id: obj.id }, $event.shiftKey); if (!$event.shiftKey) focusSelection()">{{ localId(obj.id) }} · {{ modelName(obj.kind) }}</button>
          </li>
        </ul>
        <template v-if="removedBuildings.length">
          <h3 :title="tb.building.removedTip">{{ tb.building.removed }}</h3>
          <ul class="steps">
            <li v-for="b in removedBuildings" :key="b.id">
              <button class="link" :title="b.lost ? tb.building.lostTip : tb.building.look" @click="lookAt(b.position)">{{ tb.building.kinds[b.kind] }} · {{ localId(b.id) }}<i v-if="b.lost"> · {{ tb.building.lost }}</i></button>
              <button :title="tb.building.restoreTip" @click="bringBack(b.id)">{{ tb.building.restore }}</button>
            </li>
          </ul>
        </template>
      </section>
      <section v-if="!mapOnly">
        <h2>{{ tb.settings }}</h2>
        <label :title="tb.tips.settings.layout">{{ tb.settingFields.layout }}
          <select :value="track.layout" @change="setSetting('layout', selectValue($event) as RaceTrack['layout'])">
            <option v-for="(name, k) in tb.options.layout" :key="k" :value="k">{{ name }}</option>
          </select>
        </label>
        <label :title="tb.tips.settings.format">{{ tb.settingFields.format }}
          <select :value="track.format" :disabled="track.layout === 'oneWay'" @change="setSetting('format', selectValue($event) as RaceTrack['format'])">
            <option v-for="(name, k) in tb.options.format" :key="k" :value="k">{{ name }}</option>
          </select>
        </label>
        <label v-if="track.layout === 'circuit' && track.format === 'laps'" :title="tb.tips.settings.laps">{{ tb.settingFields.laps }}
          <input type="number" min="1" max="99" :value="track.laps" @change="setSetting('laps', numberOf($event) ?? 1)">
        </label>
        <label :title="tb.tips.settings.start">{{ tb.settingFields.start }}
          <select :value="track.start" @change="setSetting('start', selectValue($event) as RaceTrack['start'])">
            <option v-for="(name, k) in tb.options.start" :key="k" :value="k">{{ name }}</option>
          </select>
        </label>
        <label :title="tb.tips.settings.missedGate">{{ tb.settingFields.missedGate }}
          <select :value="track.missedGate" @change="setSetting('missedGate', selectValue($event) as RaceTrack['missedGate'])">
            <option v-for="(name, k) in tb.options.missedGate" :key="k" :value="k">{{ name }}</option>
          </select>
        </label>
        <label v-if="track.missedGate === 'penalty'" :title="tb.tips.settings.penaltySeconds">{{ tb.settingFields.penaltySeconds }}
          <input type="number" min="0" step="0.5" :value="track.penaltySeconds" @change="setSetting('penaltySeconds', numberOf($event) ?? 2)">
        </label>
        <label :title="tb.tips.settings.crash">{{ tb.settingFields.crash }}
          <select :value="track.crash" @change="setSetting('crash', selectValue($event) as RaceTrack['crash'])">
            <option v-for="(name, k) in tb.options.crash" :key="k" :value="k">{{ name }}</option>
          </select>
        </label>
        <label :title="tb.tips.settings.guide">{{ tb.settingFields.guide }}
          <select :value="track.guide" @change="setSetting('guide', selectValue($event) as RaceTrack['guide'])">
            <option v-for="(name, k) in tb.options.guide" :key="k" :value="k">{{ name }}</option>
          </select>
        </label>
        <label class="check" :title="tb.tips.settings.solidGates">
          <input type="checkbox" :checked="track.solidGates" @change="setSetting('solidGates', ($event.target as HTMLInputElement).checked)">
          {{ tb.settingFields.solidGates }}
        </label>
        <div class="chips" :title="tb.tips.settings.suggested">
          <span>{{ tb.settingFields.suggested }}</span>
          <button
            v-for="a in raceable" :key="a.id" class="chip" :aria-pressed="track.suggested?.includes(a.id) ?? false"
            @click="toggleSuggested(a.id)"
          >
            {{ a.id }}
          </button>
        </div>
      </section>
      <section v-if="!mapOnly">
        <h2>{{ tb.testing }}</h2>
        <label :title="tb.tips.gameAddress">{{ tb.gameAddress }}<input v-model.lazy="gameAddress" spellcheck="false"></label>
      </section>
      <section>
        <h2>{{ tb.newTrack }}</h2>
        <label :title="tb.tips.newTrackId">{{ tb.newTrackId }}<input v-model="newId" placeholder="town-pole-slalom"></label>
        <label :title="tb.tips.newTrackMap">{{ tb.map }}
          <select v-model="newMap"><option v-for="m in mapIds" :key="m" :value="m">{{ m }}</option></select>
        </label>
        <button :title="tb.tips.newTrack" @click="createTrack">{{ tb.newTrack }}</button>
      </section>
    </aside>

    <main class="view">
      <canvas ref="canvas" />
      <ToolBar v-model:mode="mode" v-model:snap="snap" />
      <div class="look">
        <label v-if="!mapOnly" :title="tb.preview.tip">{{ tb.preview.title }}
          <select :value="preview" @change="setPreview(selectValue($event) as Preview)">
            <option value="race">{{ tb.preview.race }}</option>
            <option value="free">{{ tb.preview.free }}</option>
            <option value="released" :disabled="!releasedHere">{{ releasedHere ? tb.preview.released : tb.preview.noReleased }}</option>
          </select>
        </label>
        <p v-if="preview !== 'race'" class="hint">{{ preview === 'free' ? tb.preview.freeTip : tb.preview.releasedTip }}</p>
        <details>
          <summary :title="tb.layers.tip">{{ tb.layers.title }}<template v-if="hiddenLayers"> · {{ tb.layers.hidden(hiddenLayers) }}</template></summary>
          <label v-for="k in mapOnly ? LAYERS.filter(inFree) : LAYERS" :key="k" class="check" :title="preview === 'free' && !inFree(k) ? tb.layers.notInFree : tb.layers.tips[k]">
            <input type="checkbox" :checked="layers[k] && (preview !== 'free' || inFree(k))" :disabled="preview === 'free' && !inFree(k)"
              @change="setLayers({ ...layers, [k]: ($event.target as HTMLInputElement).checked })">
            {{ tb.layers.names[k] }}
          </label>
          <p class="hint">{{ tb.layers.tip }}</p>
        </details>
      </div>
      <div class="compass" role="img" :aria-label="tb.cameraHeading(cameraHeading)" :title="tb.cameraHeading(cameraHeading)">
        <div class="compass-dial" aria-hidden="true">
          <div class="compass-needle" :style="{ transform: 'rotate(' + -cameraHeading + 'deg)' }">
            <b :style="{ transform: 'rotate(' + cameraHeading + 'deg)' }">{{ tb.north }}</b>
          </div>
        </div>
        <span aria-hidden="true">{{ cameraHeading }}&#176;</span>
      </div>
      <p class="help">{{ tb.help }}</p>
      <p v-if="message" class="message" @click="message = ''">{{ message }}</p>
    </main>

    <aside class="right">
      <p v-if="others.length" class="hint picked">
        {{ tb.pickedMore(others.length) }}
        <button :title="tb.tips.removePicked" class="danger" @click="remove">{{ tb.removePicked(others.length + 1) }}</button>
      </p>
      <section v-if="gate">
        <h2>{{ tb.gate(gate.id) }}</h2>
        <label :title="tb.tips.fields.kind">{{ tb.fields.kind }}
          <select :value="gate.kind" @change="setKind">
            <option v-for="k in KINDS" :key="k" :value="k">{{ tb.kinds[k] }}</option>
          </select>
        </label>
        <div class="xyz">
          <label :title="tb.tips.fields.x">{{ tb.fields.x }}<input type="number" step="0.5" :value="round(gate.position[0])" @change="setGateAxis(0, $event)"></label>
          <label :title="tb.tips.fields.y">{{ tb.fields.y }}<input type="number" step="0.5" :value="round(gate.position[1])" @change="setGateAxis(1, $event)"></label>
          <label :title="tb.tips.fields.z">{{ tb.fields.z }}<input type="number" step="0.5" :value="round(gate.position[2])" @change="setGateAxis(2, $event)"></label>
        </div>
        <div class="xyz">
          <label :title="tb.tips.fields.heading">{{ tb.fields.heading }}<input type="number" step="15" :value="round(gate.heading * DEG, 1)" @change="setGateAngle('heading', $event)"></label>
          <label :title="tb.tips.fields.pitch">{{ tb.fields.pitch }}<input type="number" step="15" :value="round((gate.pitch ?? 0) * DEG, 1)" @change="setGateAngle('pitch', $event)"></label>
          <label :title="tb.tips.fields.roll">{{ tb.fields.roll }}<input type="number" step="15" :value="round((gate.roll ?? 0) * DEG, 1)" @change="setGateAngle('roll', $event)"></label>
        </div>
        <div class="xyz">
          <label v-if="gate.kind !== 'pole'" :title="tb.tips.fields.width">{{ tb.fields.width }}<input type="number" min="0.1" step="0.25" :value="gate.width" @change="setGateNumber('width', $event)"></label>
          <label :title="tb.tips.fields.height">{{ tb.fields.height }}<input type="number" min="0.1" step="0.25" :value="gate.height" @change="setGateNumber('height', $event)"></label>
        </div>
        <label v-if="gate.kind === 'checkpoint'" class="check" :title="tb.tips.required">
          <input type="checkbox" :checked="!!gate.required" @change="setGate({ required: ($event.target as HTMLInputElement).checked || undefined })"> {{ tb.required }}
        </label>
        <template v-if="gate.kind === 'pole' || gate.kind === 'bar'">
          <label :title="tb.tips.fields.side">{{ tb.fields.side }}
            <select :value="gate.side ?? sideOptions[gate.kind === 'pole' ? 1 : 0]" @change="setGate({ side: selectValue($event) as GateSide })">
              <option v-for="s in sideOptions" :key="s" :value="s">{{ tb.sides[s] }}</option>
            </select>
          </label>
          <div class="xyz">
            <label :title="tb.tips.fields.reach">{{ tb.fields.reach }}<input type="number" min="1" step="1" :value="gate.reach" @change="setGateNumber('reach', $event)"></label>
            <label :title="tb.tips.fields.extend">{{ tb.fields.extend }}<input type="number" min="0" step="0.5" :value="gate.extend" :placeholder="gate.kind === 'pole' ? '3' : '2'" @change="setGateNumber('extend', $event)"></label>
          </div>
        </template>
        <label :title="levels.length > 1 ? tb.levels.tip : tb.levels.none">{{ tb.levels.title }}
          <select :value="levelIndex" :disabled="levels.length < 2" :title="levels.length > 1 ? tb.levels.tip : tb.levels.none" @change="toLevel">
            <option v-if="levelIndex < 0" :value="-1" disabled>{{ tb.levels.other }}</option>
            <option v-for="(y, n) in levels" :key="n" :value="n" :title="tb.levels.tip">{{ n ? tb.levels.level(round(y)) : tb.levels.ground(round(y)) }}</option>
          </select>
        </label>
        <div class="buttons">
          <button :disabled="!inCourse" :title="tb.tips.flyFromGate" @click="testFly('gate')">▶ {{ tb.flyFromHere }}</button>
          <button :title="tb.tips.faceNext" @click="faceNext">{{ tb.faceNext }}</button>
          <button :title="tb.tips.toGround" @click="toGround">{{ tb.toGround }}</button>
          <button :title="tb.tips.addStep" @click="edit(addStep(track, gate.id))">{{ tb.addStep }}</button>
          <button :title="tb.tips.focus" @click="focusSelection">{{ tb.focus }} (F)</button>
          <button :title="tb.tips.duplicate" @click="duplicate">{{ tb.duplicate }}</button>
          <button :title="tb.tips.copy" @click="copyGate">{{ tb.copy }}</button>
          <button :disabled="!copied" :title="tb.tips.paste" @click="paste">{{ tb.paste }}</button>
          <button class="danger" :title="tb.tips.remove" @click="remove">{{ tb.remove }}</button>
        </div>
      </section>
      <section v-else-if="slot">
        <h2>{{ tb.slot(slot.id) }}</h2>
        <div class="xyz">
          <label :title="tb.tips.fields.x">{{ tb.fields.x }}<input type="number" step="0.5" :value="round(slot.position[0])" @change="setSlotAxis(0, $event)"></label>
          <label :title="tb.tips.fields.z">{{ tb.fields.z }}<input type="number" step="0.5" :value="round(slot.position[2])" @change="setSlotAxis(2, $event)"></label>
          <label :title="tb.tips.fields.slotHeading">{{ tb.fields.heading }}<input type="number" step="15" :value="round(slot.heading * DEG, 1)" @change="setSlot({ heading: (numberOf($event) ?? 0) / DEG })"></label>
        </div>
        <div class="xyz">
          <label :title="tb.tips.fields.agl">{{ tb.fields.agl }}<input type="number" min="0" step="0.5" :value="slot.agl" @change="setSlot({ agl: numberOf($event) })"></label>
          <label :title="tb.tips.fields.speed">{{ tb.fields.speed }}<input type="number" min="0" step="1" :value="slot.speed" @change="setSlot({ speed: numberOf($event) })"></label>
        </div>
        <div class="buttons">
          <button :title="tb.tips.flyFromSlot" @click="testFly('slot')">▶ {{ tb.flyFromHere }}</button>
          <button :title="tb.tips.focus" @click="focusSelection">{{ tb.focus }} (F)</button>
          <button :title="tb.tips.duplicate" @click="duplicate">{{ tb.duplicate }}</button>
          <button class="danger" :title="tb.tips.remove" @click="remove">{{ tb.remove }}</button>
        </div>
      </section>
      <section v-else-if="object">
        <h2>{{ tb.object(localId(object.id)) }}</h2>
        <p class="hint">{{ permanent(object.id) ? tb.props.mapTip : tb.props.raceTip }}</p>
        <label :title="tb.props.transfer">{{ tb.props.visibility }}
          <select :value="permanent(object.id) ? 'map' : 'race'" :disabled="mapOnly" :title="tb.props.transfer" @change="switchScope(selectValue($event) === 'map')">
            <option value="race" :title="tb.props.raceTip">{{ tb.props.race }}</option>
            <option value="map" :title="tb.props.mapTip">{{ tb.props.map }}</option>
          </select>
        </label>
        <label :title="tb.props.kindTip">{{ tb.fields.kind }}
          <button @click="browsing = 'swap'">{{ modelName(object.kind) }} ▾</button>
        </label>
        <a :href="`?model=${object.kind}`" target="_blank" :title="tb.props.editModelTip">{{ tb.props.editModel }}</a>
        <div class="xyz">
          <label :title="tb.tips.fields.x">{{ tb.fields.x }}<input type="number" step="0.5" :value="round(object.position[0])" @change="setObjectAxis(0, $event)"></label>
          <label :title="tb.props.yTip">{{ tb.fields.y }}<input type="number" step="0.5" :value="round(object.position[1])" @change="setObjectAxis(1, $event)"></label>
          <label :title="tb.tips.fields.z">{{ tb.fields.z }}<input type="number" step="0.5" :value="round(object.position[2])" @change="setObjectAxis(2, $event)"></label>
        </div>
        <div class="xyz">
          <label :title="tb.props.headingTip">{{ tb.fields.heading }}<input type="number" step="15" :value="round(object.heading * DEG, 1)" @change="setObject({ heading: (numberOf($event) ?? 0) / DEG })"></label>
          <label :title="tb.props.pitchTip">{{ tb.fields.pitch }}<input type="number" step="5" :value="round((object.pitch ?? 0) * DEG, 1)" @change="setObject({ pitch: (numberOf($event) ?? 0) / DEG })"></label>
          <label :title="tb.props.rollTip">{{ tb.fields.roll }}<input type="number" step="5" :value="round((object.roll ?? 0) * DEG, 1)" @change="setObject({ roll: (numberOf($event) ?? 0) / DEG })"></label>
        </div>
        <div v-if="stretches" class="xyz">
          <label v-for="(name, axis) in tb.props.scaleAxes" :key="axis" :title="tb.props.stretchTip">{{ name }}<input type="number" min="0.1" step="0.1" :value="round(scales[axis])" @change="setScale(axis as 0 | 1 | 2, $event)"></label>
        </div>
        <label v-else :title="tb.props.scaleTip">{{ tb.props.scale }}<input type="number" min="0.1" step="0.1" :value="round(scales[0])" @change="setScale(null, $event)"></label>
        <label v-if="kindPicked?.bends" :title="tb.along.bendTip">{{ tb.along.bend }}<input type="number" step="5" min="-180" max="180" :value="round((object.bend ?? 0) * DEG, 1)" @change="setBend"></label>
        <p v-if="bendRadius" class="hint">{{ tb.along.radius(round(bendRadius, 1)) }}</p>
        <template v-if="beside">
          <label :title="tb.along.gapTip">{{ tb.along.gap }}<input type="number" step="0.1" :value="round(beside.gap, 2)" @change="followRoad(0, numberOf($event))"></label>
          <label :title="tb.along.moreTip">{{ tb.along.more }}<input v-model.number="moreAlong" type="number" min="1" max="200" step="1"></label>
          <div class="buttons">
            <button :title="tb.along.fitTip" @click="followRoad(0)">{{ tb.along.fit }}</button>
            <button :title="tb.along.addTip" :disabled="!(moreAlong >= 1)" @click="followRoad(Math.min(200, Math.floor(moreAlong)))">{{ tb.along.add }}</button>
          </div>
        </template>
        <p v-if="pickedModel" class="hint" :title="tb.along.trianglesTip">{{ tb.along.triangles(countOf(pickedModel, 'high').toLocaleString(), countOf(pickedModel, 'low').toLocaleString()) }}</p>
        <label :title="levels.length > 1 ? tb.levels.tip : tb.levels.none">{{ tb.levels.title }}
          <select :value="levelIndex" :disabled="levels.length < 2" :title="levels.length > 1 ? tb.levels.tip : tb.levels.none" @change="toLevel">
            <option v-if="levelIndex < 0" :value="-1" disabled>{{ tb.levels.other }}</option>
            <option v-for="(y, n) in levels" :key="n" :value="n" :title="tb.levels.tip">{{ n ? tb.levels.level(round(y)) : tb.levels.ground(round(y)) }}</option>
          </select>
        </label>
        <div class="buttons">
          <button :title="tb.props.groundTip" @click="objectToGround">{{ tb.toGround }}</button>
          <button :title="tb.props.layTip" @click="layObject(true)">{{ tb.props.lay }}</button>
          <button v-if="object.pitch || object.roll" :title="tb.props.uprightTip" @click="layObject(false)">{{ tb.props.upright }}</button>
          <button :title="tb.props.moveTip" @click="moveObjectHere">{{ tb.props.move }}</button>
          <button :title="tb.tips.focus" @click="focusSelection">{{ tb.focus }} (F)</button>
          <button :title="tb.props.duplicateTip" @click="duplicate">{{ tb.duplicate }}</button>
          <button class="danger" :title="tb.props.removeTip" @click="remove">{{ tb.remove }}</button>
        </div>
      </section>
      <section v-else-if="building && isBuildingKind(building.kind)">
        <h2>{{ tb.building.kinds[building.kind] }}</h2>
        <p class="hint">{{ tb.building.hint }}</p>
        <p class="hint">{{ tb.building.size(round(building.width, 1), round(building.length, 1), round(roofOf(building) - (building.ground ?? 0), 1)) }}</p>
        <label :title="tb.building.scope">{{ tb.building.where }}
          <select :value="placeOnMap ? 'map' : 'race'" :disabled="mapOnly" :title="tb.building.scope" @change="rememberScope(selectValue($event) === 'map')">
            <option value="race" :title="tb.props.raceTip">{{ tb.props.race }}</option>
            <option value="map" :title="tb.props.mapTip">{{ tb.props.map }}</option>
          </select>
        </label>
        <div class="buttons">
          <button :title="tb.building.replaceTip" @click="browsing = 'replace'">{{ tb.building.replace }}</button>
          <button :title="tb.tips.focus" @click="focusSelection">{{ tb.focus }} (F)</button>
          <button class="danger" :title="tb.building.removeTip" @click="remove">{{ tb.remove }}</button>
        </div>
      </section>
      <p v-else-if="roadPoint" class="hint">{{ tb.roads.picked(localId(roadPoint.road.id), roadPoint.index + 1) }}</p>
      <p v-else class="hint">{{ tb.nothingPicked }}</p>

      <section v-if="!mapOnly">
        <h2>{{ tb.checks }}</h2>
        <p v-if="!issues.length" class="hint">{{ tb.allGood }}</p>
        <ul class="issues">
          <li v-for="(i, n) in issues" :key="n" :class="i.level">
            <button class="link" :title="tb.tips.issue" @click="pickIssue(i)">
              <b v-if="issueWhere(i)">{{ issueWhere(i) }}: </b>{{ issueText(i) }}
            </button>
          </li>
        </ul>
      </section>
    </aside>
    <ModelCatalogue v-if="browsing" :models="placeable" :current="browsing === 'swap' ? object?.kind : browsing === 'place' ? objectKind : undefined" :title="browsing === 'swap' ? t.catalogue.swapTitle : browsing === 'replace' ? t.catalogue.replaceTitle : t.catalogue.placeTitle" @pick="onBrowsed" @close="browsing = null" />
  </div>
</template>

<style>
html, body, #app { margin: 0; height: 100%; background: #0d141b; color: #e6edf3; font: 13px/1.4 system-ui, sans-serif; }
</style>

<style scoped src="./panels.css"></style>
