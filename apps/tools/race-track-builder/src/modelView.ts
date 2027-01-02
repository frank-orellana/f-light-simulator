// The model editor's 3D view (docs/MODELS.md): the model's triangles from core's mesh builder,
// lit directly as the game lights its models, with clicks that pick a part and handles that
// move, turn and resize the one picked. It draws and reports; the edits are the page's.
import '@babylonjs/core/Culling/ray'; // picking
import '@babylonjs/core/Rendering/edgesRenderer';
import '@babylonjs/core/Rendering/outlineRenderer';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import { GizmoManager } from '@babylonjs/core/Gizmos/gizmoManager';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '@f-light/core/math';
import { withoutCovered } from '@f-light/core/model/covered';
import type { Detail } from '@f-light/core/levels';
import { modelMeshes, type PartMesh, type Pieces } from '@f-light/core/model/mesh';
import type { Model } from '@f-light/core/model/model';
import { partAt, partPaths } from '@f-light/core/model/edits';
import { firstFrames } from '@f-light/core/model/place';
import { modelBounds, solidBoxes, type Bounds } from '@f-light/core/model/solids';
import type { PropBox } from '@f-light/core/props';
import type { Axes } from '@f-light/core/turn';
import { drawFrames, renderScene } from '@web/render/frames';
import type { EditorState, Side } from './agentProtocol';
import { leafLook, type Season } from './forestTrees';
import { createPaint } from './modelPaint';
import { createModelShadows, LOW_SUN } from './modelShadows';

const SETTLED_MS = 400;

export type HandleMode = 'move' | 'turn' | 'resize';
/** A field of view from the seat about as wide as the game's, rad; and outside. */
const FOV = { seat: 1.2, outside: 0.7 };
/** How near its target the camera comes, metres: turning about the pilot's eye, and close to a small part. */
const AT_EYE = 0.002, NEAREST = 0.03;
/** Where a picture from a side is taken from; from above and below, the model's front is up. */
const FROM: Record<Exclude<Side, 'view'>, { alpha: number; beta: number }> = {
  front: { alpha: Math.PI / 2, beta: Math.PI / 2 }, back: { alpha: -Math.PI / 2, beta: Math.PI / 2 },
  left: { alpha: Math.PI, beta: Math.PI / 2 }, right: { alpha: 0, beta: Math.PI / 2 },
  top: { alpha: -Math.PI / 2, beta: 0.01 }, bottom: { alpha: Math.PI / 2, beta: Math.PI - 0.05 }, corner: { alpha: 1.05, beta: 1.2 },
};
/** A picture's greatest width, pixels; and how often it is tried until all is loaded, 100 ms apart. */
const PICTURE = { width: 1024, tries: 50 };
/** What a handle did: a place and turn in the model's axes, or a factor along each of the part's own. */
export type HandleChange = { at: Vec3; axes?: Axes } | { factors: Vec3 };

export interface ModelViewEvents {
  /** A part was clicked, or empty space (null). */
  pick(part: string | null): void;
  /** What a click would pick changed; null: nothing. */
  hover(part: string | null): void;
  /** The picked part's handles moved, since the drag began; done: let go. */
  drag(change: HandleChange, done: boolean): void;
}
export interface ViewOptions {
  detail: Detail;
  /** The model itself: off, only its boxes or triangles, if any of those shows. */
  model: boolean;
  /** Its triangles' edges. */
  triangles: boolean;
  shadows: boolean;
  solids: boolean;
  person: boolean;
  snap: boolean;
  seat: boolean;
  season: Season;
  /** Another model stood beside it, for scale. */
  beside?: Model;
}

export interface ModelView {
  show(model: Model): void;
  /** What the outside model's pieces look like, for the next show. */
  setPieces(pieces: Pieces | undefined): void;
  select(part: string | null): void;
  /** Marks the part under the pointer, here or in the page's list. */
  hover(part: string | null): void;
  setMode(mode: HandleMode): void;
  setOptions(options: ViewOptions): void;
  /** Moves the camera to see the whole model. */
  frame(): void;
  camera(): EditorState['camera'];
  /** The view, or the whole model from a side without handles or outline, as a data address. */
  picture(side: Side): Promise<string>;
  dispose(): void;
}

