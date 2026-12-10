import { Engine } from '@babylonjs/core/Engines/engine';
import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery';
import '@babylonjs/core/Engines/Extensions/engine.query';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { registerBuiltInLoaders } from '@babylonjs/loaders/dynamic';
import type { AirplaneLook } from '@f-light/core/aircraft';
import type { Vec3 } from '@f-light/core/math';
import type { FieldMap } from '@f-light/core/map';
import type { AircraftState } from '@f-light/core/flightModel';
import type { FovView, GraphicsSettings, RenderScale, SceneryDetail, Season } from '@f-light/core/settings';
import { COCKPIT_LAYER, EXTERIOR_LAYER, PILOT, createCameraRig, fieldOfView, type View } from './cameras';
import { createBoundary } from './boundary';
import { buildField, inFront, type Field } from './field';
import { createSun } from './sun';
import { createWorldTerrain } from './worldTerrain';
import { createRadioScreen } from './radioScreen';
import { buildCabin, type Cabin } from './cabin';
import { BLUR_RPM, moveParts, PROP_DISC, type MovingModel } from './movingParts';

export { VIEWS, nextView, type View } from './cameras';

const NO_MESHES: readonly Mesh[] = [];

// glTF and the other formats, each fetched only when a file of its kind loads.
registerBuiltInLoaders();

export interface ScreenPoint {
  x: number; y: number; ahead: boolean;
  /** Level from the camera, whatever its pitch: rad from where it faces (positive right), and metres. */
  bearing: number; distance: number;
}

export interface FrameCost { cpu: number; draws: number; triangles: number; gpu?: number }

/** A shader that failed to compile, with what is needed to debug it. */
export interface ShaderFailure { shader: string; errors: string; gpu: string }

export interface Renderer {
  setAircraft(look: AirplaneLook): void;
  /** Builds this map's scenery in place of the last one's. */
  setMap(map: FieldMap): void;
  /** The field of view drawn for a view with this change applied, in degrees. */
  fieldOfView(view: FovView, changeDegrees: number): number;
  /**
   * Where a world point is on screen, as the main camera last saw it: x and y -1..1 from the
   * centre (right, up), stretched past 1 off screen; ahead false when it is behind the camera
   * (x and y then still say which way it lies); its level bearing and distance from the
   * camera. Fills out and returns it.
   */
  screenPoint(at: Vec3, out: ScreenPoint): ScreenPoint;
  /**
   * For performance reports, the last frame's cost: cpu, ms of script (simulation and
   * handing the frame over); draws, draw calls; triangles in the main view; gpu, ms the GPU
   * took (average over the last second) where the browser can measure it.
   */
  cost(): FrameCost;
  /** For performance reports: the GPU's name and the pixels drawn. */
  info(): { gpu: string; width: number; height: number };
  stop(): void;
}

/**
 * Canvas pixels per CSS pixel. 'auto' draws one pixel per CSS pixel, as before these
 * settings existed; a percentage is of the screen's native (device) resolution.
 */
export function pixelRatio(scale: RenderScale, devicePixelRatio = window.devicePixelRatio || 1) {
  return scale === 'auto' ? 1 : scale * devicePixelRatio;
}

/**
 * Draws one aircraft. onFrame advances the simulation and returns what to draw.
 * onError runs when a shader fails to compile, e.g. a stale cached copy served HTML.
 * Graphics settings are read every frame, except antialias: changing it needs a new
 * canvas, so the caller restarts the renderer. getPerimeter: half the side of the
 * active flying area (m), where the haze wall stands. getRadioScreen: the element to draw the
 * onboard video into, or null when it is not on the page.
 */
