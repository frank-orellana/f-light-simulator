// The builder's 3D view: the game's own renderer (the map, its scenery and the race's gates,
// drawn as races draw them) under a free camera, plus what editing needs: invisible boxes to
// pick gates and slots with, and gizmos to move and turn the one picked (with the others
// picked along with it, which show as outlines).
import '@babylonjs/core/Culling/ray'; // scene.pick
import { GizmoManager } from '@babylonjs/core/Gizmos/gizmoManager';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AircraftState } from '@f-light/core/flightModel';
import { heightAt, type FieldMap } from '@f-light/core/map';
import type { Vec3 } from '@f-light/core/math';
import { findProp, objectBoxesOf, roadEdges, type MapObject } from '@f-light/core/props';
import { buildingOnRay, roofOf } from './buildings';
import { onMap } from './scopes';
import { findPoint, pointId } from './roads';
import { fieldWorld, type World } from '@f-light/core/world';
import { raceMap } from '@f-light/core/race/scenery';
import type { RaceTrack, StartSlot } from '@f-light/core/race/track';
import { defaultGraphics } from '@f-light/core/settings';
import { startRenderer, type Renderer } from '@web/render/scene';

/**
 * point: a road's (roads.ts, pointId), picked alone; its road's other points then show too.
 * building: one of the map's own, by its place in the map's list; also alone, and it does not move.
 */
export type Selection = { type: 'gate' | 'slot' | 'object' | 'point' | 'building'; id: string };
/** select: clicks pick, and no arrows or ring are in the way. */
export type GizmoMode = 'select' | 'move' | 'turn';

/** What the view draws. For looking only: the track, its checks and test flights keep everything. */
export const LAYERS = ['base', 'mapObjects', 'raceObjects', 'gates', 'line'] as const;
export type Layer = (typeof LAYERS)[number];
export type Layers = Record<Layer, boolean>;

export interface ViewportEvents {
  /** Camera heading, rounded to a degree clockwise from north. */
  heading(degrees: number): void;
  /** A gate, slot, object or road point was clicked (null: empty space); add: with Shift, to pick it along with the others. */
  select(selection: Selection | null, add: boolean): void;
  /** The selected item is being dragged (done: let go). */
  drag(selection: Selection, position: Vec3, heading: number, done: boolean): void;
  /** A shader failed to compile. */
  error(message: string): void;
}

export interface Viewport {
  setMap(map: FieldMap): void;
  setTrack(track: RaceTrack): void;
  /** Shows and hides layers. What is hidden cannot be clicked either. */
  setLayers(layers: Layers): void;
  /** The picked item (gizmos, panel), and others picked along with it. */
  select(selection: Selection | null, others?: readonly Selection[]): void;
  setMode(mode: GizmoMode): void;
  /** A picked road point stands for its whole road: it can be turned as well. */
  setWholeRoad(whole: boolean): void;
  /** Moves the camera to look at a point from `radius` m. */
  focus(at: Vec3, radius?: number): void;
  /** Where the camera looks, on the ground: where new gates go. */
  target(): Vec3;
  /** The level direction the camera looks, rad (0 north, towards +x positive). */
  facing(): number;
  /** The ground height under a point (the terrain). */
  groundAt(x: number, z: number): number;
  /** Where an aircraft put there starts: on the ground, or on the road, deck or roof over it. */
  surfaceAt(x: number, z: number): number;
  dispose(): void;
}

/** A click moves the pointer less than this, px; more is a camera drag. */
const CLICK = 5;
/** A start slot's marker is this far above where the aircraft stands, m, and this long. */
const START_LIFT = 0.35, START_LONG = 1.6;