/** With snap on: 5 cm, 5°, and a tenth of a part's size. */
const SNAP = { move: 0.05, turn: Math.PI / 36, resize: 0.1 };
/** The outline of the picked part, and of the one under the pointer, which is tinted too: a thin edge alone is easy to miss. */
const MARK = { picked: new Color3(1, 0.6, 0.1), under: new Color3(1, 1, 0.75), tint: 0.25 };
const vec = (v: Vector3): Vec3 => [v.x, v.y, v.z];

/** What is solid of a collision box, drawn round its middle. */
function solidMesh({ size, shape }: PropBox, scene: Scene): Mesh {
  if (!shape) return MeshBuilder.CreateBox('solid', { width: size[0], height: size[1], depth: size[2] }, scene);
  if (shape.ball) return MeshBuilder.CreateSphere('solid', { diameterX: size[0], diameterY: size[1], diameterZ: size[2], segments: 12 }, scene);
  const { along, round, ends } = shape, sides = round ? 20 : 4;
  // A ring of corners at either end, joined by the sides and closed by a fan.
  const ringsOf = (hole: boolean) => ends.map(({ at, half: outer, hole: inner }, end) => Array.from({ length: sides }, (_, i) => {
    const half = hole ? inner! : outer;
    const a = (2 * Math.PI * (i + (round ? 0 : 0.5))) / sides, reach = round ? 1 : Math.SQRT2;
    const across = [at[0] + half[0] * reach * Math.cos(a), at[1] + half[1] * reach * Math.sin(a)], p = [...across];
    p.splice(along, 0, (end - 0.5) * size[along]);
    return p;
  }));
  const hollow = !!ends[0].hole, rings = [...ringsOf(false), ...(hollow ? ringsOf(true) : [])];
  const indices: number[] = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    indices.push(i, j, sides + i, j, sides + j, sides + i);
    if (hollow) {
      // The hole's sides, and a rim at either end.
      const [a, b] = [2 * sides, 3 * sides];
      for (const [p, q] of [[a, b], [0, a], [sides, b]]) indices.push(p + i, p + j, q + i, p + j, q + j, q + i);
    } else if (i > 1) indices.push(0, i, i - 1, sides, sides + i - 1, sides + i);
  }
  const data = new VertexData(), mesh = new Mesh('solid', scene);
  data.positions = rings.flat(2);
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.convertToFlatShadedMesh();
  return mesh;
}

