// Gate/slot/road-point editing, clipboard, levels, and viewport drag handling (extracted from App.vue).
import { computed, ref, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import {
  addGate, addSlot, duplicateGate, duplicateObject, headingToNext, moveItems, pasteGate, removeGate, removeItems,
  removeSlot, snapToGrid, updateGate, updateSlot, type GatePatch, type ItemRef,
} from '@f-light/core/editor/edits';
import type { History } from '@f-light/core/editor/history';
import { surfacesOf, type Surfaces } from '@f-light/core/editor/levels';
import type { GateKind } from '@f-light/core/gates';
import type { FieldMap } from '@f-light/core/map';
import type { Vec3 } from '@f-light/core/math';
import { findProp, type MapObject, type MapObjects, type RoadPiece, type RoadPoint } from '@f-light/core/props';
import type { RaceGate, RaceTrack, StartSlot } from '@f-light/core/race/track';
import { removeBuilding, roofOf, type standing } from './buildings';
import { editRoad, findPoint, moveRoad, pointId, slide } from './roads';
import { changeScope, onMap as permanent } from './scopes';
import type { Selection, Viewport } from './viewport';
import type { t } from './i18n';

const DEG = 180 / Math.PI;
/** Moving snaps to a grid across the ground (G); heights stay as dragged. */
const GRID = 0.5;
const round = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;
const objectIds = (list: readonly Selection[]) => list.filter((s) => s.type === 'object').map((s) => s.id);

export interface GateEditingDeps {
  tb: ComputedRef<typeof t.builder>;
  edits: History<RaceTrack>;
  track: ShallowRef<RaceTrack>;
  selection: Ref<Selection | null>;
  others: Ref<Selection[]>;
  gate: ComputedRef<RaceGate | undefined>;
  slot: ComputedRef<StartSlot | undefined>;
  object: ComputedRef<MapObject | undefined>;
  building: ComputedRef<ReturnType<typeof standing> | undefined>;
  roadPoint: ComputedRef<ReturnType<typeof findPoint> | undefined>;
  mapOnly: Ref<boolean>;
  placeOnMap: Ref<boolean>;
  layer: ComputedRef<MapObjects>;
  message: Ref<string>;
  getMap: () => FieldMap | undefined;
  getViewport: () => Viewport | undefined;
  alone: (s: Selection | null) => boolean;
  movable: (list: Selection[]) => ItemRef[];
  itemIn: (t: RaceTrack, s: Selection) => RaceGate | StartSlot | MapObject | undefined;
  edit: (next: RaceTrack) => void;
  show: (next: RaceTrack) => void;
  pick: (next: Selection | null, add?: boolean, keep?: Selection[]) => void;
  finishObject: (result: { track: RaceTrack; id: string }, shared: boolean) => void;
  lookAt: (at: Vec3) => void;
  setObject: (patch: Partial<Omit<MapObject, 'id'>>) => void;
}

export function useGateEditing(deps: GateEditingDeps) {
  /** A gate copied (Ctrl+C), kept while the builder is open, to paste into any track. */
  const copied = ref<RaceGate | null>(null);
  const snap = ref(false);
  /** Dragging or typing a point's place moves its whole road. */
  const wholeRoad = ref(false);
  // ---- Dragging in the view ----
  let previewAt = 0;
  /** What things stand on, but for the objects being moved: kept while neither changes, as a drag asks each time. */
  let known: { map: FieldMap; scenery: RaceTrack['scenery']; except: string; surfaces: Surfaces } | undefined;

  watch(wholeRoad, (whole) => deps.getViewport()?.setWholeRoad(whole));

  function surfaces(except: string[], scenery = deps.track.value.scenery): Surfaces | undefined {
    const map = deps.getMap();
    if (!map || map.id !== deps.track.value.map) return undefined;
    const key = except.join(' ');
    if (known?.map !== map || known.scenery !== scenery || known.except !== key) {
      known = { map, scenery, except: key, surfaces: surfacesOf(map, scenery, except) };
    }
    return known.surfaces;
  }

  // ---- Gates and slots ----
  function add(kind: GateKind) {
    const viewport = deps.getViewport();
    if (!viewport) return;
    // After the selected gate's step, else at the end.
    const sel = deps.selection.value;
    const step = sel?.type === 'gate' ? deps.track.value.sequence.map((s) => s.gate).lastIndexOf(sel.id) : -1;
    const res = addGate(deps.track.value, kind, viewport.target(), viewport.facing(), step >= 0 ? step : undefined);
    deps.edit(res.track);
    deps.pick({ type: 'gate', id: res.id });
  }

  function copyGate() {
    if (deps.gate.value) copied.value = { ...deps.gate.value, position: [...deps.gate.value.position] };
  }

  /** Pastes the copied gate where the view looks (Ctrl+V), after the selected gate's step. */
  function paste() {
    const viewport = deps.getViewport();
    if (!viewport || !copied.value) return;
    const sel = deps.selection.value;
    const step = sel?.type === 'gate' ? deps.track.value.sequence.map((s) => s.gate).lastIndexOf(sel.id) : -1;
    const res = pasteGate(deps.track.value, copied.value, viewport.target(), viewport.facing(), step >= 0 ? step : undefined);
    deps.edit(res.track);
    deps.pick({ type: 'gate', id: res.id });
  }

  function addStartSlot() {
    const viewport = deps.getViewport();
    if (!viewport) return;
    const res = addSlot(deps.track.value, viewport.target(), viewport.facing());
    deps.edit(res.track);
    deps.pick({ type: 'slot', id: res.id });
  }

  function duplicate() {
    const sel = deps.selection.value;
    if (!sel || deps.alone(sel)) return;
    if (sel.type === 'object') {
      const o = deps.object.value!;
      const scale = typeof o.scale === 'object' ? o.scale[0] : o.scale ?? 1;
      const step = (findProp(o.kind)?.footprint?.width ?? 2) * scale + 0.5;
      // Copied where it is, then moved beside: over a slope it follows it.
      const res = duplicateObject(deps.track.value, sel.id, [0, 0, 0]);
      const beside: Vec3 = [Math.cos(o.heading) * step, 0, -Math.sin(o.heading) * step];
      const moved = moveItems(res.track, [{ type: 'object', id: res.id }], beside, 0, [0, 0, 0], surfaces([sel.id]));
      deps.finishObject({ track: moved, id: res.id }, permanent(sel.id));
    } else if (sel.type === 'gate') {
      const g = deps.gate.value!;
      // Beside it, a gate's width and a bit to its right.
      const step = Math.max(2, g.width + 2);
      const res = duplicateGate(deps.track.value, sel.id, [Math.cos(g.heading) * step, 0, -Math.sin(g.heading) * step]);
      deps.edit(res.track);
      deps.pick({ type: 'gate', id: res.id });
    } else {
      const s = deps.slot.value!;
      const res = addSlot(deps.track.value, [s.position[0] + Math.cos(s.heading) * 3, s.position[1], s.position[2] - Math.sin(s.heading) * 3], s.heading);
      deps.edit(res.track);
      deps.pick({ type: 'slot', id: res.id });
    }
  }

  /** New points for a road; a broken shape leaves it as it was and says so. */
  function reshape(road: RoadPiece, points: RoadPoint[]) {
    try {
      deps.edit(editRoad(deps.edits.value, road, { points }));
    } catch {
      deps.message.value = deps.tb.value.roads.error;
      deps.show(deps.edits.value);
    }
  }

  function remove() {
    const sel = deps.selection.value;
    if (!sel) return;
    if (deps.roadPoint.value) {
      const { road, index } = deps.roadPoint.value;
      reshape(road, road.points.filter((_, i) => i !== index));
      return;
    }
    if (deps.building.value) return deps.edit(removeBuilding(deps.track.value, deps.building.value, deps.placeOnMap.value));
    const group = deps.others.value;
    deps.pick(null);
    if (group.length || sel.type === 'object') deps.edit(removeItems(deps.track.value, deps.movable([sel, ...group])));
    else deps.edit(sel.type === 'gate' ? removeGate(deps.track.value, sel.id) : removeSlot(deps.track.value, sel.id));
  }

  /** The height an aircraft starts at on this slot. */
  const startHeight = (s: StartSlot) => (deps.getViewport()?.surfaceAt(s.position[0], s.position[2]) ?? 0) + (s.agl ?? 0);

  function focusSelection() {
    if (deps.building.value) return deps.lookAt([deps.building.value.x, roofOf(deps.building.value), deps.building.value.z]);
    const viewport = deps.getViewport();
    const pose = deps.gate.value ?? deps.object.value ?? deps.slot.value ?? deps.roadPoint.value?.point;
    if (!pose || !viewport) return;
    const [x, , z] = pose.position;
    viewport.focus([x, deps.slot.value ? startHeight(deps.slot.value) : pose.position[1], z], 25);
  }

  function faceNext() {
    const g = deps.gate.value;
    if (!g) return;
    const heading = headingToNext(deps.track.value, g.id);
    if (heading !== undefined) deps.edit(updateGate(deps.track.value, g.id, { heading }));
  }

  function toGround() {
    const g = deps.gate.value;
    const viewport = deps.getViewport();
    if (!g || !viewport) return;
    deps.edit(updateGate(deps.track.value, g.id, { position: [g.position[0], viewport.groundAt(g.position[0], g.position[2]), g.position[2]] }));
  }

  /** Moves the picked gate or object along an axis to v; across, it follows what it stands on. */
  function moveAxis(axis: 0 | 1 | 2, v: number) {
    const item = deps.gate.value ?? deps.object.value;
    const sel = deps.selection.value;
    if (!item || !sel) return;
    const delta: Vec3 = [0, 0, 0];
    delta[axis] = v - item.position[axis];
    deps.edit(moveItems(deps.track.value, deps.movable([sel]), delta, 0, [0, 0, 0], surfaces(objectIds([sel]))));
  }

  /** What the picked gate or object can stand on where it is: the ground, then the decks and roofs over it. */
  const levels = computed(() => {
    const map = deps.getMap();
    const item = deps.gate.value ?? deps.object.value;
    if (!item || !map || map.id !== deps.track.value.map) return [];
    return surfaces(deps.object.value ? [deps.object.value.id] : [])!.levels(item.position[0], item.position[2]);
  });

  /** The one it stands on; -1: none, it is in the air or below. */
  const levelIndex = computed(() => levels.value.findIndex((y) => Math.abs(y - (deps.gate.value ?? deps.object.value)!.position[1]) < 0.01));

  /** A number field: metres, or degrees shown for radians. */
  function numberOf(e: Event): number | undefined {
    const v = (e.target as HTMLInputElement).valueAsNumber;
    return Number.isFinite(v) ? v : undefined;
  }

  function toLevel(e: Event) {
    const y = levels.value[Number((e.target as HTMLSelectElement).value)];
    const item = deps.gate.value ?? deps.object.value;
    if (y === undefined || !item) return;
    const position: Vec3 = [item.position[0], round(y, 3), item.position[2]];
    if (deps.gate.value) setGate({ position });
    else deps.setObject({ position });
  }

  function setGate(patch: GatePatch) {
    if (deps.gate.value) deps.edit(updateGate(deps.track.value, deps.gate.value.id, patch));
  }

  function setGateAxis(axis: 0 | 1 | 2, e: Event) {
    const v = numberOf(e);
    if (v !== undefined) moveAxis(axis, v);
  }

  function setGateAngle(key: 'heading' | 'pitch' | 'roll', e: Event) {
    const v = numberOf(e);
    setGate({ [key]: v === undefined ? (key === 'heading' ? 0 : undefined) : v / DEG });
  }

  function setGateNumber(key: 'width' | 'height' | 'reach' | 'extend', e: Event) {
    const v = numberOf(e);
    if (v === undefined && (key === 'width' || key === 'height')) return;
    setGate({ [key]: v === undefined ? undefined : Math.max(0, v) });
  }

  function setKind(e: Event) {
    const kind = (e.target as HTMLSelectElement).value as GateKind;
    const side = kind === 'pole' ? 'right' : kind === 'bar' ? 'above' : undefined;
    setGate({ kind, side, required: undefined, reach: kind === 'pole' ? 30 : kind === 'bar' ? 20 : undefined, extend: undefined });
  }

  function setSlot(patch: Partial<Omit<StartSlot, 'id'>>) {
    if (deps.slot.value) deps.edit(updateSlot(deps.track.value, deps.slot.value.id, patch));
  }

  function setSlotAxis(axis: 0 | 2, e: Event) {
    const v = numberOf(e);
    if (v === undefined || !deps.slot.value) return;
    const position: Vec3 = [...deps.slot.value.position];
    position[axis] = v;
    setSlot({ position });
  }

  function pickRoadPoint(id: string | null, look: boolean) {
    deps.pick(id === null ? null : { type: 'point', id });
    if (look && deps.roadPoint.value) deps.getViewport()?.focus(deps.roadPoint.value.point.position, 22);
  }

  function switchRoadScope(shared: boolean) {
    const found = deps.roadPoint.value;
    if (!found || deps.mapOnly.value) return;
    const { track: next, renamed } = changeScope(deps.track.value, [found.road.id], shared, deps.layer.value);
    deps.edit(next);
    pickRoadPoint(pointId(renamed.get(found.road.id) ?? found.road.id, found.index), false);
  }

  function dragged(next: RaceTrack, done: boolean) {
    if (done) deps.edit(next);
    else if (performance.now() - previewAt > 30) {
      previewAt = performance.now();
      deps.track.value = next;
      deps.getViewport()?.setTrack(next);
    }
  }

  function onDrag(sel: Selection, position: Vec3, heading: number, done: boolean) {
    const base = deps.edits.value;
    const viewport = deps.getViewport();
    let next: RaceTrack;
    const group = deps.others.value;
    if (sel.type === 'point') {
      const found = findPoint(base, sel.id);
      if (!found || !viewport) return;
      const { road, index, point } = found;
      const [x, , z] = snap.value ? snapToGrid(position, GRID) : position;
      const climb = position[1] - point.position[1];
      if (wholeRoad.value) {
        try {
          next = moveRoad(base, road, [x - point.position[0], climb, z - point.position[2]], heading, point.position, viewport.groundAt);
        } catch {
          if (done) {
            deps.message.value = deps.tb.value.roads.error;
            deps.show(base);
          }
          return;
        }
        return dragged(next, done);
      }
      const at = slide(point.position, x, z, viewport.groundAt);
      if (Math.abs(climb) > 1e-6) at[1] = round(position[1], 3);
      const points = road.points.map((p, i) => (i === index ? { ...p, position: at } : p));
      if (done) return reshape(road, points);
      try {
        next = editRoad(base, road, { points });
      } catch {
        return; // the lines stay at the last shape that works
      }
    } else if ((group.length || sel.type !== 'slot') && viewport) {
      // Several picked: they follow the dragged one, turning about it as it turns.
      const from = deps.itemIn(base, sel);
      if (!from) return;
      const at: Vec3 = sel.type !== 'slot' ? from.position : [from.position[0], startHeight(from as StartSlot), from.position[2]];
      const [x, , z] = snap.value ? snapToGrid(position, GRID) : position;
      const dy = sel.type !== 'slot' ? position[1] - at[1] : 0;
      next = moveItems(base, deps.movable([sel, ...group]), [x - at[0], Math.abs(dy) < 1e-6 ? 0 : dy, z - at[2]], heading - from.heading, at,
        surfaces(objectIds([sel, ...group]), base.scenery));
    } else {
      const [x, , z] = snap.value ? snapToGrid(position, GRID) : position;
      // Dragged up it starts in the air; across, it keeps its height over what is under it.
      const from = base.slots.find((s) => s.id === sel.id);
      const climb = from ? position[1] - startHeight(from) : 0;
      const agl = Math.abs(climb) < 1e-3 ? from?.agl : round(Math.max(0, (from?.agl ?? 0) + climb), 1) || undefined;
      next = updateSlot(base, sel.id, { position: [round(x, 3), 0, round(z, 3)], heading, agl });
    }
    dragged(next, done);
  }

  return {
    surfaces,
    add,
    copied,
    copyGate,
    paste,
    snap,
    addStartSlot,
    duplicate,
    reshape,
    remove,
    startHeight,
    focusSelection,
    faceNext,
    toGround,
    moveAxis,
    levels,
    levelIndex,
    numberOf,
    toLevel,
    setGate,
    setGateAxis,
    setGateAngle,
    setGateNumber,
    setKind,
    setSlot,
    setSlotAxis,
    wholeRoad,
    switchRoadScope,
    pickRoadPoint,
    onDrag,
  };
}