export function createViewport(canvas: HTMLCanvasElement, events: ViewportEvents): Viewport {
  let map: FieldMap | undefined;
  let layers: Layers = { base: true, mapObjects: true, raceObjects: true, gates: true, line: true };
  /** What the drawn map was made from: it is built again only when one of these changes. */
  let drawn: { map: FieldMap; scenery: RaceTrack['scenery']; mapObjects: boolean; raceObjects: boolean } | undefined;
  /** The map as it is drawn: without the buildings taken away. */
  let shownMap: FieldMap | undefined;
  let track: RaceTrack | undefined;
  let selection: Selection | null = null;
  let others: readonly Selection[] = [];
  const graphics = { ...defaultGraphics(), shadows: 'off' as const };
  // No aircraft: an empty pose where the camera looks keeps the sun's shadows there.
  const parked: AircraftState = {
    position: [0, 0, 0], velocity: [0, 0, 0], orientation: [0, 0, 0, 1], rates: [0, 0, 0], onGround: true, crashed: false,
  };
  const noWall = { perimeter: 1e6, perimeterX: 0, perimeterZ: 0 };
  const renderer: Renderer = startRenderer(
    canvas, () => parked, () => 'ground', () => noWall,
    (failure) => events.error(`${failure.shader}: ${failure.errors}`), () => graphics, () => null,
  );
  const scene = renderer.scene;
  scene.attachControl(); // the gizmos' pointer events
  renderer.setFreeCamera(true, [0, 0, 0]);
  const camera = () => scene.activeCamera as ArcRotateCamera;
  let lastHeading = -1;
  function facing() {
    const cam = camera();
    return Math.atan2(cam.target.x - cam.position.x, cam.target.z - cam.position.z);
  }
  const compass = scene.onBeforeRenderObservable.add(() => {
    const heading = (Math.round(facing() * 180 / Math.PI) + 360) % 360;
    if (heading === lastHeading) return;
    lastHeading = heading;
    events.heading(heading);
  });

  // Pick boxes: invisible (never drawn; picked by name), one per gate and slot, and an object's
  // collision boxes, so a gate under a bridge can still be clicked.
  let picks: AbstractMesh[] = [];
  let starts: AbstractMesh[] = [];
  /** What the map and the race's objects are to an aircraft: where it stands (drawMap). */
  let world: World | undefined;
  const surfaceAt = (x: number, z: number) => world?.heightAt(x, z) ?? 0;
  const slotHeight = (s: StartSlot) => surfaceAt(s.position[0], s.position[2]) + (s.agl ?? 0);
  const root = new TransformNode('builderPicks', scene);
  // With several picked, each shows its pick box as an outline: the gizmos sit on one only.
  const outline = new StandardMaterial('builderPicked', scene);
  outline.wireframe = true;
  outline.disableLighting = true;
  outline.emissiveColor = new Color3(0.4, 0.8, 1);
  // What a click would pick, under the pointer.
  const hint = new StandardMaterial('builderHover', scene);
  hint.wireframe = true;
  hint.disableLighting = true;
  hint.emissiveColor = new Color3(1, 1, 0.75);
  let hovered: Selection | null = null;
  // Where the race starts: an arrow on the start slot, at its height, the way the aircraft faces.
  const startMark = new StandardMaterial('builderStart', scene);
  startMark.disableLighting = true;
  startMark.emissiveColor = new Color3(0.25, 0.9, 1);
  startMark.backFaceCulling = false;
  // The points of the road being edited, and its edges as they would be.
  const handle = new StandardMaterial('builderPoint', scene);
  handle.disableLighting = true;
  handle.emissiveColor = new Color3(1, 0.75, 0.2);
  let edges: AbstractMesh[] = [];
  /** Which road's points are shown. */
  let shownRoad: string | undefined;
  const editedRoad = () => (selection?.type === 'point' && track ? findPoint(track, selection.id)?.road : undefined);
  const isPicked = (meta: Selection) => others.length > 0
    && [selection, ...others].some((s) => s && s.type === meta.type && s.id === meta.id);
  // The map's buildings are thousands: no pick boxes, only an outline for the picked one and the one under the pointer.
  const buildingBoxes = [outline, hint].map((material) => {
    const box = MeshBuilder.CreateBox('builderBuilding', { size: 1 }, scene);
    box.parent = root;
    box.material = material;
    box.isPickable = false;
    box.isVisible = false;
    return box;
  });
  function outlineBuilding(box: Mesh, which: Selection | null) {
    const s = which?.type === 'building' && layers.base ? shownMap?.structures[Number(which.id)] : undefined;
    box.isVisible = !!s && !s.removed;
    if (!s) return;
    const bottom = s.ground ?? 0, height = roofOf(s) - bottom;
    box.position.set(s.x, bottom + height / 2, s.z);
    box.rotation.y = s.heading ?? 0;
    box.scaling.set(s.width + 0.3, height + 0.3, s.length + 0.3);
  }
  function showPicked() {
    outlineBuilding(buildingBoxes[0], selection);
    outlineBuilding(buildingBoxes[1], hovered?.id === selection?.id || dragging ? null : hovered);
    for (const box of picks) {
      const meta = box.metadata as Selection;
      const under = hovered?.type === meta.type && hovered.id === meta.id;
      if (meta.type === 'point') { // always seen
        box.scaling.setAll(under ? 1.35 : 1);
        continue;
      }
      const picked = isPicked(meta);
      box.material = picked ? outline : hint;
      box.isVisible = picked || (under && !dragging);
    }
  }

  /** The arrow of a start slot; one in the air has a line down to the surface under it. */
  function startArrow(s: StartSlot, y: number) {
    const parts = [
      MeshBuilder.CreateCylinder('start', { diameterTop: 0, diameterBottom: 0.7, height: 0.7, tessellation: 4 }, scene),
      MeshBuilder.CreateBox('start', { width: 0.22, height: 0.22, depth: START_LONG - 0.7 }, scene),
    ];
    parts[0].rotation.x = Math.PI / 2;
    parts[0].position.z = START_LONG / 2 - 0.35;
    parts[1].position.z = -0.35;
    if (s.agl) {
      const line = MeshBuilder.CreateCylinder('start', { diameter: 0.05, height: s.agl, tessellation: 6 }, scene);
      line.position.y = -START_LIFT - s.agl / 2;
      parts.push(line);
    }
    const mesh = Mesh.MergeMeshes(parts, true)!;
    mesh.parent = root;
    mesh.position.set(s.position[0], y + START_LIFT, s.position[2]);
    mesh.rotation.y = s.heading;
    mesh.material = startMark;
    mesh.isPickable = false;
    return mesh;
  }

  /** The objects' pick boxes, kept while an object is the same: a drag changes one of hundreds. */
  let objectPicks = new Map<MapObject, AbstractMesh[]>();
  function objectBoxPicks(o: MapObject): AbstractMesh[] {
    const kind = findProp(o.kind);
    return (kind ? objectBoxesOf(o, kind) : []).map((b) => {
      const box = MeshBuilder.CreateBox(`pick:object:${o.id}`, { width: b.width, height: b.top - b.bottom, depth: b.length }, scene);
      box.parent = root;
      box.position.set(b.x, (b.top + b.bottom) / 2, b.z);
      box.rotation.set(-(b.pitch ?? 0), b.heading ?? 0, -(b.roll ?? 0));
      box.isVisible = false;
      box.metadata = { type: 'object', id: o.id };
      return box;
    });
  }

  /** The balls of the road being edited, a point each: a drag only moves them. */
  let pointPicks: AbstractMesh[] = [];

  function buildPicks() {
    const road = track?.map === map?.id ? editedRoad() : undefined;
    const sameRoad = road?.id === shownRoad && road?.points.length === pointPicks.length;
    const before = objectPicks, kept = new Set([...before.values(), sameRoad ? pointPicks : []].flat());
    for (const m of [...picks, ...edges, ...starts]) if (!kept.has(m)) m.dispose();
    objectPicks = new Map();
    picks = [];
    starts = [];
    edges = [];
    const objects = track?.map === map?.id ? track?.scenery?.objects ?? [] : [];
    for (const o of objects) {
      if (!(onMap(o.id) ? layers.mapObjects : layers.raceObjects)) continue;
      const boxes = before.get(o) ?? objectBoxPicks(o);
      objectPicks.set(o, boxes);
      picks.push(...boxes);
    }
    for (const [o, boxes] of before) if (!objectPicks.has(o)) for (const m of boxes) m.dispose();
    shownRoad = road?.id;
    if (!sameRoad) {
      pointPicks = (road?.points ?? []).map((_, i) => {
        const id = pointId(road!.id, i);
        const ball = MeshBuilder.CreateSphere(`pick:point:${id}`, { diameter: 1, segments: 8 }, scene);
        ball.parent = root;
        ball.material = handle;
        ball.metadata = { type: 'point', id };
        return ball;
      });
    }
    if (!track) return;
    picks.push(...pointPicks);
    if (road) {
      road.points.forEach((p, i) => pointPicks[i].position.set(...p.position));
      const { left, right } = roadEdges(road, findProp(road.kind));
      for (const side of [left, right]) {
        const points = (road.closed ? [...side, side[0]] : side).map(([x, y, z]) => new Vector3(x, y + 0.1, z));
        const line = MeshBuilder.CreateLines('roadEdge', { points }, scene);
        line.parent = root;
        line.color = handle.emissiveColor;
        line.isPickable = false;
        edges.push(line);
      }
    }
    if (layers.gates) for (const g of track.gates) {
      const pole = g.kind === 'pole';
      const w = pole ? 1.2 : Math.max(1, g.width + 0.6), h = Math.max(1, g.height + 0.4);
      // Turned as the gate is (render/race.ts), standing on its base.
      const node = new TransformNode(`pickNode:${g.id}`, scene);
      node.parent = root;
      node.position.set(...g.position);
      node.rotation.set(-(g.pitch ?? 0), g.heading, -(g.roll ?? 0));
      const box = MeshBuilder.CreateBox(`pick:gate:${g.id}`, { width: w, height: h, depth: 0.8 }, scene);
      box.parent = node;
      box.position.set(0, h / 2 - 0.2, 0);
      box.isVisible = false;
      box.metadata = { type: 'gate', id: g.id };
      picks.push(box);
      box.onDisposeObservable.addOnce(() => node.dispose());
    }
    if (layers.gates) for (const s of track.slots) {
      const y = slotHeight(s);
      starts.push(startArrow(s, y));
      const box = MeshBuilder.CreateBox(`pick:slot:${s.id}`, { width: 1.4, height: 0.7, depth: START_LONG }, scene);
      box.parent = root;
      box.position.set(s.position[0], y + START_LIFT, s.position[2]);
      box.rotation.y = s.heading;
      box.isVisible = false;
      box.metadata = { type: 'slot', id: s.id };
      picks.push(box);
    }
    showPicked();
  }

  // The gizmos hold an anchor where the selection stands; dragging it moves the selection.
  const anchor = new TransformNode('builderAnchor', scene);
  anchor.rotationQuaternion = new Quaternion();
  const gizmos = new GizmoManager(scene);
  gizmos.usePointerToAttachGizmos = false;
  gizmos.positionGizmoEnabled = true;
  gizmos.rotationGizmoEnabled = true;
  const { positionGizmo, rotationGizmo } = gizmos.gizmos;
  positionGizmo!.updateGizmoRotationToMatchAttachedMesh = false; // world axes
  rotationGizmo!.updateGizmoRotationToMatchAttachedMesh = false;
  rotationGizmo!.xGizmo.isEnabled = false; // heading only: pitch and roll are typed in
  rotationGizmo!.zGizmo.isEnabled = false;
  rotationGizmo!.snapDistance = Math.PI / 12; // 15°
  let mode: GizmoMode = 'select';
  let wholeRoad = false;
  let dragging = false;

  /** Whether the selection can turn: a road point alone has no heading. */
  const turns = () => selection?.type !== 'point' || wholeRoad;
  function applyMode() {
    gizmos.positionGizmoEnabled = mode === 'move' || (mode === 'turn' && !turns());
    gizmos.rotationGizmoEnabled = mode === 'turn' && turns();
  }

  /** The selection's pose, where the anchor goes. */
  function selected(): { position: Vec3; heading: number } | undefined {
    if (!track || !selection || selection.type === 'building') return undefined;
    if (selection.type === 'gate') {
      const g = track.gates.find((x) => x.id === selection!.id);
      return g && { position: g.position, heading: g.heading };
    }
    if (selection.type === 'object') {
      const o = track.scenery?.objects.find((x) => x.id === selection!.id);
      return o && { position: o.position, heading: o.heading };
    }
    if (selection.type === 'point') {
      const found = findPoint(track, selection.id);
      return found && { position: found.point.position, heading: 0 };
    }
    const s = track.slots.find((x) => x.id === selection!.id);
    if (!s) return undefined;
    return { position: [s.position[0], slotHeight(s), s.position[2]], heading: s.heading };
  }

  function placeAnchor() {
    const pose = selected();
    if (!pose || !(selection?.type === 'object' || selection?.type === 'point' ? (onMap(selection.id) ? layers.mapObjects : layers.raceObjects) : layers.gates)) {
      gizmos.attachToNode(null);
      return;
    }
    anchor.position.set(...pose.position);
    Quaternion.RotationYawPitchRollToRef(pose.heading, 0, 0, anchor.rotationQuaternion!);
    gizmos.attachToNode(anchor);
  }

  const anchorPose = (): [Vec3, number] => {
    const p = anchor.position;
    return [[p.x, p.y, p.z], anchor.rotationQuaternion!.toEulerAngles().y];
  };
  // Ctrl held: the press turns the selection (below), so the arrows and the ring let go of it.
  const letGo = () => {
    for (const g of [positionGizmo!.xGizmo, positionGizmo!.yGizmo, positionGizmo!.zGizmo, rotationGizmo!.yGizmo]) {
      if (g.dragBehavior.dragging) g.dragBehavior.releaseDrag();
    }
  };
  for (const g of [positionGizmo!, rotationGizmo!]) {
    g.onDragStartObservable.add(() => {
      if (turning) letGo();
      else dragging = true;
    });
    g.onDragObservable.add(() => {
      if (turning) letGo();
      else if (selection) events.drag(selection, ...anchorPose(), false);
    });
    g.onDragEndObservable.add(() => {
      if (turning) return;
      dragging = false;
      if (selection) events.drag(selection, ...anchorPose(), true);
    });
  }

  // Ctrl and drag on the arrows (or ring) or on the picked gate or slot: left and right turn it,
  // in the ring's 15° steps; with Shift, freely.
  const TURN_PER_PX = Math.PI / 360; // half a degree per pixel
  let turning: { x: number; heading: number; position: Vec3; pointer: number } | undefined;
  const turnTo = (e: PointerEvent, done: boolean) => {
    if (!turning || !selection) return;
    let heading = turning.heading + (e.clientX - turning.x) * TURN_PER_PX;
    if (!e.shiftKey) heading = Math.round(heading / rotationGizmo!.snapDistance) * rotationGizmo!.snapDistance;
    anchor.position.set(...turning.position);
    Quaternion.RotationYawPitchRollToRef(heading, 0, 0, anchor.rotationQuaternion!);
    events.drag(selection, turning.position, heading, done);
  };
  const onTurnMove = (e: PointerEvent) => { if (turning && e.pointerId === turning.pointer) turnTo(e, false); };
  const onTurnEnd = (e: PointerEvent) => {
    if (!turning || e.pointerId !== turning.pointer) return;
    dragging = false; // first: the view then draws the map and gizmos where it ended
    turnTo(e, true);
    turning = undefined;
  };
  window.addEventListener('pointermove', onTurnMove);
  window.addEventListener('pointerup', onTurnEnd);
  window.addEventListener('pointercancel', onTurnEnd);

  // A press on a gizmo or a gate is the builder's; anything else turns the camera.
  let down: { x: number; y: number; hit: Selection | null } | undefined;
  function pickAt(x: number, y: number): Selection | null {
    const hit = scene.pick(x, y, (m) => m.name.startsWith('pick:'));
    const meta = hit?.pickedMesh?.metadata as Selection | undefined;
    if (meta) return { type: meta.type, id: meta.id };
    const ray = layers.base && shownMap ? scene.createPickingRay(x, y, null, scene.activeCamera) : undefined;
    const building = ray && buildingOnRay(shownMap!.structures, ray.origin.asArray() as Vec3, ray.direction.asArray() as Vec3);
    return building === undefined ? null : { type: 'building', id: String(building) };
  }
  renderer.setPointerClaim((e) => {
    if (e.button !== 0) return false;
    const hit = gizmos.isHovered ? null : pickAt(e.offsetX, e.offsetY);
    const onSelection = gizmos.isHovered || (!!hit && hit.type === selection?.type && hit.id === selection.id);
    const pose = selected();
    if ((e.ctrlKey || e.metaKey) && onSelection && pose && turns()) {
      turning = { x: e.clientX, heading: pose.heading, position: pose.position, pointer: e.pointerId };
      dragging = true;
      down = undefined;
      return true;
    }
    if (gizmos.isHovered) return true;
    down = { x: e.clientX, y: e.clientY, hit };
    return !!hit && hit.type !== 'building'; // the camera can still be dragged over one
  });
  const onUp = (e: PointerEvent) => {
    if (!down || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (moved < CLICK) events.select(down.hit, e.shiftKey);
    down = undefined;
  };
  canvas.addEventListener('pointerup', onUp);

  // Under a still button-less pointer, what a click would pick shows: looked up once a frame.
  let pointer: { x: number; y: number } | null = null;
  const onHover = (e: PointerEvent) => {
    pointer = e.pointerType === 'touch' || e.buttons ? null : { x: e.offsetX, y: e.offsetY };
  };
  const onLeave = () => { pointer = null; };
  canvas.addEventListener('pointermove', onHover);
  canvas.addEventListener('pointerleave', onLeave);
  let looked: { x: number; y: number } | null = null;
  const hover = scene.onBeforeRenderObservable.add(() => {
    if (looked === pointer) return;
    looked = pointer;
    const next = pointer && !gizmos.isHovered ? pickAt(pointer.x, pointer.y) : null;
    canvas.style.cursor = next ? 'pointer' : '';
    if (next?.type === hovered?.type && next?.id === hovered?.id) return;
    hovered = next;
    showPicked();
  });
  // The panels and the toolbar change the view's size without the window changing: drawn at
  // another size than it is seen at, clicks would land beside what is under the pointer.
  const sized = new ResizeObserver(() => scene.getEngine().resize());
  sized.observe(canvas);

  // The selected step glows as the next gate does in a race; the whole course shows.
  function showProgress() {
    const step = selection?.type === 'gate' && track ? track.sequence.findIndex((s) => s.gate === selection!.id) : -1;
    renderer.setRaceProgress({ next: step, after: -1, missed: false, guide: 'full' });
  }

  /** The map with the objects shown on it (race/scenery.ts): what changed is drawn again, also as it is dragged. */
  function drawMap() {
    if (!map) return;
    const scenery = track?.map === map.id ? track.scenery : undefined;
    if (drawn && drawn.map === map && drawn.scenery === scenery && drawn.mapObjects === layers.mapObjects
      && drawn.raceObjects === layers.raceObjects) return;
    drawn = { map, scenery, mapObjects: layers.mapObjects, raceObjects: layers.raceObjects };
    const base = layers.mapObjects ? map : { ...map, objects: undefined };
    const visible = scenery && track ? { ...track, scenery: {
      ...scenery, roads: scenery.roads.filter(r => onMap(r.id) ? layers.mapObjects : layers.raceObjects),
      objects: scenery.objects.filter(o => onMap(o.id) ? layers.mapObjects : layers.raceObjects),
      removed: scenery.removed?.filter(b => onMap(b.id) ? layers.mapObjects : layers.raceObjects),
    } } : undefined;
    shownMap = raceMap(base, visible);
    renderer.setMap(shownMap);
    if (!dragging) world = fieldWorld(raceMap(map, track?.map === map.id ? track : undefined), []); // a drag's end draws once more
  }

  return {
    setMap(next) {
      map = next;
      drawMap();
      if (track) renderer.setRace(track, 0, true);
      buildPicks();
    },
    setLayers(next) {
      layers = { ...next };
      drawMap();
      renderer.setDebugLayers({ trees: layers.base, buildings: layers.base });
      renderer.setRaceLayers(layers);
      buildPicks();
      placeAnchor();
    },
    setTrack(next) {
      const before = track;
      track = next;
      drawMap();
      // Only an object or road changed: the gates stay as they are.
      const keys = Object.keys({ ...before, ...next }) as (keyof RaceTrack)[];
      if (!before || keys.some((k) => k !== 'scenery' && before[k] !== next[k])) {
        renderer.setRace(next, 0, true); // with the gates' course numbers
        showProgress();
      }
      buildPicks();
      if (!dragging) placeAnchor();
    },
    select(next, more = []) {
      selection = next;
      others = next ? more : [];
      if (editedRoad()?.id !== shownRoad) buildPicks();
      else showPicked();
      applyMode();
      placeAnchor();
      showProgress();
    },
    setMode(next) {
      mode = next;
      applyMode();
      placeAnchor();
    },
    setWholeRoad(whole) {
      wholeRoad = whole;
      applyMode();
      placeAnchor();
    },
    focus(at, radius = 40) {
      renderer.resetFreeCamera(at, radius);
    },
    target() {
      const t = camera().target;
      return [t.x, map ? heightAt(map, t.x, t.z) : 0, t.z];
    },
    facing,
    surfaceAt,
    groundAt(x, z) {
      return map ? heightAt(map, x, z) : 0;
    },
    dispose() {
      compass.remove();
      hover.remove();
      sized.disconnect();
      canvas.removeEventListener('pointermove', onHover);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointermove', onTurnMove);
      window.removeEventListener('pointerup', onTurnEnd);
      window.removeEventListener('pointercancel', onTurnEnd);
      gizmos.dispose();
      renderer.stop();
    },
  };
}