export function createModelView(canvas: HTMLCanvasElement, events: ModelViewEvents): ModelView {
  const engine = new Engine(canvas, true, { stencil: true });
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.55, 0.68, 0.82, 1);
  const camera = new ArcRotateCamera('camera', 1.05, 1.2, 6, new Vector3(0, 0.5, 0), scene);
  camera.fov = FOV.outside;
  camera.wheelDeltaPercentage = 0.02;
  camera.useNaturalPinchZoom = true; // what is between two fingers stays between them
  camera.panningInertia = 0; // and stops with them: panningSensibility below is exact
  camera.upperBetaLimit = Math.PI - 0.05;
  camera.attachControl(canvas, true);
  const sky = new HemisphericLight('sky', Vector3.Up(), scene);
  sky.intensity = 1;
  sky.groundColor = new Color3(0.4, 0.42, 0.45);
  const HIGH_SUN = new Vector3(-0.5, -1, -0.4);
  const sun = new DirectionalLight('sun', HIGH_SUN, scene);
  sun.intensity = 2.2;

  const flat = (name: string, colour: Color3, alpha = 1) => {
    const m = new StandardMaterial(name, scene);
    m.emissiveColor = colour;
    m.disableLighting = true;
    m.alpha = alpha;
    return m;
  };
  // The ground: a line each metre, up to 10 m out, with the front (z) marked.
  const lines: Vector3[][] = [];
  for (let i = -10; i <= 10; i++) lines.push([new Vector3(i, 0, -10), new Vector3(i, 0, 10)], [new Vector3(-10, 0, i), new Vector3(10, 0, i)]);
  const grid = MeshBuilder.CreateLineSystem('grid', { lines }, scene);
  grid.color = new Color3(0.42, 0.53, 0.65);
  const front = MeshBuilder.CreateLines('front', { points: [new Vector3(0, 0.002, 0), new Vector3(0, 0.002, 3), new Vector3(-0.15, 0.002, 2.7), new Vector3(0, 0.002, 3), new Vector3(0.15, 0.002, 2.7)] }, scene);
  front.color = new Color3(0.15, 0.3, 0.75);
  // Someone 1.8 m tall, for scale.
  const person = MeshBuilder.CreateCapsule('person', { height: 1.8, radius: 0.22 }, scene);
  person.material = flat('person', new Color3(0.25, 0.32, 0.4), 0.45);
  for (const m of [grid, front, person]) m.isPickable = false;

  let model: Model | undefined;
  let pieces: Pieces | undefined;
  let picked: string | null = null;
  let hovered: string | null = null;
  let mode: HandleMode = 'move';
  let options: ViewOptions = { detail: 'high', model: true, triangles: false, shadows: false, solids: false, person: true, snap: true, seat: false, season: 'summer' };
  let drawn: Mesh[] = [];
  const pilotOnly = new Set<Mesh>();
  let boxes: Mesh[] = [];
  let beside: Mesh[] = [];
  const { materials, paint } = createPaint(scene);
  const besidePaint = createPaint(scene); // its own: two models may name a material alike
  const solidLook = flat('solid', new Color3(1, 0.35, 0.1), 0.35);
  solidLook.zOffset = -1; // over the part's own faces, where they meet
  solidLook.backFaceCulling = false; // a shape's sides turn either way
  // The boxes alone: lit, to see their shape.
  const solidAlone = new StandardMaterial('solidAlone', scene);
  solidAlone.diffuseColor = new Color3(0.17, 0.09, 0.04);
  solidAlone.emissiveColor = new Color3(0.55, 0.22, 0.06); // a shape's sides turn either way: none black
  solidAlone.specularColor = Color3.Black();
  solidAlone.alpha = 0.8;
  solidAlone.backFaceCulling = false;
  solidAlone.twoSidedLighting = true;
  const edgeLook = flat('edges', new Color3(0.05, 0.3, 0.95), 0.45), edgeMarked = flat('edgesMarked', MARK.picked);
  edgeLook.wireframe = edgeMarked.wireframe = true;
  const shadows = createModelShadows(scene, sun);
  const hiddenLook = flat('hidden', new Color3(0.8, 0.85, 0.9), 0.15);

  function meshOf(part: PartMesh, look: typeof materials) {
    const mesh = new Mesh(`part:${part.part}`, scene), data = new VertexData();
    Object.assign(data, {
      positions: part.positions, normals: part.normals, uvs: part.uvs, indices: part.indices,
      ...(part.colors ? { colors: part.colors.flatMap((v, i) => (i % 3 === 2 ? [v, 1] : [v])) } : {}),
    });
    data.applyToMesh(mesh);
    mesh.material = look.get(part.material)!;
    return mesh;
  }
  /** Where the model beside stands: to the left, clear of this one, their lowest points level for two aircraft. */
  function besideAt(of: Model, other: Model): Vec3 {
    const { min } = modelBounds(of), its = modelBounds(other);
    return [min[0] - 0.6 - its.max[0], (of.category === 'aircraft' ? min[1] : 0) - its.min[1], 0];
  }
  /** The box round the model, and the one beside it. */
  function boundsShown(of: Model): Bounds {
    const { min, max } = modelBounds(of);
    if (options.beside && !options.seat) {
      const at = besideAt(of, options.beside), its = modelBounds(options.beside);
      for (const i of [0, 1, 2]) {
        min[i] = Math.min(min[i], at[i] + its.min[i]);
        max[i] = Math.max(max[i], at[i] + its.max[i]);
      }
    }
    return { min, max };
  }
  function drawBeside() {
    for (const m of beside) m.dispose();
    beside = [];
    if (!model || !options.beside || options.seat) return;
    besidePaint.paint(options.beside);
    const at = besideAt(model, options.beside);
    for (const part of modelMeshes(options.beside, options.detail)) {
      if (part.seen === 'pilot' || part.seen === 'never') continue;
      const mesh = meshOf(part, besidePaint.materials);
      mesh.position.set(...at);
      mesh.isPickable = false;
      beside.push(mesh);
    }
  }

  /** still: as the game draws it, without what parts cover of one another (they flicker). That takes a moment in
   * a large model, so it waits until the edits pause. */
  let settling: ReturnType<typeof setTimeout> | undefined;
  function draw(still = false) {
    clearTimeout(settling);
    if (!still) settling = setTimeout(() => draw(true), SETTLED_MS);
    for (const m of [...drawn, ...boxes]) m.dispose();
    drawn = [];
    boxes = [];
    pilotOnly.clear();
    if (!model) return;
    paint(model, options.season);
    // Lines cannot be drawn nearer than they are, so the faces go a little further.
    for (const m of materials.values()) m.zOffset = options.triangles ? 1 : 0;
    const meshes = modelMeshes(model, options.detail, pieces);
    for (const part of still ? withoutCovered(meshes, model.materials) : meshes) {
      if (options.seat && (part.seen === 'outside' || part.seen === 'never')) continue;
      if (leafLook(model, part.material, options.season) === 'bare') continue;
      const mesh = meshOf(part, materials);
      mesh.metadata = part.part;
      drawn.push(mesh);
      if (part.seen === 'pilot') pilotOnly.add(mesh);
      if (part.seen === 'never') {
        // A battery inside, a plain box to hit: faint, and clicks go through to what is seen. Picked in the list.
        mesh.material = hiddenLook;
        mesh.isPickable = false;
      } else if (options.triangles) {
        const edges = new Mesh('edges', scene);
        mesh.geometry!.applyToMesh(edges);
        edges.parent = mesh;
        edges.isPickable = false;
      }
    }
    if (options.solids) {
      for (const b of solidBoxes(model)) {
        const box = solidMesh(b, scene);
        box.position.set(...b.at);
        box.rotation.set(-(b.pitch ?? 0), b.heading ?? 0, -(b.roll ?? 0));
        box.material = options.model ? solidLook : solidAlone;
        if (!options.model) {
          box.enableEdgesRendering(0.95, true);
          box.edgesColor = new Color4(0.45, 0.12, 0, 1);
          box.edgesWidth = 0.6;
        }
        box.isPickable = false;
        boxes.push(box);
      }
    }
    // Hidden, its parts can still be picked.
    if (!options.model && (options.triangles || boxes.length)) for (const m of drawn) m.isVisible = false;
    const bounds = modelBounds(model);
    // With shadows there is a ground to stand on: an aircraft's own middle is at 0, its wheels under it.
    const level = options.shadows && model.category === 'aircraft' ? bounds.min[1] : 0;
    grid.position.y = front.position.y = level;
    // Beside the model, whatever its size.
    person.setEnabled(options.person);
    person.position.set(bounds.max[0] + 0.6, level + 0.9, 0);
    drawBeside();
    sun.direction = options.shadows ? LOW_SUN : HIGH_SUN;
    if (options.shadows) shadows.show([...drawn.filter((m) => m.material !== hiddenLook), ...beside], boundsShown(model), level);
    else shadows.hide();
    mark();
  }

  /** Outlines the picked part and the one under the pointer, or all of a group. From outside, the cockpit shows only then. */
  function mark() {
    const width = options.seat ? 0.0004 : camera.radius * 0.0008;
    for (const m of drawn) {
      const path = m.metadata as string, isIn = (part: string | null) => part !== null && (path === part || path.startsWith(`${part}/`));
      const on = isIn(picked), under = isIn(hovered);
      m.renderOutline = on || under;
      m.setEnabled(on || under || options.seat || !pilotOnly.has(m));
      m.outlineColor = on ? MARK.picked : MARK.under;
      m.outlineWidth = width;
      m.renderOverlay = under;
      m.overlayColor = MARK.under;
      m.overlayAlpha = MARK.tint;
      for (const edges of m.getChildMeshes(true)) edges.material = on || under ? edgeMarked : edgeLook;
    }
  }

  // The handles hold an anchor where the picked part's first copy stands.
  const anchor = new TransformNode('anchor', scene);
  const turnOf = (axes: Axes) => Quaternion.FromRotationMatrix(Matrix.FromValues(...axes[0], 0, ...axes[1], 0, ...axes[2], 0, 0, 0, 0, 1));
  const gizmos = new GizmoManager(scene, 1.5);
  gizmos.usePointerToAttachGizmos = false;
  gizmos.positionGizmoEnabled = gizmos.rotationGizmoEnabled = gizmos.scaleGizmoEnabled = true;
  const move = gizmos.gizmos.positionGizmo!, turn = gizmos.gizmos.rotationGizmo!, resize = gizmos.gizmos.scaleGizmo!;
  move.updateGizmoRotationToMatchAttachedMesh = false; // along the model's axes
  resize.sensitivity = 4; // pulled to twice its length, a handle doubles the part
  let dragging = false;

  function placeAnchor() {
    const frames = model && picked !== null ? firstFrames(model.parts, picked) : undefined;
    if (!frames) return void gizmos.attachToNode(null);
    anchor.position.set(...frames.frame.at);
    anchor.rotationQuaternion = turnOf(frames.frame.axes);
    anchor.scaling.setAll(1);
    gizmos.attachToNode(anchor);
  }
  function applyMode() {
    gizmos.positionGizmoEnabled = mode === 'move';
    gizmos.rotationGizmoEnabled = mode === 'turn';
    gizmos.scaleGizmoEnabled = mode === 'resize';
    move.snapDistance = options.snap ? SNAP.move : 0;
    turn.snapDistance = options.snap ? SNAP.turn : 0;
    resize.snapDistance = options.snap ? SNAP.resize : 0;
    resize.incrementalSnap = true;
    placeAnchor();
  }
  function change(): HandleChange {
    if (mode === 'resize') return { factors: vec(anchor.scaling).map((v) => Math.max(0.01, Math.abs(v))) as Vec3 };
    if (mode === 'move') return { at: vec(anchor.position) };
    const m = Matrix.Identity();
    anchor.rotationQuaternion!.toRotationMatrix(m);
    return { at: vec(anchor.position), axes: [0, 1, 2].map((i) => vec(new Vector3(m.m[i * 4], m.m[i * 4 + 1], m.m[i * 4 + 2]))) as Axes };
  }
  for (const g of [move, turn, resize]) {
    g.onDragStartObservable.add(() => { dragging = true; });
    g.onDragObservable.add(() => { if (dragging) events.drag(change(), false); });
    g.onDragEndObservable.add(() => {
      if (!dragging) return;
      const last = change();
      dragging = false;
      events.drag(last, true);
      placeAnchor();
    });
  }

  function partUnder(x: number, y: number) {
    const hit = scene.pick(x, y, (m) => m.isPickable && typeof m.metadata === 'string');
    return hit?.pickedMesh ? hit.pickedMesh.metadata as string : null;
  }
  scene.onPointerObservable.add((info) => {
    if (info.type !== PointerEventTypes.POINTERTAP || info.event.button !== 0 || gizmos.isHovered || dragging) return;
    events.pick(partUnder(scene.pointerX, scene.pointerY));
  });
  // What a click would pick, under a pointer with no button down: looked up once a frame, as in the track builder.
  let pointer: { x: number; y: number } | null = null;
  let looked: { x: number; y: number } | null = null;
  canvas.addEventListener('pointermove', (e) => {
    pointer = e.pointerType === 'touch' || e.buttons ? null : { x: e.offsetX, y: e.offsetY };
  });
  // At once, not at the next frame: by then the pointer may be on a part in the page's list.
  canvas.addEventListener('pointerleave', () => {
    pointer = looked = null;
    events.hover(null);
  });
  scene.onBeforeRenderObservable.add(() => {
    if (looked === pointer) return;
    looked = pointer;
    const next = pointer && !gizmos.isHovered && !dragging ? partUnder(pointer.x, pointer.y) : null;
    canvas.style.cursor = next === null ? '' : 'pointer';
    if (next !== hovered) events.hover(next);
  });
  // One finger over the view's height is half a turn; the mouse, with more precision, turns further.
  canvas.addEventListener('pointerdown', (event) => {
    const perRadian = event.pointerType === 'touch' ? canvas.clientHeight / Math.PI : 100;
    camera.angularSensibilityX = camera.angularSensibilityY = perRadian / (1 - camera.inertia);
  });
  let zoom = 0, perMetre = 0;
  scene.onBeforeRenderObservable.add(() => {
    // Pixels to a metre at the target, so the model follows the fingers or the mouse at any distance.
    const pixels = canvas.clientHeight / (2 * camera.radius * Math.tan(camera.fov / 2));
    if (pixels > 0 && pixels !== perMetre) camera.panningSensibility = perMetre = pixels;
    if (camera.radius === zoom) return;
    zoom = camera.radius;
    camera.minZ = Math.max(0.001, zoom / 200);
    camera.maxZ = zoom * 20 + 100;
    mark();
  });
  drawFrames(scene, () => renderScene(scene));
  /** To the pilot's eye looking ahead, or back to where the whole model shows. */
  function frame() {
    if (!model) return;
    const { parts } = model, cockpit = partPaths(parts).find((path) => partAt(parts, path)?.role === 'cockpit');
    const eye = options.seat && cockpit !== undefined ? firstFrames(parts, cockpit)?.frame.at : undefined;
    const wasSeat = camera.fov === FOV.seat;
    camera.fov = eye ? FOV.seat : FOV.outside;
    // Never through the target: past it, everything would move the wrong way.
    camera.lowerRadiusLimit = eye ? AT_EYE : NEAREST;
    if (eye) {
      camera.setTarget(new Vector3(...eye));
      Object.assign(camera, { alpha: -Math.PI / 2, beta: Math.PI / 2, radius: AT_EYE }); // turning about the eye: looking round
      return;
    }
    const { min, max } = boundsShown(model);
    const size = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    const { alpha, beta } = wasSeat ? { alpha: 1.05, beta: 1.2 } : camera; // a new target turns the camera: keep where it looks from
    camera.setTarget(new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2));
    Object.assign(camera, { alpha, beta, radius: Math.max(0.1, size * 1.6) });
  }
  /** Draws one frame from there, and puts everything back before the page shows it. Undefined: not all is loaded. */
  function snap(side: Side): string | undefined {
    const under = hovered;
    hovered = null;
    const user = { options, picked, target: camera.target.clone(), look: { alpha: camera.alpha, beta: camera.beta, radius: camera.radius, fov: camera.fov, lowerRadiusLimit: camera.lowerRadiusLimit } };
    if (side !== 'view') {
      // Seen from its side, the figure would stand in front of the model.
      options = { ...options, model: true, triangles: false, seat: false, beside: undefined, person: options.person && side !== 'left' && side !== 'right' };
      picked = null;
      gizmos.attachToNode(null);
      Object.assign(camera, { fov: FOV.outside, ...FROM[side] });
      frame();
      camera.radius *= Math.max(1, canvas.height / canvas.width); // a narrow window shows less of its width
    }
    draw(true);
    const ready = scene.isReady(), copy = document.createElement('canvas'), scale = Math.min(1, PICTURE.width / canvas.width);
    scene.render();
    copy.width = Math.round(canvas.width * scale);
    copy.height = Math.round(canvas.height * scale);
    copy.getContext('2d')!.drawImage(canvas, 0, 0, copy.width, copy.height);
    if (side !== 'view') {
      ({ options, picked } = user);
      camera.setTarget(user.target);
      Object.assign(camera, user.look);
      draw(true);
      placeAnchor();
    }
    hovered = under;
    mark();
    return ready ? copy.toDataURL('image/jpeg', 0.92) : undefined;
  }
  const resizing = new ResizeObserver(() => engine.resize());
  resizing.observe(canvas);

  return {
    show(next) {
      model = next;
      draw();
      if (!dragging) placeAnchor();
    },
    setPieces(next) { pieces = next; },
    select(part) {
      picked = part;
      mark();
      placeAnchor();
    },
    hover(part) {
      hovered = part;
      mark();
    },
    setMode(next) {
      mode = next;
      applyMode();
    },
    setOptions(next) {
      const moved = next.seat !== options.seat || next.beside?.id !== options.beside?.id;
      options = next;
      draw();
      applyMode();
      if (moved) frame();
    },
    frame,
    camera: () => ({ from: vec(camera.position), to: vec(camera.target) }),
    async picture(side) {
      for (let i = 0; i < PICTURE.tries; i++) {
        const got = snap(side);
        if (got) return got;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('the model\'s textures do not load');
    },
    dispose() {
      clearTimeout(settling);
      resizing.disconnect();
      gizmos.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
