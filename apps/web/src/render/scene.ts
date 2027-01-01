import { reportAsyncError, reportMissing } from '../platform/errors';
import { Engine } from '@babylonjs/core/Engines/engine';
import { EngineStore } from '@babylonjs/core/Engines/engineStore';
import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery';
import '@babylonjs/core/Engines/Extensions/engine.query';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { RenderingGroup } from '@babylonjs/core/Rendering/renderingGroup';
import { Scene } from '@babylonjs/core/scene';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Effect } from '@babylonjs/core/Materials/effect';
import { OverrideMatrixFunctions } from '@babylonjs/core/Materials/floatingOriginMatrixOverrides';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Node } from '@babylonjs/core/node';
import type { WebXRCamera } from '@babylonjs/core/XR/webXRCamera';
import type { WebXRSessionManager } from '@babylonjs/core/XR/webXRSessionManager';
import type { WebXRInput } from '@babylonjs/core/XR/webXRInput';
import { Ray } from '@babylonjs/core/Culling/ray';
import { registerBuiltInLoaders } from '@babylonjs/loaders/dynamic';
import { AIRCRAFT, type AirplaneLook } from '@f-light/core/aircraft';
import type { Quat, Vec3 } from '@f-light/core/math';
import type { SessionStatus } from '@f-light/core/session';
import { heightAt, type FieldMap } from '@f-light/core/map';
import { flyableModel } from '@f-light/core/model/flyable';
import type { AircraftState } from '@f-light/core/flightModel';
import { buffetOf } from '@f-light/core/sound';
import type { PartCallout, TrainingMarker } from '@f-light/core/training';
import type { FovView, GraphicsSettings, RenderScale, SceneryDetail, Season } from '@f-light/core/settings';
import { COCKPIT_LAYER, EXTERIOR_LAYER, PILOT, createCameraRig, fieldOfView, groundFieldOfView, type FloorAt, type SolidAt } from './cameras';
import type { View } from './views';
import { createBoundary } from './boundary';
import { buildField, inFront, type Field } from './field';
import { setSteadyTrees } from './softEdges';
import { createSun } from './sun';
import { buildsNeeded, createBuildQueue, createFrameRoom } from './buildQueue';
import { atOnce, betweenFrames, slicesUnderWay } from './slices';
import { tilesAwaited } from './worldFiles';
import { createFarMountains } from './farMountains';
import { createWorldTerrain } from './worldTerrain';
import { createWorldTrees } from './worldTrees';
import { createWorldBuildings } from './worldBuildings';
import { createWorldPiers } from './worldPiers';
import { createWorldTunnels } from './worldTunnels';
import { createWorldAeroways } from './worldAeroways';
import { createAirfieldAids, type AirfieldAids } from './airfieldAids';
import { createPreviewMarkers } from './previewMarkers';
import { createDistanceRings, ringsAsked } from '../dev/distanceRings';
import { focusAsked, treeCover } from '../dev/treeSet';
import { createRadioScreen, type RadioOnPage } from './radioScreen';
import { VR_FOVEATION } from './xr';
import { VR_NEAR, createXrPanels, type VrPanelsFrame, type XrPanels } from './xrPanels';
import { buildCabin, type Cabin } from './cabin';
import { createCockpitCover, type Hidden } from './cockpitCover';
import { createTreeFocus, type Curve } from './treeFocus';
import { drawInOwnDepth, drawOwnParts } from './ownDepth';
import { preparePacking } from './packPhoto';
import { isMovingPart, moveParts, PROP_DISC, type MovingModel } from './movingParts';
import { mergeStillParts } from './stillParts';
import { createGhost } from './ghost';
import { createGoggles } from './goggles';
import { createAmbientOcclusion } from './ambientOcclusion';
import { createFxaa } from './fxaa';
import { compileBeside } from './shaderFences';
import { shareShaders } from './sameShaders';
import { createShadersAhead } from './shadersAhead';
import { askStandIn } from './standIns';
import { buildHeli, type HeliModel } from './heli';
import { buildLowModel, type LowModel } from './lowModel';
import { createRemoteGlow } from './xrGlow';
import { createTrainingVisuals, HIGHLIGHTED_PARTS } from './training';
import { createRaceVisuals, type RaceLayers, type RaceProgress, type RaceVisuals } from './race';
import type { Casters } from './sceneryShade';
import type { RaceTrack } from '@f-light/core/race/track';
import { lookAhead, orbitSign, type Look } from '@f-light/core/look';
import { loadModel as loadAircraftModel, type LoadedModel } from './modelLoad';
import { debug, debugPilot } from '../platform/debug';

export { VIEWS, nextView, type View } from './views';

const NO_MESHES: readonly Mesh[] = [];
/** The radio screen draws the tiles of trees with a part this near its camera, m. */
const RADIO_TILES = 600;
/** A quad model's camera parts (packages/core/src/data/models). */
const FPV_CAMERA = ['outside_camera', 'outside_lens', 'outside_glass'];

// glTF and the other formats, each fetched only when a file of its kind loads.
registerBuiltInLoaders();
// A shader stays compiled when the last mesh drawn with it goes: the next ground tile to arrive
// in flight needs it again, and compiling holds a frame for 100 ms and more.
Effect.PersistentMode = true;

export interface ScreenPoint {
  x: number; y: number; ahead: boolean;
  /** Level from the camera, whatever its pitch: rad from where it faces (positive right), and metres. */
  bearing: number; distance: number;
}

/** cpu counts sim (onFrame) and scenery (choosing and loading what is near) in. */
export interface FrameCost { cpu: number; sim: number; scenery: number; draws: number; triangles: number; gpu?: number }

/** A shader that failed to compile, with what is needed to debug it. */
export interface ShaderFailure { shader: string; errors: string; gpu: string }

export interface DebugLayers {
  trees: boolean;
  streets: boolean;
  buildings: boolean;
  runways: boolean;
  worldTerrain: boolean;
  markers: boolean;
  wireframe: boolean;
  fog: boolean;
}

/** Seen from on board, parts of an RC aircraft are nearer than the cameras' near plane (ownDepth.ts); a cabin's are not. */
const ownDepth = (look: AirplaneLook) => !look.cockpit.cabin;

