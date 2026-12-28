// Map/race object placement, building replacement, bend radius, along-road rows, and scaling (extracted from App.vue).
import { computed, ref, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { buildingAt } from '@f-light/core/buildings';
import { alongRoad, besideRoad } from '@f-light/core/editor/alongRoad';
import { addObject, updateObject } from '@f-light/core/editor/edits';
import type { Surfaces } from '@f-light/core/editor/levels';
import type { FieldMap } from '@f-light/core/map';
import type { Vec3 } from '@f-light/core/math';
import { canBend } from '@f-light/core/model/bend';
import { MODELS } from '@f-light/core/model/models';
import { findModel, findProp, scaleOf, type MapObject, type MapObjects } from '@f-light/core/props';
import type { RaceTrack } from '@f-light/core/race/track';
import { removeBuilding, restoreBuilding, standing, withNoBuilding } from './buildings';
import { countOf } from './modelCounts';
import { changeScope, onMap as permanent } from './scopes';
import type { Selection, Viewport } from './viewport';
import type { t } from './i18n';

const DEG = 180 / Math.PI;
const round = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;

export interface ObjectEditingDeps {
  tb: ComputedRef<typeof t.builder>;
  track: ShallowRef<RaceTrack>;
  object: ComputedRef<MapObject | undefined>;
  building: ComputedRef<ReturnType<typeof standing> | undefined>;
  others: Ref<Selection[]>;
  mapOnly: Ref<boolean>;
  placeOnMap: Ref<boolean>;
  layer: ComputedRef<MapObjects>;
  workingToken: () => string;
  message: Ref<string>;
  getMap: () => FieldMap | undefined;
  getViewport: () => Viewport | undefined;
  surfaces: (except: string[], scenery?: RaceTrack['scenery']) => Surfaces | undefined;
  numberOf: (e: Event) => number | undefined;
  moveAxis: (axis: 0 | 1 | 2, v: number) => void;
  edit: (next: RaceTrack) => void;
  pick: (next: Selection | null, add?: boolean, keep?: Selection[]) => void;
  focusSelection: () => void;
}

export function useObjectEditing(deps: ObjectEditingDeps) {
  const placeable = MODELS.filter((model) => model.placing);
  const objectKind = ref(placeable[0]?.id);
  /** The catalogue is open: for the next object, to swap the picked one's model, or for one in place of a building. */
  const browsing = ref<'place' | 'swap' | 'replace' | null>(null);
  /** How many more pieces the next click adds. */
  const moreAlong = ref(5);

  // ---- Map and race objects ----
  function rememberScope(value: boolean) {
    deps.placeOnMap.value = value;
    localStorage.setItem('builder.scope.' + deps.track.value.map, value ? 'map' : 'race');
  }

  function finishObject(result: { track: RaceTrack; id: string }, shared: boolean) {
    const { track: next, renamed } = changeScope(result.track, [result.id], shared, deps.layer.value);
    deps.edit(next);
    deps.pick({ type: 'object', id: renamed.get(result.id) ?? result.id });
  }

  function switchScope(shared: boolean) {
    if (!deps.object.value || deps.mapOnly.value) return;
    const ids = [...deps.others.value.filter((o) => o.type === 'object').map((o) => o.id), deps.object.value.id];
    const result = changeScope(deps.track.value, ids, shared, deps.layer.value);
    rememberScope(shared);
    deps.edit(result.track);
    const group = ids.map((id): Selection => ({ type: 'object', id: result.renamed.get(id) ?? id }));
    deps.pick(group.pop()!, false, group);
  }

  const visibleObjects = computed(() => deps.track.value.scenery?.objects.filter((o) => permanent(o.id) === deps.placeOnMap.value));
  /** The triangles of the objects listed. */
  const sceneryCount = (detail: 'high' | 'low') => (visibleObjects.value ?? []).reduce((n, o) => {
    const m = findModel(o.kind);
    return m ? n + countOf(m, detail) : n;
  }, 0).toLocaleString();

  function setObject(patch: Partial<Omit<MapObject, 'id'>>) {
    if (deps.object.value) deps.edit(updateObject(deps.track.value, deps.object.value.id, patch));
  }

  function onBrowsed(id: string) {
    if (browsing.value === 'place') objectKind.value = id;
    else if (browsing.value === 'replace') replaceBuilding(id);
    else if (id !== deps.object.value?.kind) setObject({ kind: id, scale: undefined, bend: undefined });
    browsing.value = null;
  }

  function placeObject() {
    const viewport = deps.getViewport();
    if (!viewport || !objectKind.value || !deps.workingToken()) return;
    const res = addObject(deps.track.value, objectKind.value, viewport.target(), viewport.facing());
    finishObject(res, deps.placeOnMap.value);
  }

  // ---- The map's own buildings (buildings.ts) ----
  const lookAt = (at: Vec3) => deps.getViewport()?.focus(at, 40);

  /** Puts a model where the picked building stands, in one step to undo. */
  function replaceBuilding(kind: string) {
    const b = deps.building.value;
    const viewport = deps.getViewport();
    if (!b || !viewport) return;
    const cleared = removeBuilding(deps.track.value, b, deps.placeOnMap.value);
    finishObject(addObject(cleared, kind, [b.x, viewport.groundAt(b.x, b.z), b.z], b.heading ?? 0), deps.placeOnMap.value);
  }

  const removedBuildings = computed(() => {
    const map = deps.getMap();
    const removed = deps.track.value.scenery?.removed ?? [];
    const lost = new Set(map ? withNoBuilding(map.structures, removed).map((b) => b.id) : []);
    return removed.filter((b) => permanent(b.id) === deps.placeOnMap.value).map((b) => ({ ...b, lost: lost.has(b.id) }));
  });

  /** Puts it back, and picks it. */
  function bringBack(id: string) {
    const map = deps.getMap();
    const b = deps.track.value.scenery?.removed?.find((x) => x.id === id);
    if (!b || !map) return;
    deps.edit(restoreBuilding(deps.track.value, id));
    const index = buildingAt(map.structures, b.position[0], b.position[2]);
    if (index === undefined || !standing(map.structures, deps.track.value, String(index))) return;
    deps.pick({ type: 'building', id: String(index) });
    deps.focusSelection();
  }

  function moveObjectHere() {
    const viewport = deps.getViewport();
    if (viewport) setObject({ position: viewport.target(), heading: viewport.facing() });
  }

  function objectToGround() {
    const viewport = deps.getViewport();
    if (!deps.object.value || !viewport) return;
    const [x, , z] = deps.object.value.position;
    setObject({ position: [x, viewport.groundAt(x, z), z] });
  }

  function setObjectAxis(axis: 0 | 1 | 2, e: Event) {
    const v = deps.numberOf(e);
    if (v !== undefined) deps.moveAxis(axis, v);
  }

  /** Laid on what it stands on, or upright. */
  function layObject(slope: boolean) {
    const o = deps.object.value;
    if (o) setObject(slope ? deps.surfaces([o.id])?.tiltAt(o.position, o.heading) ?? {} : { pitch: 0, roll: 0 });
  }

  // ---- Round corners: a piece's bend, and rows of them along a road ----
  const kindPicked = computed(() => (deps.object.value ? findProp(deps.object.value.kind) : undefined));
  const pickedModel = computed(() => (deps.object.value ? findModel(deps.object.value.kind) : undefined));
  const lengthOf = (o: MapObject) => (findProp(o.kind)?.footprint?.length ?? 0) * scaleOf(o)[2];
  /** The radius the picked piece is bent to, m. */
  const bendRadius = computed(() => (deps.object.value?.bend ? Math.abs(lengthOf(deps.object.value) / deps.object.value.bend) : undefined));

  function setBend(e: Event) {
    const o = deps.object.value, bend = (deps.numberOf(e) ?? 0) / DEG;
    if (!o) return;
    if (canBend((kindPicked.value?.footprint?.width ?? 0) * scaleOf(o)[0], lengthOf(o), bend)) return setObject({ bend });
    deps.message.value = deps.tb.value.along.tight;
    (e.target as HTMLInputElement).value = String(round((o.bend ?? 0) * DEG, 1));
  }

  const beside = computed(() => (deps.object.value && kindPicked.value ? besideRoad(deps.object.value, kindPicked.value, deps.track.value.scenery?.roads ?? []) : undefined));

  /** Fits the picked piece to the road beside it, `more` new ones following; the last is picked, to go on from. */
  function followRoad(more: number, gap = beside.value?.gap) {
    const o = deps.object.value;
    if (!o || !kindPicked.value || !beside.value || gap === undefined) return;
    const [first, ...next] = alongRoad(o, kindPicked.value, { ...beside.value, gap }, more, deps.surfaces([o.id]));
    if (!first) return void (deps.message.value = deps.tb.value.along.tight);
    let all = updateObject(deps.track.value, o.id, first), last = o.id;
    const added: string[] = [];
    for (const fit of next) {
      const res = addObject(all, o.kind, fit.position, fit.heading);
      all = updateObject(res.track, res.id, fit);
      added.push(last = res.id);
    }
    const { track: scoped, renamed } = added.length ? changeScope(all, added, permanent(o.id), deps.layer.value) : { track: all, renamed: new Map<string, string>() };
    deps.edit(scoped);
    deps.pick({ type: 'object', id: renamed.get(last) ?? last });
    if (next.length < more) deps.message.value = deps.tb.value.along.ended(next.length);
  }

  /** Kinds that stretch have a scale for each axis; the others one for all three. */
  const stretches = computed(() => !!deps.object.value && !!findProp(deps.object.value.kind)?.stretch);
  const scales = computed<Vec3>(() => {
    const s = deps.object.value?.scale ?? 1;
    return typeof s === 'number' ? [s, s, s] : s;
  });

  function setScale(axis: 0 | 1 | 2 | null, e: Event) {
    const v = deps.numberOf(e);
    if (v === undefined || v <= 0) return void ((e.target as HTMLInputElement).value = String(scales.value[axis ?? 0]));
    const next: Vec3 = axis === null ? [v, v, v] : [...scales.value];
    if (axis !== null) next[axis] = v;
    setObject({ scale: next[0] === next[1] && next[1] === next[2] ? next[0] : next });
  }

  return {
    rememberScope,
    finishObject,
    switchScope,
    visibleObjects,
    sceneryCount,
    placeable,
    objectKind,
    browsing,
    onBrowsed,
    placeObject,
    lookAt,
    removedBuildings,
    bringBack,
    setObject,
    moveObjectHere,
    objectToGround,
    setObjectAxis,
    layObject,
    kindPicked,
    pickedModel,
    bendRadius,
    setBend,
    beside,
    moreAlong,
    followRoad,
    stretches,
    scales,
    setScale,
  };
}