export function startRenderer(
  canvas: HTMLCanvasElement,
  onFrame: (elapsed: number) => AircraftState,
  getView: () => View,
  getPerimeter: () => number,
  onError: (failure: ShaderFailure) => void,
  getGraphics: () => GraphicsSettings,
  getRadioScreen: () => HTMLElement | null,
): Renderer {
  // Large worlds: 64-bit matrices, and everything drawn relative to the camera (a floating
  // origin), so the scenery stays sharp however far from the map's origin. World positions
  // in shaders are then the camera's offset away (scene.floatingOriginOffset).
  const engine = new Engine(canvas, getGraphics().antialias, { useLargeWorldRendering: true });
  // Fires only once every fallback of an effect has failed.
  engine.onEffectErrorObservable.add(({ effect, errors }) => {
    const { name } = effect;
    onError({
      shader: typeof name === 'string' ? name : String(name.vertex ?? name.spectorName ?? 'custom'),
      errors,
      gpu: engine.getGlInfo().renderer,
    });
  });
  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true; // nothing in the scene is picked with the pointer
  scene.clearColor = new Color4(0.55, 0.72, 0.92, 1);
  // Haze: the ground fades into the sky before the cameras' far end (12 km), so the world's
  // terrain (worldTerrain.ts) has no visible edge.
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogStart = 6000;
  scene.fogEnd = 11500;
  scene.fogColor = new Color3(0.55, 0.72, 0.92);
  // The flying area's edge fades to a paler sky colour.
  const boundary = createBoundary(scene, new Vector3(0.75, 0.83, 0.93));
  const sun = createSun(scene);
  const world = createWorldTerrain(scene);

  const paint = (name: string, r: number, g: number, b: number) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = new Color3(r, g, b);
    m.specularColor = Color3.Black();
    m.freeze(); // colours never change: skip re-checking the material every frame
    return m;
  };
  const box = (
    name: string, size: [number, number, number], at: [number, number, number],
    material: StandardMaterial, parent?: TransformNode,
  ) => {
    const mesh = MeshBuilder.CreateBox(
      name, { width: size[0], height: size[1], depth: size[2] }, scene,
    );
    mesh.position.set(...at);
    mesh.material = material;
    if (parent) mesh.parent = parent;
    return mesh;
  };

  // The field is rebuilt when the scenery detail changes, and recoloured with the season.
  let field: Field | undefined, fieldMap: FieldMap | undefined, scenery: SceneryDetail, season: Season;
  function setMap(map: FieldMap) {
    field?.dispose();
    ({ scenery, season } = getGraphics());
    field = buildField(scene, map, paint, scenery, season);
    fieldMap = map;
    world.setMap(map);
    sun.place(map, season);
    PILOT.set(...map.pilot);
  }

  // Box-built airplane, rebuilt whenever the aircraft changes.
  const plane = new TransformNode('plane', scene);
  plane.rotationQuaternion = new Quaternion();
  const dark = paint('dark', 0.1, 0.1, 0.1);
  const panel = paint('panel', 0.16, 0.17, 0.19);
  const frame = paint('frame', 0.35, 0.36, 0.38);
  const shared = new Set([dark, panel, frame]);
  let current: AirplaneLook | undefined;
  let cockpit: TransformNode | undefined;
  let cabin: Cabin | undefined;
  let moving: MovingModel | undefined;
  function setAircraft(look: AirplaneLook) {
    current = look;
    for (const child of plane.getChildMeshes()) {
      if (!shared.has(child.material as StandardMaterial)) child.material?.dispose();
      child.dispose();
    }
    cockpit?.dispose();
    cabin?.dispose();
    moving?.dispose();
    cockpit = cabin = moving = undefined;
    const { span, length: l, chord, wingY } = look;
    const body = paint('fuselage', ...look.fuselage);
    const wing = paint('wing', ...look.wing);
    const trim = paint('trim', ...look.trim);
    if (look.quad) {
      buildQuad(look.quad, look.cockpit.fpv?.tilt ?? 0, body, wing, trim);
      shadowCasters = undefined;
      return;
    }
    const boxes = [
      box('fuselage', [0.14, 0.14, l], [0, 0, 0], body, plane),
      box('wing', [span, 0.03, chord], [0, wingY, 0.08 * l], wing, plane),
      box('tailplane', [span * 0.36, 0.02, chord * 0.6], [0, 0.02, -0.46 * l], trim, plane),
      box('fin', [0.02, 0.22, chord * 0.6], [0, 0.13, -0.46 * l], trim, plane),
      box('gear', [0.3, 0.12, 0.05], [0, -0.12, 0.15 * l], dark, plane),
    ];
    if (look.cockpit.cabin) cabin = buildCabin(scene, plane, look.cockpit.width, COCKPIT_LAYER);
    else cockpit = buildCockpit(look.cockpit.width);
    (cabin?.node ?? cockpit)!.position.set(...look.cockpit.eye);
    if (look.model) void loadModel(look.model, ++loads, boxes);
    shadowCasters = undefined;
  }

  /**
   * A quadcopter, like a whoop: a board on a small frame with the battery under it, a frosted
   * canopy arching over it holding the camera and the antenna, a few LEDs, and at each corner
   * a duct (a ring with lips, on spokes) round a motor and a three-blade prop. Spinning, the
   * blades give way to a faint disc. No cockpit: the cockpit view is its FPV camera, which
   * sees the ducts but not the canopy it sits in.
   */
  function buildQuad(
    { size, duct, motor }: { size: number; duct: number; motor: Vec3 }, tilt: number,
    board: StandardMaterial, ductColour: StandardMaterial, canopyColour: StandardMaterial,
  ) {
    const a = size / 2 / Math.SQRT2;
    const outside: Mesh[] = [];
    const part = <M extends Mesh>(mesh: M, material: StandardMaterial, at: Vec3, parent: TransformNode = plane) => {
      mesh.material = material;
      mesh.position.set(...at);
      mesh.parent = parent;
      return mesh;
    };
    const bell = paint('motor', ...motor);
    // The ducts are seen from inside too: lit on both faces, not dark.
    ductColour.unfreeze(); ductColour.twoSidedLighting = true; ductColour.freeze();
    const clear = paint('propBlade', 0.88, 0.9, 0.86);
    clear.unfreeze(); clear.alpha = 0.6; clear.freeze();
    const glow = (name: string, r: number, g: number, b: number) => {
      const m = paint(name, r, g, b);
      m.unfreeze(); m.emissiveColor = new Color3(r, g, b); m.disableLighting = true; m.freeze();
      return m;
    };

    // Frame, board and battery.
    box('frame', [0.034, 0.003, 0.034], [0, -0.007, 0], ductColour, plane);
    box('board', [0.026, 0.0025, 0.026], [0, -0.004, 0], board, plane);
    box('battery', [0.017, 0.009, 0.042], [0, -0.0135, -0.003], dark, plane);
    // The canopy: side rails along the board and two arches over it; the camera at the front.
    for (const x of [-0.011, 0.011]) box('canopy', [0.003, 0.006, 0.032], [x, -0.0005, 0.001], canopyColour, plane);
    for (const [z, h] of [[0.015, 0.015], [-0.007, 0.012]] as const) {
      const path = Array.from({ length: 13 }, (_, i) => {
        const u = Math.PI * i / 12;
        return new Vector3(0.011 * Math.cos(u), 0.0025 + h * Math.sin(u), z);
      });
      outside.push(part(MeshBuilder.CreateTube('canopy', { path, radius: 0.0012, tessellation: 8 }, scene), canopyColour, [0, 0, 0]));
    }
    const camera = new TransformNode('fpvCamera', scene);
    camera.parent = plane;
    camera.position.set(0, 0.008, 0.015);
    camera.rotation.x = -tilt; // tilted up
    outside.push(part(MeshBuilder.CreateBox('camera', { width: 0.012, height: 0.012, depth: 0.009 }, scene), dark, [0, 0, 0], camera));
    const lens = part(MeshBuilder.CreateCylinder('lens', { diameter: 0.009, height: 0.006, tessellation: 16 }, scene), dark, [0, 0, 0.0065], camera);
    lens.rotation.x = Math.PI / 2;
    outside.push(lens);
    outside.push(part(MeshBuilder.CreateCylinder('antenna', { diameter: 0.0035, height: 0.024, tessellation: 8 }, scene), dark, [0, 0.014, 0.001]));
    part(MeshBuilder.CreateBox('led', { size: 0.0025 }, scene), glow('ledGreen', 0.25, 1, 0.45), [0.009, -0.002, 0.011]);
    part(MeshBuilder.CreateBox('led', { size: 0.0025 }, scene), glow('ledBlue', 0.2, 0.5, 1), [0.002, -0.002, -0.004]);
    part(MeshBuilder.CreateBox('led', { size: 0.0025 }, scene), glow('ledRed', 1, 0.15, 0.1), [-0.012, -0.002, 0.008]);
    for (const mesh of outside) mesh.layerMask = EXTERIOR_LAYER;

    // Ducts, motors and props.
    const blades: TransformNode[] = [], discs: Mesh[] = [];
    const r = duct / 2;
    for (const [x, z] of [[a, a], [a, -a], [-a, -a], [-a, a]]) {
      part(MeshBuilder.CreateCylinder('duct', {
        diameter: duct, height: 0.008, tessellation: 32, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE,
      }, scene), ductColour, [x, -0.002, z]);
      for (const y of [0.002, -0.006]) part(MeshBuilder.CreateTorus('ductLip', { diameter: duct, thickness: 0.0025, tessellation: 32 }, scene), ductColour, [x, y, z]);
      // Spokes from the rim's bottom to the motor's mount.
      for (let k = 0; k < 5; k++) {
        const u = 2 * Math.PI * k / 5 + Math.atan2(-x, -z);
        const spoke = part(MeshBuilder.CreateBox('spoke', { width: 0.002, height: 0.0018, depth: r }, scene), ductColour,
          [x + Math.sin(u) * r / 2, -0.006, z + Math.cos(u) * r / 2]);
        spoke.rotation.y = u;
      }
      part(MeshBuilder.CreateCylinder('motor', { diameter: 0.009, height: 0.008, tessellation: 16 }, scene), bell, [x, -0.003, z]);
      const prop = new TransformNode('prop', scene);
      prop.parent = plane;
      prop.position.set(x, 0.0025, z);
      part(MeshBuilder.CreateCylinder('hub', { diameter: 0.0045, height: 0.004, tessellation: 12 }, scene), clear, [0, 0, 0], prop);
      for (let k = 0; k < 3; k++) {
        const arm = new TransformNode('blade', scene);
        arm.parent = prop;
        arm.rotation.y = 2 * Math.PI * k / 3;
        const blade = part(MeshBuilder.CreateBox('blade', { width: r - 0.004, height: 0.0008, depth: 0.0065 }, scene), clear, [(r - 0.002) / 2 + 0.001, 0, 0], arm);
        blade.rotation.x = 0.35; // its pitch
      }
      blades.push(prop);
      const disc = part(MeshBuilder.CreateDisc(PROP_DISC, { radius: r - 0.0015, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, scene), propBlur, [x, 0.0025, z]);
      disc.rotation.x = Math.PI / 2; // facing up
      discs.push(disc);
    }
    moving = {
      update(state) {
        const blur = (state.power?.rpm ?? 0) > BLUR_RPM;
        for (const b of blades) b.setEnabled(!blur);
        for (const d of discs) d.setEnabled(blur);
      },
      dispose() {
        for (const b of blades) b.dispose();
      },
    };
  }
  const propBlur = paint('propBlur', 0.6, 0.62, 0.6);
  propBlur.unfreeze();
  propBlur.alpha = 0.25;
  propBlur.freeze();
  shared.add(propBlur);

  /** The aircraft's meshes seen from outside: what casts its shadow. Undefined when changed. */
  let shadowCasters: AbstractMesh[] | undefined;
  const castsShadow = (mesh: AbstractMesh) =>
    mesh.layerMask !== COCKPIT_LAYER && mesh.name !== PROP_DISC;

  /** Swaps the boxes for the aircraft's 3D model once it has loaded; keeps them if it fails. */
  let loads = 0;
  async function loadModel(name: string, load: number, boxes: Mesh[]) {
    let model: AssetContainer;
    try {
      model = await LoadAssetContainerAsync(`models/${name}.glb` /* public/, next to index.html */, scene);
    } catch (e) {
      console.warn(`model ${name}:`, e);
      return;
    }
    if (load !== loads) return model.dispose(); // another aircraft was picked meanwhile
    model.addAllToScene();
    // The loader's root node turns glTF's right-handed axes into the scene's.
    for (const node of model.rootNodes) node.parent = plane;
    moving = moveParts(scene, plane, [...model.transformNodes, ...model.meshes]);
    for (const material of model.materials) {
      // The windows lie a hair off the fuselage: drawn in front of it however far away.
      if (material.name === 'glass') inFront(material);
      material.freeze();
    }
    // The windows are dark from outside; from the cockpit the pilot looks out through them.
    for (const mesh of model.meshes) if (mesh.material?.name === 'glass') mesh.layerMask = EXTERIOR_LAYER;
    for (const mesh of boxes) {
      if (!shared.has(mesh.material as StandardMaterial)) mesh.material?.dispose();
      mesh.dispose();
    }
    shadowCasters = undefined;
  }

  /**
   * Cockpit around the pilot's eye, in units of its inner width w: instrument panel, sills,
   * roof and pillars. The gaps between them are the windscreen and side windows.
   * Only cameras in cockpit view see it (COCKPIT_LAYER).
   */
  function buildCockpit(w: number) {
    const node = new TransformNode('cockpit', scene);
    node.parent = plane;
    const t = 0.06 * w; // wall thickness
    const side = w / 2 + t / 2;
    const sill = -0.25 * w; // bottom of the windows, relative to the eye
    const roof = 0.45 * w;
    const front = 0.7 * w; // windscreen, ahead of the eye
    const back = -0.4 * w;
    const depth = front - back;
    const midZ = (front + back) / 2;
    // Instrument panel with a glare shield on top.
    box('panel', [w, 0.4 * w, t], [0, sill - 0.2 * w, front], panel, node);
    box('glare', [w, t, 0.2 * w], [0, sill, front - 0.1 * w], panel, node);
    for (const x of [-side, side]) {
      box('sill', [t, 0.5 * w, depth], [x, sill - 0.25 * w, midZ], panel, node);
      box('pillarA', [t, roof - sill, t], [x, (roof + sill) / 2, front], frame, node);
      box('pillarB', [t, roof - sill, t], [x, (roof + sill) / 2, back + 0.3 * w], frame, node);
    }
    box('roof', [w + 2 * t, t, depth], [0, roof, midZ], frame, node);
    box('bow', [w, t, t], [0, roof - t, front], frame, node); // top of the windscreen
    for (const mesh of node.getChildMeshes()) mesh.layerMask = COCKPIT_LAYER;
    return node;
  }

  const main = createCameraRig(scene, plane, () => current);
  const radio = createRadioScreen(scene, plane, () => current, main);

  // Frame costs for the performance reports. GPU time where timer queries exist (not on
  // desktop Chrome, which hides them).
  const counters = new SceneInstrumentation(scene);
  let timed = false;
  try {
    if (engine.getCaps().timerQuery) engine.captureGPUFrameTime(timed = true);
  } catch {
    timed = false; // measuring must never stop the game
  }
  const cost: FrameCost = { cpu: 0, draws: 0, triangles: 0 };

  let lastFrame = performance.now();
  engine.runRenderLoop(() => {
    const graphics = getGraphics();
    const now = performance.now();
    // Frame-rate limit: skip this display refresh if the last frame was too recent. The 0.9
    // absorbs timing jitter, so a 60 limit on a 60 Hz screen still draws every refresh.
    if (graphics.fpsLimit && now - lastFrame < 900 / graphics.fpsLimit) return;
    const dt = (now - lastFrame) / 1000;
    lastFrame = now;

    // Also follows window resizes and moves to a screen with another pixel density.
    const level = 1 / pixelRatio(graphics.renderScale);
    if (engine.getHardwareScalingLevel() !== level) engine.setHardwareScalingLevel(level);

    if (fieldMap && graphics.scenery !== scenery) setMap(fieldMap);
    if (graphics.season !== season) {
      season = graphics.season;
      field?.setSeason(season);
      if (fieldMap) sun.place(fieldMap, season);
    }

    const state = onFrame(dt);
    const { position, orientation } = state;

    plane.position.set(...position);
    plane.rotationQuaternion!.set(...orientation);
    if (fieldMap) boundary.update(getPerimeter(), plane.position);

    shadowCasters ??= plane.getChildMeshes().filter(castsShadow);
    sun.update(graphics.shadows, shadowCasters, field?.casters ?? NO_MESHES, plane.position);
    main.update(getView(), dt, graphics.fov);
    const eye = main.camera.globalPosition;
    world.update(dt, eye.x, eye.z, eye.y);
    if (cabin && getView() === 'cockpit') cabin.update(state);
    moving?.update(state);
    radio.update(getRadioScreen(), canvas, dt, graphics.fov, graphics.radioVideo);
    scene.render();
    cost.cpu = performance.now() - now;
    cost.draws = counters.drawCallsCounter.current;
    cost.triangles = scene.getActiveIndices() / 3;
    if (timed) cost.gpu = engine.getGPUFrameTimeCounter().lastSecAverage / 1e6; // ns
  });

  const seen = new Vector3(), facing = new Vector3();
  function screenPoint([x, y, z]: Vec3, out: ScreenPoint) {
    const camera = main.camera;
    Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, camera.getViewMatrix(), seen);
    const projection = camera.getProjectionMatrix().m;
    const depth = Math.max(Math.abs(seen.z), 1e-6);
    out.x = seen.x * projection[0] / depth;
    out.y = seen.y * projection[5] / depth;
    out.ahead = seen.z > 0;
    // Level: which way the camera faces (its up when it looks straight down) and where the point is.
    const eye = camera.globalPosition;
    camera.getDirectionToRef(Vector3.Forward(), facing);
    if (Math.hypot(facing.x, facing.z) < 1e-3) camera.getDirectionToRef(Vector3.Up(), facing);
    const dx = x - eye.x, dz = z - eye.z;
    out.bearing = Math.atan2(dx, dz) - Math.atan2(facing.x, facing.z);
    out.distance = Math.hypot(dx, dz);
    return out;
  }

  const resize = () => engine.resize();
  window.addEventListener('resize', resize);
  return {
    setAircraft,
    setMap,
    screenPoint,
    cost: () => cost,
    info: () => ({ gpu: engine.getGlInfo().renderer, width: engine.getRenderWidth(), height: engine.getRenderHeight() }),
    fieldOfView: (view, changeDegrees) => fieldOfView(current, view, changeDegrees) * (180 / Math.PI),
    stop() {
      window.removeEventListener('resize', resize);
      engine.dispose();
    },
  };
}