export interface Renderer {
  setAircraft(look: AirplaneLook): void;
  /** Loads an aircraft's model before it is flown, so setAircraft shows it at once. Keeps the latest only. */
  prepareModel(name: string): void;
  /** Builds this map's scenery in place of the last one's. */
  setMap(map: FieldMap, rebuild?: boolean): void;
  /** Sets the 3D spatial markers and optional aircraft part callout, with words on it (tag) or arrows (empty hides all). */
  setTraining(markers: readonly TrainingMarker[], callout?: PartCallout | null, tag?: string): void;
  /** Shows a race track's gates, guide and start pads (null hides them). */
  /** numbers: each gate's course number above it (the builder; races go without). */
  setRace(track: RaceTrack | null, start?: number, numbers?: boolean): void;
  /** Colours the race's gates and guide for where the pilot is on the course. */
  setRaceProgress(progress: RaceProgress): void;
  /** Tools (the track builder): hides the race's gates or line. */
  setRaceLayers(layers: RaceLayers): void;
  /** Where the player turned the view (look.ts), from the next frame. */
  setLook(look: Look): void;
  /**
   * Immersive VR (xr.ts): the headset's camera, seated for the view each frame (cameras.ts,
   * seat), or null when VR ends. Chase is drawn as ground; no radio screen.
   */
  setVr(xr: { camera: WebXRCamera; sessionManager: WebXRSessionManager; input: WebXRInput } | null): void;
  /** In VR: the head back to the seat, facing straight ahead (Reset view). */
  recentreVr(): void;
  /** In VR: the readouts, alert and menu to show (xrPanels.ts), from the next frame drawn. */
  setVrPanels(frame: VrPanelsFrame): void;
  /** In VR: whether the remotes' models are drawn (one whose grip is held always is: it aims at a board). */
  setVrRemotes(shown: boolean): void;
  /** In VR: the hand carrying a board, as last drawn; null when none. */
  vrCarrying(): XRHandedness | null;
  /** In VR: whether the player has moved a board, and all of them back to their own places. */
  vrBoardsMoved(): boolean;
  putVrBoardsBack(): void;
  /** In VR: the menu item a remote points at, as last drawn; null when none. */
  vrPointed(): number | null;
  /** The race ghost, a see-through copy of the flown aircraft, here; null hides it. */
  setGhost(pose: { position: Vec3; orientation: Quat } | null): void;
  /** Moves the RC pilot's eyes in Ground view (e.g. for a lesson anchor). */
  setPilot(at: Vec3): void;
  /** What is solid in the world flown in, and what one stands on, for the cameras (cameras.ts); the bare ground without it. */
  setSolid(at: SolidAt, floor: FloorAt): void;
  /** The wind of the world flown in, at a point, for the windsock; still air without it. */
  setWind(at: (point: Vec3) => Vec3): void;
  /** Dev preview: enables free orbit/pan/zoom ArcRotateCamera over the map. */
  setFreeCamera(on: boolean, resetTarget?: Vec3): void;
  /** Dev preview: resets the free camera back over the airport (or a target, from radius m away). */
  resetFreeCamera(target?: Vec3, radius?: number): void;
  /** Tools (the track builder): the scene, for picking and gizmos. */
  readonly scene: Scene;
  /**
   * Tools: pointer presses the free camera leaves alone (on a gizmo, a pick): claim returns
   * true for those. null: the camera takes every press.
   */
  setPointerClaim(claim: ((e: PointerEvent) => boolean) | null): void;
  /** Dev preview: toggles visibility of map layers and debug rendering modes. */
  setDebugLayers(layers: Partial<DebugLayers>): void;
  /** Dev preview: active camera world position [x, y, z]. */
  cameraPosition(): Vec3;
  /** The field of view drawn for a view with this change applied, in degrees; the ground view's at the aircraft's distance now. */
  fieldOfView(view: FovView, changeDegrees: number): number;
  /** The main camera as last drawn: its vertical field of view and how far up it looks, rad. */
  aim(): { fov: number; pitch: number };
  /** Which way a drag in the chase view turns that begins at this point of the page (core orbitSign). */
  orbitSign(clientX: number, clientY: number): 1 | -1;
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
  /** Off while a full-screen menu hides the view: frames then only read the controls. */
  setDrawing(on: boolean): void;
  /** A loading screen is over the view: what is still to be built takes more of each frame, and is done sooner. */
  setCovered(on: boolean): void;
  /** Behind the menu: whether the map, or shaders, are still being made, which holds the menu's frames. False from then on until there is another map or aircraft; files on their way over the network, with all else done, hold it for a second at most. */
  readying(): boolean;
  /** Whether scenery round the camera is still on its way, being built, or without its shaders. */
  sceneryWaits(): boolean;
  stop(): void;
}

/** The longest side supersampling draws, pixels: 4K screens are already sharp, and memory runs out. */
const SUPERSAMPLED_SIDE = 4096;
/**
 * Canvas pixels per CSS pixel. 'auto' draws one pixel per CSS pixel, as before these
 * settings existed; a percentage is of the screen's native (device) resolution. Above 100%
 * (supersampling) no finer than SUPERSAMPLED_SIDE along longSide (CSS pixels), never coarser than native.
 */
export function pixelRatio(scale: RenderScale, devicePixelRatio = window.devicePixelRatio || 1, longSide = 0) {
  if (scale === 'auto') return 1;
  if (scale <= 1 || !longSide) return scale * devicePixelRatio;
  return Math.max(devicePixelRatio, Math.min(scale * devicePixelRatio, SUPERSAMPLED_SIDE / longSide));
}

// Floating-origin transforms get a new update flag for every bind, even for consecutive
// scenery tiles with identical transforms. Babylon reuses the source array, so copy it.
class FlightEngine extends Engine {
  private lastLocation?: WebGLUniformLocation;
  private readonly lastValues = new Float64Array(16);

  override setMatrices(location: WebGLUniformLocation | null, values: Parameters<Engine['setMatrices']>[1]): boolean {
    if (location && location === this.lastLocation && values.length === 16) {
      let i = 0;
      while (i < 16) {
        const a = values[i], b = this.lastValues[i];
        if (a !== b || (a === 0 && 1 / a !== 1 / b)) break; // preserve signed zero
        i++;
      }
      if (i === 16) return true;
    }
    const sent = super.setMatrices(location, values);
    this.lastLocation = undefined;
    if (sent && location && values.length === 16) {
      for (let i = 0; i < 16; i++) this.lastValues[i] = values[i];
      this.lastLocation = location;
    }
    return sent;
  }
}

/**
 * Draws one aircraft. onFrame advances the simulation and returns what to draw.
 * onError runs when a shader fails to compile, e.g. a stale cached copy served HTML.
 * Graphics settings are read every frame, except MSAA: changing it needs a new
 * canvas, so the caller restarts the renderer. getArea: the active flying area, where the haze wall stands. getRadioScreen: where to draw the radio
 * with the onboard video, or null when it is not on the page.
 */
/** Vertex and index buffers the scene's meshes keep in the GPU: a phone has room for some tens of thousands. */
export function countBuffers(scene: Scene): number {
  const buffers = new Set<unknown>();
  for (const geometry of scene.geometries) {
    for (const kind of geometry.getVerticesDataKinds()) buffers.add(geometry.getVertexBuffer(kind)?.getBuffer());
    buffers.add(geometry.getIndexBuffer());
  }
  return buffers.size;
}

/** Whose spot the pilot was last given (PILOT): a renderer made again for the same map leaves them where the flight put them. */
let pilotOf: FieldMap | undefined;

/** How long scenery of another detail may stay for what is to replace it, ms: two of them take the memory of two. */
const KEPT_MS = 5000;
const sceneryOnTheWay = () => !!(tilesAwaited() || buildsNeeded() || slicesUnderWay());
/** Behind the menu: ms at a time for the shaders, while the menu's aircraft stands still and once it turns, and how often all must be ready: a tile that is in may ask for the next. */
const AHEAD_STILL = 12, /** ms a frame may build once it turns: its own picture takes the rest. */ TURNING_ROOM = 4, /** the menu's aircraft waits no longer for files alone: on a slow connection they take many seconds. */ FILES_MS = 1000, AHEAD_MS = 2, WORTH = 2, SETTLED = 2;

export function startRenderer(
  canvas: HTMLCanvasElement,
  onFrame: (elapsed: number) => AircraftState,
  getView: () => View,
  getArea: () => SessionStatus['area'],
  onError: (failure: ShaderFailure) => void,
  getGraphics: () => GraphicsSettings,
  getRadioScreen: () => RadioOnPage | null,
  /**
   * The browser took the GPU away, mostly for want of memory: what the scene had there, and when a renderer can be made
   * again, on another canvas. This one is of no more use: stop it at once. Without onLost, Babylon makes what it can again.
   */
  onLost?: (held: string, restored: Promise<void>) => void,
): Renderer {
  // Large worlds: 64-bit matrices, and everything drawn relative to the camera (a floating
  // origin), so the scenery stays sharp however far from the map's origin. World positions
  // in shaders are then the camera's offset away (scene.floatingOriginOffset).
  // Opaque (no alpha): nothing of the page shows through, and the browser need not blend the canvas over it.
  // Built again (antialiasing changed), the old one's context is given back, as a page may keep only so many.
  // A lost context: what only the GPU had (the ground's shared buffers, photos) Babylon cannot make again, so all is built
  // anew (onLost), and it need not keep copies of the textures for that. Babylon asks for the strong GPU only when it handles the loss itself: asked for here.
  const engine = new FlightEngine(canvas, getGraphics().antialias === 'msaa', {
    useLargeWorldRendering: true, alpha: false, loseContextOnDispose: true, doNotHandleContextLost: !!onLost, powerPreference: 'high-performance',
  });
  compileBeside(engine);
  shareShaders(engine);
  const onContextLost = (event: Event) => {
    event.preventDefault(); // else it never comes back
    engine.stopRenderLoop(); // at once: the game may have VR to leave before it stops this view
    const restored = new Promise<void>((done) => canvas.addEventListener('webglcontextrestored', () => done(), { once: true }));
    onLost!(`${scene.meshes.length} meshes, ${countBuffers(scene)} buffers, ${engine.getLoadedTexturesCache().length} textures`, restored);
  };
  if (onLost) canvas.addEventListener('webglcontextlost', onContextLost);
  // Fires only once every fallback of an effect has failed.
  engine.onEffectErrorObservable.add(({ effect, errors }) => {
    const { name } = effect;
    // Babylon reports the error's stack. Firefox's stack leaves out the message, which holds
    // the compile log, so the log is taken from the WebGL pipeline context, where Babylon keeps it.
    const context = effect.getPipelineContext() as {
      vertexCompilationError?: string | null; fragmentCompilationError?: string | null; programLinkError?: string | null;
    } | null;
    const log = context?.vertexCompilationError ?? context?.fragmentCompilationError ?? context?.programLinkError;
    onError({
      shader: typeof name === 'string' ? name : String(name.vertex ?? name.spectorName ?? 'custom'),
      errors: log && !errors.includes(log) ? `${log}\n${errors}` : errors,
      gpu: engine.getGlInfo().renderer,
    });
  });
  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true; // nothing in the scene is picked with the pointer
  // What is cut out (the trees) from near to far: they overlap many deep, and what is behind a
  // tree already drawn is skipped. Babylon's own order is by material.
  scene.setRenderingOrder(0, null, RenderingGroup.frontToBackSortCompare, null);
  scene.clearColor = new Color4(0.55, 0.72, 0.92, 1);
  // Haze: the ground fades into the sky well before the cameras' far end (cameras.ts), so the world's
  // terrain (worldTerrain.ts) has no visible edge.
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogStart = 6000;
  scene.fogEnd = 11500;
  scene.fogColor = new Color3(0.55, 0.72, 0.92);
  // The flying area's edge fades to a paler sky colour.
  const boundary = createBoundary(scene, new Vector3(0.75, 0.83, 0.93));
  const sun = createSun(scene);
  const builds = createBuildQueue(), frameRoom = createFrameRoom();
  const world = createWorldTerrain(scene, builds, (covered) => field?.showFallbackGround(!covered));
  const farMountains = createFarMountains(scene);
  const worldTrees = createWorldTrees(scene, builds);
  const worldBuildings = createWorldBuildings(scene, builds);
  const worldPiers = createWorldPiers(scene, builds);
  const worldTunnels = createWorldTunnels(scene, builds);
  const worldAeroways = createWorldAeroways(scene, builds, (box) => [...(field?.ground ?? []), ...world.groundIn(box)], worldPiers);
  // The place preview's markers (developers only): left out of the game's own build.
  const previewMarkers = import.meta.env.DEV ? createPreviewMarkers(scene) : undefined;
  const rings = ringsAsked() ? createDistanceRings(scene) : undefined;
  // What the trees cost, per pass (developers: ?debug=1).
  let treeStats: { dispose(): void } | undefined, stopped = false;
  if (debug) {
    import('./treeStats').then(({ createTreeStats }) => {
      if (!stopped) treeStats = createTreeStats(scene, () => field?.trees ?? NO_MESHES, (shown) => field?.showTrees(shown));
    }).catch(reportAsyncError);
  }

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
  let field: Field | undefined, airfieldAids: AirfieldAids | undefined, fieldMap: FieldMap | undefined, scenery: SceneryDetail, season: Season;
  // Ultra: textures seen aslant (the ground, runways) stay sharp farther away.
  const SHARP = 16, usual = new WeakMap<BaseTexture, number>();
  const sharpenOne = (texture: BaseTexture) => {
    if (!usual.has(texture)) usual.set(texture, texture.anisotropicFilteringLevel);
    const own = usual.get(texture)!;
    texture.anisotropicFilteringLevel = scenery === 'ultra' && own > 1 ? SHARP : own;
  };
  const sharpen = () => { for (const texture of scene.textures) sharpenOne(texture); };
  // Once whoever makes it has set its own level.
  scene.onNewTextureAddedObservable.add((texture) => { queueMicrotask(() => sharpenOne(texture)); });
  /** The map's scenery being built, a little a frame: only behind the menu, where nobody sees that it is not there yet. */
  let unfinished: Generator<void, Field> | undefined;
  /** What is built of it cannot be taken away, only the whole. */
  function takeField() {
    const half = unfinished;
    unfinished = undefined;
    if (half) try { field = atOnce(half); } catch (e) { reportAsyncError(e); }
    const made = field;
    field = undefined;
    return made;
  }
  /** The map that could not be built: asked for again it is built at once, so that who asks is told. */
  let failed: string | undefined;
  function dropMap(map?: FieldMap) {
    unfinished = fieldMap = undefined;
    failed = map?.id;
  }
  /** What is left of it, now. */
  function finishField(map = fieldMap) {
    if (!unfinished) return;
    let made: Field;
    try { made = atOnce(unfinished); } catch (e) { dropMap(map); throw e; }
    putField(made);
  }
  function putField(made: Field) {
    unfinished = failed = undefined;
    field = made;
    if (world.coversOrigin) field.showFallbackGround(false);
    field.setSeason(season); // it may have turned meanwhile
    applyDebugLayers();
    settled = 0;
  }
  /** The map's scenery as it was before its detail changed: in sight until the new one can be drawn, which waits for its shaders and trees. */
  let before: { drop(): void; until: number } | undefined;
  function dropBefore() {
    before?.drop();
    before = undefined;
  }
  /** Not made in setMap: a field keeps it, and with it all that setMap's own functions keep, so each field the one before it. */
  const skipTrees = (box: Parameters<typeof worldTrees.setSkip>[0]) => { worldTrees.setSkip(box); };
  function setMap(map: FieldMap, keep = false) {
    const seen = !unfinished, old = takeField(), aids = airfieldAids, drop = () => { old?.dispose(); aids?.dispose(); };
    if (!keep) dropBefore();
    if (keep && seen && !before) before = { drop, until: performance.now() + KEPT_MS };
    else drop(); // changed again before it could be drawn: what is in sight stays
    unsettle(); // also when its detail changed behind the menu
    ({ scenery, season } = getGraphics());
    world.setMap(map, scenery, season);
    farMountains.setMap(map, scenery === 'high' || scenery === 'ultra');
    sharpen();
    worldTrees.setMap(map, scenery, season);
    worldBuildings.setMap(map, scenery);
    worldPiers.setMap(map, scenery);
    worldTunnels.setMap(map);
    worldAeroways.setMap(map, scenery);
    previewMarkers?.setMap(map);
    rings?.setMap(map);
    const steps = unfinished = buildField(scene, map, paint, scenery, season, world.water, world.baseTexture, skipTrees, builds);
    if (drawing || failed === map.id) finishField(map);
    else builds.addFirst(steps, function* () {
      while (steps === unfinished) { // not when another map was asked for
        try {
          const { done, value } = steps.next();
          if (done) return putField(value);
        } catch (e) {
          dropMap(map);
          return reportAsyncError(e);
        }
        yield;
      }
    });
    airfieldAids = createAirfieldAids(scene, map, scenery);
    fieldMap = map;
    sun.place(map, season);
    if (map !== pilotOf) placePilot(map);
  }
  /** Whether two maps are the same place but for the objects and roads on it, and the buildings they took away: another race's, or one moved in the track builder. */
  function sameButObjects(a: FieldMap, b: FieldMap) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof FieldMap>;
    return [...keys].every((k) => k === 'objects' || k === 'structures' || a[k] === b[k]) && (a.structures === b.structures
      || (a.structures.length === b.structures.length && a.structures.every((s, i) => {
        const o = b.structures[i];
        return s === o || ((s.removed || o.removed) && s.kind === o.kind && s.x === o.x && s.z === o.z);
      })));
  }
  function placePilot(map: FieldMap) {
    pilotOf = map;
    if (debugPilot) PILOT.set(debugPilot[0], heightAt(map, debugPilot[0], debugPilot[1]) + 1.7, debugPilot[1]);
    else PILOT.set(...map.pilot);
  }

  // The aircraft, drawn anew whenever it changes.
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
  let low: LowModel | undefined; // until the full model can be drawn
  let heli: HeliModel | undefined;
  let worn: LoadedModel['container'] | undefined; // the full model, as it was loaded
  let cabinSteps: Generator<void, Cabin> | undefined; // being built, a little a frame, behind the menu
  let shownLook = ''; // the aircraft shown (or loading), to keep it when asked for again
  function setAircraft(look: AirplaneLook) {
    training?.clearHighlight();
    ghost.invalidate();
    // Flying the aircraft parked behind the menu: it stays, model and all, not loaded again.
    const key = JSON.stringify(look);
    if (key === shownLook) return;
    shownLook = key;
    current = look;
    const load = ++loads; // also when this one has no model: the last one's may still be on its way
    cabinSteps?.return(undefined as never);
    cabinSteps = undefined;
    for (const child of plane.getChildMeshes()) {
      if (!shared.has(child.material as StandardMaterial)) child.material?.dispose();
      child.dispose();
    }
    cockpit?.dispose();
    cabin?.dispose();
    moving?.dispose();
    low?.dispose();
    heli?.dispose();
    worn?.dispose(); // or the scene keeps it, with all its shapes, for as long as the page is open
    cockpit = cabin = moving = low = heli = worn = undefined;
    if (look.heli) heli = buildHeli(scene, plane, look.heli);
    if (drawing) standIn(look);
    if (look.cockpit.cabin) {
      const steps = cabinSteps = buildCabin(scene, plane, look.cockpit.width, COCKPIT_LAYER, !!heli, look.cockpit.panelX);
      if (drawing) putCabin(atOnce(steps), look);
      else builds.addFirst(steps, function* () {
        while (steps === cabinSteps) { // not when another aircraft was picked
          const { done, value } = steps.next();
          if (done) return putCabin(value, look);
          yield;
        }
      });
    }
    ownParts();
    loadModel(look.model, load).catch(reportAsyncError);
    shadowCasters = undefined;
    cover?.changed();
  }

  const ownParts = () => drawOwnParts(scene, current && ownDepth(current) ? plane.getChildMeshes() : []);
  function putCabin(made: Cabin, look: AirplaneLook) {
    cabinSteps = undefined;
    cabin = made;
    cabin.node.position.set(...look.cockpit.eye);
    ownParts();
    cover?.changed();
  }
  /** What shows until the aircraft's model does. Behind the menu it is not made: the model is mostly there before Fly. */
  function standIn(look: AirplaneLook) {
    const file = flyableModel(look.model);
    if (file) low = buildLowModel(scene, plane, file, !heli);
    if (heli && low) heli.wear(low.rotors);
    if (!low?.cockpit) plainCockpit(look);
  }
  /** A cockpit for an aircraft with none of its own. */
  function plainCockpit(look: AirplaneLook) {
    if (look.cockpit.cabin || look.quad || heli || cockpit) return;
    cockpit = buildCockpit(look.cockpit.width);
    cockpit.position.set(...look.cockpit.eye);
  }

  const ghost = createGhost(scene, plane, (mesh) => mesh.name === PROP_DISC);

  /** The aircraft's meshes seen from outside: what casts its shadow. Undefined when changed. */
  let shadowCasters: AbstractMesh[] | undefined;
  /** Which trees are models in flight, and which of them the cockpit hides. */
  const treeFocus = createTreeFocus(focusAsked());
  let cover: ReturnType<typeof createCockpitCover> | undefined;
  function moves(node: Node | null): boolean { return !!node && node !== plane && (isMovingPart(node.name) || moves(node.parent)); }
  const castsShadow = (mesh: AbstractMesh) =>
    mesh.layerMask !== COCKPIT_LAYER && mesh.name !== PROP_DISC;

  const OWN_DEPTH_MODELS = new Set(AIRCRAFT.flatMap(({ flight }) => (flight && ownDepth(flight.look) ? [flight.look.model] : [])));
  /** An RC aircraft's parts are drawn in a depth range of their own, decided before its shaders are made. */
  const loadForFlight = (name: string) => loadAircraftModel(scene, name, 'flight', ({ materials }) => { if (OWN_DEPTH_MODELS.has(name)) drawInOwnDepth(materials); });
  /** A model loaded before its aircraft is flown, not in the scene yet: the one shown in the start menu. */
  let ahead: { name: string; model: Promise<LoadedModel> } | undefined;
  function prepareModel(name: string) {
    if (name === current?.model || name === ahead?.name) return;
    ahead?.model.then((m) => m.container.dispose(), () => {});
    const next = ahead = { name, model: loadForFlight(name) };
    // Its shaders too. Failed: loaded again when flown, which reports it.
    next.model.then((m) => m.ready(), () => { if (ahead === next) ahead = undefined; });
  }
  function takeModel(name: string) {
    if (ahead?.name !== name) return loadForFlight(name);
    const { model } = ahead;
    ahead = undefined;
    return model;
  }

  /** Puts the aircraft's 3D model in the place of its low detail once it can be drawn; keeps that if it fails. */
  let loads = 0;
  /** The longest a loaded model waits for its shaders before it shows, ms. */
  const SHADERS_MS = 20_000;
  async function loadModel(name: string, load: number) {
    let loaded: LoadedModel;
    try {
      loaded = await takeModel(name);
      // Its shaders first, or nothing shows meanwhile. One that never compiles: the rest of it is drawn.
      await Promise.race([loaded.ready('low'), new Promise((resolve) => { setTimeout(resolve, SHADERS_MS); })]);
    } catch (e) {
      if (!scene.isDisposed) reportMissing(`model ${name}`, e);
      return;
    }
    const model = loaded.container;
    if (load !== loads || scene.isDisposed) return model.dispose(); // another aircraft was picked meanwhile
    model.addAllToScene();
    worn = model;
    // The loader's root node turns glTF's right-handed axes into the scene's.
    for (const node of model.rootNodes) node.parent = plane;
    const nodes = [...model.transformNodes, ...model.meshes];
    if (heli) heli.wear(nodes);
    else moving = moveParts(scene, plane, nodes);
    if (current && ownDepth(current)) drawOwnParts(scene, plane.getChildMeshes()); // the propellers' discs
    ghost.invalidate();
    for (const material of model.materials) {
      // The windows lie a hair off the fuselage: drawn in front of it however far away.
      if (material.name === 'glass') inFront(material);
      material.freeze();
    }
    // The windows are dark from outside; from the cockpit the pilot looks out through them.
    // A quad's canopy and camera (outside_*) would block the view of the FPV camera among them.
    // Its camera is modelled level: tilted here to the angle it is set to.
    const tilt = current?.cockpit.fpv?.tilt ?? 0;
    for (const mesh of model.meshes) {
      if (mesh.material?.name === 'glass' || mesh.name.startsWith('outside_')) mesh.layerMask = EXTERIOR_LAYER;
      else if (mesh.name.startsWith('cockpit_')) mesh.layerMask = COCKPIT_LAYER;
    }
    for (const node of nodes) if (FPV_CAMERA.includes(node.name)) node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Right(), -tilt);
    // A model with a cockpit of its own takes the place of the plain one.
    if (model.meshes.some((m) => m.layerMask === COCKPIT_LAYER)) {
      cockpit?.dispose();
      cockpit = undefined;
    } else if (current) plainCockpit(current);
    // The rest, one draw per material and layer; the parts found by name stay apart.
    mergeStillParts(plane, model.meshes, ({ name }) => isMovingPart(name) || HIGHLIGHTED_PARTS.has(name) || FPV_CAMERA.includes(name));
    training?.clearHighlight();
    low?.dispose();
    low = undefined;
    shadowCasters = undefined;
    cover?.changed();
  }

  /**
   * Cockpit around the pilot's eye, in units of its inner width w: instrument panel, sills,
   * floor, roof and pillars. The gaps between them are the windscreen and side windows.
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
    // Closed below the windows, so looking down or back does not see through the aircraft.
    const floor = sill - 0.5 * w; // the sills' bottom
    box('floor', [w + 2 * t, t, depth + 2 * t], [0, floor - t / 2, midZ], panel, node);
    box('firewall', [w + 2 * t, 0.1 * w, t], [0, floor + 0.05 * w, front], panel, node);
    box('rearWall', [w + 2 * t, sill - floor, t], [0, (sill + floor) / 2, back - t / 2], panel, node);
    box('roof', [w + 2 * t, t, depth], [0, roof, midZ], frame, node);
    box('bow', [w, t, t], [0, roof - t, front], frame, node); // top of the windscreen
    for (const mesh of node.getChildMeshes()) mesh.layerMask = COCKPIT_LAYER;
    return node;
  }

  let solidAt: SolidAt = () => false, floorAt: FloorAt = (x, z) => raceGround(x, z);
  let windAt: ((point: Vec3) => Vec3) | undefined;
  const sockWind = () => airfieldAids?.windsockAt && windAt?.(airfieldAids.windsockAt);
  const main = createCameraRig(scene, plane, () => current, 'camera', (x, z, below) => floorAt(x, z, below), (x, y, z) => solidAt(x, y, z));
  const goggles = createGoggles(scene, main.camera);
  const occlusion = createAmbientOcclusion(scene), fxaa = createFxaa(scene);
  // Immersive VR: the headset's camera rides on a seat placed for the view (cameras.ts).
  let vr: WebXRCamera | null = null;
  let vrSession: WebXRSessionManager | null = null;
  let vrFoveation = VR_FOVEATION; // as enterVr set it
  let vrRecentre = false;
  const vrSeat = new TransformNode('vr-seat', scene);
  let vrPanels: XrPanels | null = null;
  let vrPanelsFrame: VrPanelsFrame = { rows: [] };
  let vrInput: WebXRInput | null = null;
  let vrPointed: number | null = null;
  let vrRemotesShown = true;
  let vrGlow: ReturnType<typeof createRemoteGlow> | null = null;
  /** The eyes in the world; never lower than this over the ground, m at the player's full size. */
  const vrEye = new Vector3();
  const VR_EYE_FLOOR = 0.1;
  /** xr-standard: the grip is the second button (it moves boards in VR: xrPanels.ts). */
  const XR_GRIP = 1;
  /** The remotes' pointing rays, kept from frame to frame. */
  const vrRays: Ray[] = [];
  const vrSeatInverse = new Matrix(), vrFocus = new Vector3(), vrHead = new Vector3();
  /** The headset back to the seat: no offset, facing ahead; the head's tilt is kept. */
  function recentreHead(camera: WebXRCamera) {
    const tilt = camera.rotationQuaternion.toEulerAngles();
    camera.position.setAll(0);
    Quaternion.RotationYawPitchRollToRef(0, tilt.x, tilt.z, camera.rotationQuaternion);
  }
  let freeCam: ArcRotateCamera | undefined;
  let freeCamActive = false;
  let look: Look = lookAhead();
  const debugLayers: DebugLayers = {
    trees: true, streets: true, buildings: true, runways: true, worldTerrain: true, markers: false, wireframe: false, fog: true,
  };
  function applyDebugLayers() {
    field?.showTrees(debugLayers.trees);
    field?.showStreets(debugLayers.streets);
    worldTrees.setEnabled(debugLayers.trees && debugLayers.worldTerrain);
    field?.showBuildings(debugLayers.buildings);
    worldBuildings.setEnabled(debugLayers.buildings && debugLayers.worldTerrain);
    worldPiers.setEnabled(debugLayers.buildings && debugLayers.worldTerrain);
    worldTunnels.setEnabled(debugLayers.buildings && debugLayers.worldTerrain);
    field?.showRunways(debugLayers.runways);
    airfieldAids?.setVisible(debugLayers.runways);
    worldAeroways.setEnabled(debugLayers.runways && debugLayers.worldTerrain);
    world.setEnabled(debugLayers.worldTerrain);
    previewMarkers?.setVisible(debugLayers.markers);
    scene.forceWireframe = debugLayers.wireframe;
    scene.fogEnabled = debugLayers.fog;
  }
  function ensureFreeCam(target?: Vec3): ArcRotateCamera {
    if (!freeCam) {
      const [tx, ty, tz] = target ?? [0, 0, 0];
      freeCam = new ArcRotateCamera('previewCam', -Math.PI / 2, Math.PI / 3, 520, new Vector3(tx, ty, tz), scene);
      freeCam.minZ = 0.5;
      freeCam.maxZ = 20000;
      freeCam.lowerRadiusLimit = 8;
      freeCam.upperRadiusLimit = 12000;
      freeCam.lowerBetaLimit = 0.05;
      freeCam.upperBetaLimit = Math.PI / 2 - 0.02;
      freeCam.inputs.clear();
    } else if (target) {
      freeCam.setTarget(new Vector3(target[0], target[1], target[2]));
      freeCam.alpha = -Math.PI / 2;
      freeCam.beta = Math.PI / 3;
      freeCam.radius = 520;
    }
    return freeCam;
  }
  // Custom orbit/pan/zoom controller for the dev free camera (avoids browser Ctrl+wheel zoom
  // and Babylon's tree-shaken input side effects).
  let dragMode: 'orbit' | 'pan' | null = null;
  let dragX = 0, dragY = 0;
  let pointerClaim: ((e: PointerEvent) => boolean) | null = null;
  const onPointerDown = (e: PointerEvent) => {
    if (!freeCamActive || !freeCam || pointerClaim?.(e)) return;
    if (e.button === 0 && !e.shiftKey && !e.ctrlKey) dragMode = 'orbit';
    else if (e.button === 2 || e.button === 1 || (e.button === 0 && (e.shiftKey || e.ctrlKey))) dragMode = 'pan';
    else return;
    dragX = e.clientX;
    dragY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!freeCamActive || !freeCam || !dragMode) return;
    const dx = e.clientX - dragX, dy = e.clientY - dragY;
    dragX = e.clientX;
    dragY = e.clientY;
    if (dragMode === 'orbit') {
      freeCam.alpha -= dx * 0.005;
      freeCam.beta = Math.max(0.05, Math.min(Math.PI / 2 - 0.02, freeCam.beta - dy * 0.005));
    } else {
      // Pan along the horizontal ground plane (x, z) proportional to camera distance.
      const scale = Math.max(0.05, freeCam.radius * 0.0016);
      const fwdX = -Math.cos(freeCam.alpha), fwdZ = -Math.sin(freeCam.alpha);
      const rightX = -fwdZ, rightZ = fwdX;
      freeCam.target.x += (dx * rightX + dy * fwdX) * scale;
      freeCam.target.z += (dx * rightZ + dy * fwdZ) * scale;
    }
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!dragMode) return;
    dragMode = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  };
  const onWheel = (e: WheelEvent) => {
    if (!freeCamActive || !freeCam) return;
    e.preventDefault();
    const factor = Math.exp(e.deltaY * 0.0012);
    freeCam.radius = Math.max(8, Math.min(12000, freeCam.radius * factor));
  };
  const onContextMenu = (e: MouseEvent) => {
    if (freeCamActive) e.preventDefault();
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContextMenu);
  // The radio's small video shows near trees and houses only.
  const radio = createRadioScreen(
    scene, plane, () => current, main, (mesh, eye) => !!field && (field.isTreeModel(mesh) || field.tileBeyond(mesh, eye.x, eye.z, RADIO_TILES)),
    (x, z, below) => floorAt(x, z, below), (x, y, z) => solidAt(x, y, z),
  );
  let trainingQuality: SceneryDetail = getGraphics().scenery;
  let training: ReturnType<typeof createTrainingVisuals> | undefined;
  let trainingMarkers: readonly TrainingMarker[] = [];
  let trainingCallout: PartCallout | null = null;
  let trainingTag = '';
  const raceGround = (x: number, z: number) => (fieldMap ? heightAt(fieldMap, x, z) : 0);
  /** Made with the first race: its glow and materials cost memory and start-up time. */
  let race: RaceVisuals | undefined;
  /**
   * What casts the scenery's kept shadows (sceneryShade.ts): the field's houses and trees, a
   * race's gates, which stand still as they do, and the streamed world's trees and buildings.
   * Its version changes with any of them (a world tile built or dropped).
   */
  let shadeField = NaN, shadeRace = NaN, shadeTrees = NaN, shadeBuildings = NaN, shadeAirliners = NaN, shadeVersion = 0;
  const NO_CASTERS: Casters = { trees: [], buildings: [] };
  const withGates = {
    casters(): Casters {
      const own = field?.casters() ?? NO_CASTERS;
      const farTrees = worldTrees.casters(), farBuildings = [...worldBuildings.casters(), ...worldAeroways.casters()];
      const gates = race?.casters ?? [];
      if (!gates.length && !farTrees.length && !farBuildings.length) return own;
      return { ...own, trees: farTrees.length ? [...own.trees, ...farTrees] : own.trees, buildings: [...own.buildings, ...gates, ...farBuildings] };
    },
    get version() {
      const f = field?.version ?? -1, gates = race?.version ?? -1;
      if (f !== shadeField || gates !== shadeRace || worldTrees.version !== shadeTrees || worldBuildings.version !== shadeBuildings || worldAeroways.version !== shadeAirliners) {
        shadeField = f;
        shadeRace = gates;
        shadeTrees = worldTrees.version;
        shadeBuildings = worldBuildings.version;
        shadeAirliners = worldAeroways.version;
        shadeVersion++;
      }
      return shadeVersion;
    },
  };
  const sceneryCasters = () => (field || race?.casters.length ? withGates : undefined);
  let raceTrack: RaceTrack | null = null;
  let raceStart = 0; // the pilot's start slot: the guide to the first gate starts there
  let raceNumbers = false;
  let raceProgress: RaceProgress = { next: -1, after: -1, missed: false };
  let raceLayers: RaceLayers = { gates: true, line: true };
  function showRace() {
    if (raceTrack && !race) {
      race = createRaceVisuals(scene, main.camera, trainingQuality, raceGround);
      race.setLayers(raceLayers);
    }
    race?.setTrack(raceTrack, raceStart, raceNumbers);
    race?.setProgress(raceProgress);
  }

  // Frame costs for the performance reports. GPU time where timer queries exist (not on
  // desktop Chrome, which hides them).
  const counters = new SceneInstrumentation(scene);
  let timed = false;
  try {
    if (engine.getCaps().timerQuery) engine.captureGPUFrameTime(timed = true);
  } catch {
    timed = false; // measuring must never stop the game
  }
  const cost: FrameCost = { cpu: 0, sim: 0, scenery: 0, draws: 0, triangles: 0 };

  let lastFrame = performance.now();
  let drawing = true, covered = false;
  /** Behind the menu: how often all was found built and ready for the flight. From SETTLED on nothing more is done. */
  let settled = 0;
  /** Whether the map was found built and its shaders made since it, or the aircraft, was last changed. */
  let readied = false;
  let shadersAhead = createShadersAhead(scene);
  /** Since when nothing but files on their way is missing. */
  let filesSince: number | undefined;
  const unsettle = () => { settled = 0; readied = false; filesSince = undefined; shadersAhead = createShadersAhead(scene); };
  let packing = false, between = false;
  /** Some of what the flight needs, while it is not drawn. */
  function makeReady() {
    if (!readied) askStandIn(scene); // one at a time: what is built next to it goes on
    // Half built, they would be asked for shaders that they do not keep.
    const shaders = unfinished || cabinSteps ? 'waits' : shadersAhead(readied ? AHEAD_MS : AHEAD_STILL, !field), all = shaders === 'ready';
    // Only the field and the aircraft before it is ready: what the world hands the GPU would hold up the shaders, 0.8 s in Firefox.
    // Covered: a flight behind the settings whose view was made anew. No aircraft turns there, and the flight waits for all of it.
    if (readied || covered || unfinished || cabinSteps) builds.run(readied && !covered ? undefined : 'menu', TURNING_ROOM);
    const now = performance.now();
    if (shaders === 'files') filesSince ??= now;
    else if (shaders !== 'asking') filesSince = undefined;
    readied ||= all || (filesSince !== undefined && now - filesSince > FILES_MS);
    if (sceneryOnTheWay() || !field?.whole) settled = 0; // its trees and streets come last, and only while this goes on
    else if (all) settled++;
  }
  engine.runRenderLoop(() => {
    const graphics = getGraphics();
    const now = performance.now();
    // Frame-rate limit: skip this display refresh if the last frame was too recent. The 0.9
    // absorbs timing jitter, so a 60 limit on a 60 Hz screen still draws every refresh.
    if (graphics.fpsLimit && now - lastFrame < 900 / graphics.fpsLimit) return;
    const dt = (now - lastFrame) / 1000;
    lastFrame = now;

    // Also follows window resizes and moves to a screen with another pixel density.
    // The canvas's size only when supersampling: reading it can cost a layout.
    const long = graphics.renderScale !== 'auto' && graphics.renderScale > 1 ? Math.max(canvas.clientWidth, canvas.clientHeight) : 0;
    const level = 1 / pixelRatio(graphics.renderScale, undefined, long);
    if (engine.getHardwareScalingLevel() !== level) engine.setHardwareScalingLevel(level);

    setSteadyTrees(scene, graphics.steadyTrees);
    if (fieldMap && graphics.scenery !== scenery) setMap(fieldMap, true);
    if (graphics.scenery !== trainingQuality) {
      trainingQuality = graphics.scenery;
      training?.dispose();
      training = undefined;
      race?.dispose();
      race = undefined;
      showRace();
    }
    if (graphics.season !== season) {
      season = graphics.season;
      field?.setSeason(season);
      worldTrees.setSeason(season);
      if (fieldMap) sun.place(fieldMap, season);
    }

    const simStart = performance.now();
    const state = onFrame(dt);
    if (stopped) return; // by the game, in onFrame: too slow, it changes to a preset with other antialiasing, in a new view
    const simEnd = performance.now();
    if (before && (now > before.until || (field?.whole && (drawing ? scene.isReady() : settled >= SETTLED)))) dropBefore();
    if (!drawing && settled >= SETTLED) return;
    const { position, orientation } = state;

    plane.position.set(...position);
    plane.rotationQuaternion!.set(...orientation);
    if (fieldMap) boundary.update(getArea(), plane.position, raceGround);

    shadowCasters ??= plane.getChildMeshes().filter(castsShadow);
    if (freeCamActive && freeCam) {
      if (vr) { // the headset's seat where that camera is, turned as it is
        freeCam.getViewMatrix(true);
        freeCam.getWorldMatrix().decompose(undefined, vrSeat.rotationQuaternion!, vrSeat.position);
        vrSeat.computeWorldMatrix(true);
      }
      const eye = freeCam.globalPosition;
      world.update(dt, eye.x, eye.z, eye.y);
      farMountains.update(eye);
      worldTrees.update(dt, eye.x, eye.z);
      worldBuildings.update(dt, eye.x, eye.z);
      worldPiers.update(dt, eye.x, eye.z);
      worldTunnels.update(dt, eye.x, eye.z);
      worldAeroways.update(dt, eye.x, eye.z);
      airfieldAids?.update(eye, dt, sockWind());
      previewMarkers?.update(eye);
      rings?.update(eye, vr ?? freeCam);
      field?.update(eye, freeCam.target, vr ?? freeCam);
    } else {
      const shown = getView();
      // In VR the App lets the chase through only for a lesson that holds it (the comfort chase).
      const view = shown;
      main.update(view, dt, graphics.fov, state.crashed, look, buffetOf(state), state.onGround, !!vr);
      if (vr) {
        // The player's size there: the eyes and head movement scale with it.
        const scale = main.seat(vrSeat, view, vrRecentre, dt);
        const resized = !!vrSession && vrSession.worldScalingFactor !== scale;
        if (resized) vrSession!.worldScalingFactor = scale;
        // Sharp to its edges while a board of words is read, the flight held.
        const foveation = vrPanelsFrame.guide || vrPanelsFrame.menu ? 0 : VR_FOVEATION;
        if (vrSession && foveation !== vrFoveation) vrSession.fixedFoveation = vrFoveation = foveation;
        // Recentred before anything reads the head (the floor, the boards placed as they open).
        // Resized in the same frame, once more: the headset's next pose moves the head by the change of size.
        if (vrRecentre) recentreHead(vr);
        vrRecentre &&= resized;
        // The head lowered never takes the eyes under the ground (a whoop sat on the grass):
        // the seat rises instead.
        vrSeat.computeWorldMatrix(true);
        Vector3.TransformCoordinatesToRef(vr.position, vrSeat.getWorldMatrix(), vrEye);
        const floor = floorAt(vrEye.x, vrEye.z, plane.position.y) + VR_EYE_FLOOR * scale;
        if (vrEye.y < floor) vrSeat.position.y += floor - vrEye.y;
        const remotes = vrInput?.controllers ?? [];
        const gripped = (remote: (typeof remotes)[number]) => (remote.inputSource.gamepad?.buttons[XR_GRIP]?.value ?? 0) > 0.5;
        remotes.forEach((remote, i) => {
          remote.motionController?.rootMesh?.setEnabled(vrRemotesShown || gripped(remote)); // no model till it is loaded
          const ray = vrRays[i] ??= new Ray(Vector3.Zero(), Vector3.Forward());
          remote.getWorldPointerRayToRef(ray);
          ray.direction.normalize();
        });
        // In the comfort chase the lesson's card sits by the aircraft: its direction from the head.
        let focus: { yaw: number; pitch: number } | undefined;
        if (view === 'chase') {
          vrSeat.getWorldMatrix().invertToRef(vrSeatInverse);
          Vector3.TransformCoordinatesToRef(plane.position, vrSeatInverse, vrFocus);
          vrFocus.subtractInPlace(vr.position);
          focus = { yaw: Math.atan2(vrFocus.x, vrFocus.z), pitch: Math.atan2(vrFocus.y, Math.hypot(vrFocus.x, vrFocus.z)) };
        }
        vrPointed = vrPanels?.update(vrPanelsFrame, scale, vr.position, vr.rotationQuaternion.toEulerAnglesToRef(vrHead).y, vrRays.slice(0, remotes.length),
          remotes.map(gripped), focus, remotes) ?? null;
        // After the boards: the card's copies of the remotes are made from unlit ones.
        const lessonRemotes = vrPanelsFrame.card?.remotes;
        const models = remotes.flatMap(({ inputSource, motionController }) => (
          motionController?.rootMesh ? [{ hand: inputSource.handedness, root: motionController.rootMesh }] : [])); // none till it is loaded
        vrGlow?.update([...models, ...vrPanels?.remoteModels() ?? []], lessonRemotes && !lessonRemotes.sticks ? lessonRemotes.cues : []);
        // Near enough for the remotes in the hands, which shrink with the player (0.3 m ahead at full size).
        vr.minZ = Math.min(main.camera.minZ, VR_NEAR * scale);
        vr.maxZ = main.camera.maxZ;
        vr.layerMask = main.camera.layerMask; // both eyes in one pass (multiview.ts)
        for (const eye of vr.rigCameras) eye.layerMask = main.camera.layerMask;
      }
      const eye = main.camera.globalPosition;
      world.update(dt, eye.x, eye.z, eye.y);
      farMountains.update(eye);
      worldTrees.update(dt, eye.x, eye.z);
      worldBuildings.update(dt, eye.x, eye.z);
      worldPiers.update(dt, eye.x, eye.z);
      worldTunnels.update(dt, eye.x, eye.z);
      worldAeroways.update(dt, eye.x, eye.z);
      airfieldAids?.update(eye, dt, sockWind());
      previewMarkers?.update(eye);
      rings?.update(eye, vr ?? main.camera);
      let curve: Curve | undefined, hidden: Hidden | undefined;
      if (field?.modelTrees && !vr) {
        curve = treeFocus.update(dt, view, main.camera, plane, raceGround(eye.x, eye.z));
        const aboard = view === 'cockpit' && treeCover();
        if (aboard) hidden = (cover ??= createCockpitCover(scene, plane, (mesh) => mesh.name === PROP_DISC || moves(mesh))).update(dt, main.camera);
        else cover?.changed();
      }
      field?.update(eye, plane.position, vr ?? main.camera, curve, hidden);
    }
    const sceneryEnd = performance.now();
    sun.update(graphics.shadows, graphics.scenery === 'ultra', shadowCasters, plane.position, drawing ? sceneryCasters() : undefined, (freeCamActive && freeCam ? freeCam : main.camera).globalPosition, raceGround, !!vr);
    if (cabin && !freeCamActive && getView() === 'cockpit') cabin.update(state, dt);
    moving?.update(state);
    low?.update(state);
    heli?.update(state);
    // Keep the marker pools out of every camera's mesh scan until a lesson needs them.
    if (trainingMarkers.length || trainingCallout) {
      training ??= createTrainingVisuals(scene, plane, () => current, main.camera, trainingQuality);
    }
    training?.update(trainingMarkers, trainingCallout, dt, trainingTag, vr ? vrSeat : null);
    race?.update(dt);
    // FPV goggles (goggles.ts), not in VR nor the free camera; the radio's pass off with them, as in VR.
    const gogglesView = vr || freeCamActive ? 'off' : graphics.goggles;
    radio.update(vr || gogglesView !== 'off' ? null : getRadioScreen(), canvas, dt, graphics.fov, graphics.radioVideo);
    goggles.update(gogglesView);
    const wholePicture = !vr && graphics.goggles === 'off' ? (freeCamActive && freeCam) || main.camera : undefined;
    fxaa.update(graphics.antialias === 'fxaa' ? wholePicture : undefined);
    occlusion.update(graphics.scenery === 'ultra' ? wholePicture : undefined);
    if (!drawing) {
      // Not drawn where nobody sees it: only made ready. Not before the first frame's questions about the canvas, which would wait for it.
      if (!packing) preparePacking(scene);
      packing = true;
      if (readied) makeReady();
      else if (!between) {
        between = true;
        betweenFrames(() => {
          between = false; // also when it throws: on from the next frame
          if (drawing || readied || stopped) return false;
          const from = performance.now();
          makeReady();
          return between = performance.now() - from >= WORTH; // else it waits for something: the next frame is soon enough
        });
      }
      return;
    }
    scene.render();
    // Last, in what is left of the frame: it shows in the next one.
    const drawn = performance.now();
    const on = vr ? 'headset' : 'screen';
    builds.run(covered ? 'loading' : undefined, frameRoom(dt * 1000, drawn - now, on), on);
    const built = performance.now() - drawn;
    cost.cpu = drawn + built - now;
    cost.sim = simEnd - simStart;
    cost.scenery = sceneryEnd - simEnd + built;
    cost.draws = counters.drawCallsCounter.current;
    cost.triangles = scene.getActiveIndices() / 3;
    if (timed) cost.gpu = engine.getGPUFrameTimeCounter().lastSecAverage / 1e6; // ns
  });

  // Kept, not made each call: called for every marker every frame.
  const seen = new Vector3(), facing = new Vector3(), AHEAD = new Vector3(0, 0, 1), ABOVE = new Vector3(0, 1, 0);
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
    camera.getDirectionToRef(AHEAD, facing);
    if (Math.hypot(facing.x, facing.z) < 1e-3) camera.getDirectionToRef(ABOVE, facing);
    const dx = x - eye.x, dz = z - eye.z;
    out.bearing = Math.atan2(dx, dz) - Math.atan2(facing.x, facing.z);
    out.distance = Math.hypot(dx, dz);
    return out;
  }

  const resize = () => engine.resize();
  window.addEventListener('resize', resize);
  return {
    setAircraft(look) {
      if (JSON.stringify(look) !== shownLook) unsettle(); // its shaders
      setAircraft(look);
    },
    prepareModel,
    setMap(map, rebuild = false) {
      if (!rebuild && map === fieldMap) return placePilot(map); // built already, behind the menu or for the last flight
      const same = !rebuild && fieldMap && sameButObjects(map, fieldMap);
      if (same) finishField(); // half built behind the menu: gone on with, not built again for a race on it
      if (same && field && fieldMap) {
        unsettle();
        dropBefore();
        if (map.structures !== fieldMap.structures) field.setBuildings(map.structures);
        if (map.objects !== fieldMap.objects) field.setObjects(map.objects);
        fieldMap = map;
        return placePilot(map);
      }
      setMap(map);
      applyDebugLayers();
    },
    setTraining(markers, callout = null, tag = '') {
      trainingMarkers = markers;
      trainingCallout = callout;
      trainingTag = tag;
    },
    setRace(track, start = 0, numbers = false) {
      raceTrack = track;
      raceStart = start;
      raceNumbers = numbers;
      raceProgress = { next: -1, after: -1, missed: false };
      showRace();
    },
    setGhost(pose) {
      ghost.show(pose);
    },
    setRaceProgress(progress) {
      raceProgress = progress;
      race?.setProgress(progress);
    },
    setRaceLayers(layers) {
      raceLayers = layers;
      race?.setLayers(layers);
    },
    setLook(to) {
      look = to;
    },
    setVr(xr) {
      vr = xr?.camera ?? null;
      vrSession = xr?.sessionManager ?? null;
      vrFoveation = VR_FOVEATION;
      vrInput = xr?.input ?? null;
      vrPointed = null;
      vrRecentre = true;
      vrPanels?.dispose();
      vrPanels = xr ? createXrPanels(scene, vrSeat) : null;
      vrGlow?.dispose();
      vrGlow = xr ? createRemoteGlow(scene) : null;
      const camera = vr;
      if (!camera) return;
      camera.parent = vrSeat;
      radio.off(); // its cameras would be drawn in place of the headset's
      scene.activeCamera = camera;
    },
    recentreVr() {
      vrRecentre = true;
    },
    setVrPanels(frame) {
      vrPanelsFrame = frame;
    },
    setVrRemotes(shown) {
      vrRemotesShown = shown;
    },
    vrCarrying() {
      const ray = vrPanels?.carrying() ?? null;
      return ray === null ? null : vrInput?.controllers[ray]?.inputSource.handedness ?? null;
    },
    vrBoardsMoved: () => vrPanels?.moved() ?? false,
    putVrBoardsBack: () => vrPanels?.putBack(),
    vrPointed: () => vrPointed,
    setSolid(at, floor) { solidAt = at; floorAt = floor; },
    setWind(at) { windAt = at; },
    setPilot(at) {
      if (debugPilot) return; // a test spot stays put
      if (PILOT.x === at[0] && PILOT.y === at[1] && PILOT.z === at[2]) return;
      PILOT.set(at[0], at[1], at[2]);
      vrRecentre = true; // moved: the headset faces the aircraft again from there
    },
    setFreeCamera(on, resetTarget) {
      freeCamActive = on;
      dragMode = null;
      if (on) {
        const cam = ensureFreeCam(resetTarget);
        scene.activeCamera = vr ?? cam;
      } else {
        scene.activeCamera = vr ?? main.camera;
      }
    },
    resetFreeCamera(target, radius = 520) {
      const cam = ensureFreeCam(target ?? [0, 0, 0]);
      cam.setTarget(new Vector3(...(target ?? [0, 0, 0])));
      cam.alpha = -Math.PI / 2;
      cam.beta = Math.PI / 3;
      cam.radius = radius;
    },
    scene,
    setPointerClaim(claim) {
      pointerClaim = claim;
    },
    setDebugLayers(layers) {
      Object.assign(debugLayers, layers);
      applyDebugLayers();
    },
    cameraPosition() {
      const p = (freeCamActive && freeCam ? freeCam : main.camera).globalPosition;
      return [p.x, p.y, p.z];
    },
    screenPoint,
    cost: () => cost,
    info: () => ({ gpu: engine.getGlInfo().renderer, width: engine.getRenderWidth(), height: engine.getRenderHeight() }),
    fieldOfView: (view, changeDegrees) => (view === 'ground'
      ? groundFieldOfView(current, Vector3.Distance(PILOT, plane.position), changeDegrees)
      : fieldOfView(current, view, changeDegrees)) * (180 / Math.PI),
    orbitSign(clientX, clientY) {
      const { left, top, width, height } = canvas.getBoundingClientRect(), lens = main.camera.getProjectionMatrix().m;
      // The line of sight through that point, from the camera's own axes to the world's.
      const sight = new Vector3((2 * (clientX - left) / width - 1) / lens[0], (1 - 2 * (clientY - top) / height) / lens[5], 1);
      main.camera.getDirectionToRef(sight, facing);
      return orbitSign(main.camera.globalPosition, facing, plane.position, raceGround(plane.position.x, plane.position.z));
    },
    aim() {
      main.camera.getDirectionToRef(AHEAD, facing);
      return { fov: main.camera.fov, pitch: Math.atan2(facing.y, Math.hypot(facing.x, facing.z)) };
    },
    setDrawing(on) {
      drawing = on;
      if (!on) return;
      // What is not done yet, now: it is seen.
      try { finishField(); } catch (e) { reportAsyncError(e); }
      if (cabinSteps && current) putCabin(atOnce(cabinSteps), current);
      if (current && !worn && !low) {
        standIn(current);
        ownParts();
        shadowCasters = undefined;
        cover?.changed();
      }
    },
    setCovered(on) { covered = on; },
    readying: () => !drawing && !readied,
    // The scene last: it asks every mesh.
    sceneryWaits: () => !!unfinished || !!cabinSteps || sceneryOnTheWay() || !scene.isReady(),
    stop() {
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
      stopped = true;
      treeStats?.dispose();
      training?.dispose();
      race?.dispose();
      ghost.dispose();
      previewMarkers?.dispose();
      rings?.dispose();
      cover?.dispose();
      airfieldAids?.dispose();
      worldTrees.dispose();
      worldBuildings.dispose();
      worldPiers.dispose();
      worldTunnels.dispose();
      worldAeroways.dispose();
      world.dispose();
      farMountains.dispose();
      goggles.dispose();
      occlusion.dispose();
      engine.dispose();
      // Babylon's floating-origin matrix functions, shared by the whole page, went with it: the menu's turntable, if it still
      // draws, has them in its buffers and would throw. With no such scene left they change nothing.
      if (EngineStore.Instances.length) OverrideMatrixFunctions();
      // Stopped as it had just started: Babylon still decodes the lighting lookup when its shader is in, and that shader is gone.
      scene.postProcessManager.directRender = () => {};
    },
  };
}
