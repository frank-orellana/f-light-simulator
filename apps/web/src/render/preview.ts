// The start menu's aircraft on a turntable (one for the whole menu, see ui/turntable.ts): its 3D model, framed whole whatever its size (a
// 10 cm whoop or an 11 m tourer), turning slowly and turned by dragging. Its own small engine
// and scene, drawn only while turning or when something changes. Later the same turntable can
// stand in a VR menu.
import { reportAsyncError, reportMissing } from '../platform/errors';
import { Engine } from '@babylonjs/core/Engines/engine';
import { EngineStore } from '@babylonjs/core/Engines/engineStore';
import { OverrideMatrixFunctions } from '@babylonjs/core/Materials/floatingOriginMatrixOverrides';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { loadModel, type LoadedModel } from './modelLoad';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { registerBuiltInLoaders } from '@babylonjs/loaders/dynamic';
import type { AircraftSpec } from '@f-light/core/aircraft';
import { flyableModel } from '@f-light/core/model/flyable';
import { COCKPIT_LAYER } from './cameras';
import { drawFrames, renderScene } from './frames';
import { buildLowModel } from './lowModel';
import { compileBeside } from './shaderFences';
import { shareShaders } from './sameShaders';

registerBuiltInLoaders();

export interface Preview {
  show(aircraft: AircraftSpec): void;
  /** On a page or not: nothing is drawn while it is off. */
  setShown(on: boolean): void;
  /** Turns the view: yaw round the aircraft and pitch up or down, rad. */
  turn(yaw: number, pitch: number): void;
  /** Holds the turntable still while the user is dragging it. */
  hold(held: boolean): void;
  /** Under a full screen (the settings): it stands still, a model on its way still gets in. */
  setCovered(on: boolean): void;
  resize(): void;
  /** What a model still loading waits for, for the report of one that hangs. */
  waitsFor(): string;
  dispose(): Promise<void>;
}

/** The view starts from ahead and to the left, a little above. */
const START = { alpha: -2.2, beta: 1.15 };
const PITCH = { min: 0.25, max: 1.75 };
/** Room round the aircraft, as a share of the view. */
const MARGIN = 1.15;
/** Turntable spin speed (rad/s) and pause after the user turns it (ms). */
const SPIN = 0.25;
const PAUSE_MS = 2000;

/** onLoading: true while a model loads and its shaders build, for a loading screen meanwhile. */
export function createPreview(canvas: HTMLCanvasElement, onLoading: (loading: boolean) => void): Preview {
  // Its context is given back as the menu closes: a page may keep only so many, and past that the browser takes
  // the oldest, the game's own.
  // The page's first engine sets how precise Babylon's shared matrices are, the game's too: in 32 bits the cockpit shook far from a map's origin.
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false, loseContextOnDispose: true, useHighPrecisionMatrix: true }, true);
  compileBeside(engine);
  shareShaders(engine);
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0, 0, 0, 0); // the stage's gradient shows through
  scene.skipPointerMovePicking = true;
  const camera = new ArcRotateCamera('preview', START.alpha, START.beta, 1, Vector3.Zero(), scene);
  camera.fov = 0.6;
  const sky = new HemisphericLight('sky', Vector3.Up(), scene);
  sky.intensity = 0.7;
  sky.groundColor = new Color3(0.35, 0.4, 0.45);
  const sun = new DirectionalLight('sun', new Vector3(-0.4, -1, 0.6), scene);
  sun.intensity = 0.8;

  const holder = new TransformNode('aircraft', scene);
  let radius = 1;
  let shown = 0;
  /** Every model asked for, kept while the menu is open: shown again, it is there at once. */
  const models = new Map<string, Promise<LoadedModel>>();
  let onStage: LoadedModel['container'] | undefined;
  let seen = false;
  let dirty = true;
  /** A model on its way: the loading screen stays up till it is in and drawn. */
  let pending = false;
  let loading = false;
  const setLoading = (on: boolean) => {
    if (on === loading) return;
    loading = on;
    onLoading(on);
  };
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let held = false, covered = false;
  let pauseUntil = 0;
  let lastTime = 0;
  engine.onContextRestoredObservable.add(() => { dirty = true; }); // a lost context: Babylon has made everything again
  drawFrames(scene, () => {
    if (!seen || document.hidden) return; // the desktop app's frames go on with its window minimised
    const now = performance.now();
    const spinning = !reducedMotion?.matches && !loading && !pending && !held && !covered && now >= pauseUntil;
    if (spinning) {
      if (lastTime) {
        camera.alpha -= SPIN * Math.min((now - lastTime) / 1000, 0.1);
        dirty = true;
      }
      lastTime = now;
    } else {
      lastTime = 0;
    }
    if (!dirty) return;
    renderScene(scene);
    // Shaders and textures get ready over several frames, drawing nothing till then: draw again till they are.
    dirty = !scene.isReady();
    if (!dirty && !pending) setLoading(false);
  });

  const paint = (r: number, g: number, b: number, alpha = 1) => {
    const m = new StandardMaterial('paint', scene);
    m.diffuseColor = new Color3(r, g, b);
    m.specularColor = Color3.Black();
    m.alpha = alpha;
    return m;
  };
  const box = (size: [number, number, number], at: [number, number, number], material: StandardMaterial) => {
    const mesh = MeshBuilder.CreateBox('box', { width: size[0], height: size[1], depth: size[2] }, scene);
    mesh.position.set(...at);
    mesh.material = material;
    mesh.parent = holder;
  };

  /** An aircraft with no full model to show: in low detail, or none in the game (coming soon) in simple shapes. */
  function placeholder(a: AircraftSpec) {
    const file = a.flight && flyableModel(a.flight.look.model);
    if (file) {
      buildLowModel(scene, holder, file, false);
      // Only the pilot sees the cockpit.
      for (const mesh of holder.getChildMeshes()) if (mesh.layerMask === COCKPIT_LAYER) mesh.setEnabled(false);
      return;
    }
    const s = a.span;
    const body = paint(0.55, 0.6, 0.65);
    if (a.category === 'drone') {
      const arm = s / 2;
      box([s * 0.25, s * 0.08, s * 0.4], [0, 0, 0], body);
      for (const [x, z] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
        const disc = MeshBuilder.CreateDisc('prop', { radius: s * 0.22, sideOrientation: Mesh.DOUBLESIDE }, scene);
        disc.rotation.x = Math.PI / 2;
        disc.position.set((x * arm) / Math.SQRT2, s * 0.05, (z * arm) / Math.SQRT2);
        disc.material = paint(0.8, 0.85, 0.9, 0.35);
        disc.parent = holder;
        box([s * 0.04, s * 0.03, arm * 1.1], [(x * arm) / 2 / Math.SQRT2, 0, (z * arm) / 2 / Math.SQRT2], body);
      }
    } else if (a.category === 'helicopter') {
      box([s * 0.25, s * 0.3, s * 0.5], [0, 0, 0], body);
      box([s * 0.06, s * 0.06, s * 0.6], [0, s * 0.05, -s * 0.5], body);
      const rotor = MeshBuilder.CreateDisc('rotor', { radius: s / 2, sideOrientation: Mesh.DOUBLESIDE }, scene);
      rotor.rotation.x = Math.PI / 2;
      rotor.position.y = s * 0.25;
      rotor.material = paint(0.8, 0.85, 0.9, 0.3);
      rotor.parent = holder;
    } else {
      const l = s * 0.7, chord = s * 0.17, wing = paint(0.75, 0.78, 0.8);
      box([l * 0.13, l * 0.13, l], [0, 0, 0], body);
      box([s, chord * 0.12, chord], [0, l * 0.08, 0.08 * l], wing);
      box([s * 0.36, chord * 0.08, chord * 0.6], [0, 0.02 * l, -0.46 * l], wing);
      box([chord * 0.08, l * 0.2, chord * 0.6], [0, 0.12 * l, -0.46 * l], wing);
    }
  }

  /** Points the camera at the aircraft's middle, far enough back to see all of it. */
  function frame() {
    if (!holder.getChildren().length) return fit(); // still loading: nothing to frame
    const { min, max } = holder.getHierarchyBoundingVectors(true);
    camera.target = min.add(max).scale(0.5);
    radius = Math.max(max.subtract(min).length() / 2, 0.01);
    fit();
  }
  function fit() {
    const aspect = engine.getAspectRatio(camera);
    // The narrower of the two: the vertical field of view on a wide stage, else the horizontal.
    const half = Math.min(camera.fov / 2, Math.atan(Math.tan(camera.fov / 2) * aspect));
    camera.radius = (radius * MARGIN) / Math.sin(half);
    camera.minZ = camera.radius / 100;
    camera.maxZ = camera.radius * 10;
    dirty = true;
  }

  function clear() {
    if (onStage) for (const node of onStage.rootNodes) node.parent = null; // first: the container warns of parents that are not its own
    onStage?.removeAllFromScene();
    onStage = undefined;
    for (const child of holder.getChildren()) child.dispose(false, true);
  }
  function modelOf(name: string) {
    let model = models.get(name);
    if (!model) {
      model = loadModel(scene, name, 'preview');
      models.set(name, model);
      model.catch(() => models.delete(name)); // tried again next time
    }
    return model;
  }

  return {
    show(aircraft) {
      const load = ++shown;
      clear();
      camera.alpha = START.alpha;
      camera.beta = START.beta;
      pauseUntil = 0;
      lastTime = 0;
      const model = aircraft.flight?.look.model;
      // Coming soon: simple shapes. Else nothing, under the loading screen, till it is in.
      if (!model) placeholder(aircraft);
      pending = !!model;
      setLoading(true);
      frame();
      if (!model) return;
      void modelOf(model).then(({ container, ready }) => {
        if (load !== shown) return; // another aircraft was picked meanwhile
        onStage = container;
        container.addAllToScene();
        for (const node of container.rootNodes) node.parent = holder;
        // Only the pilot sees the cockpit: its window frame would stand over the painted windows.
        for (const mesh of container.meshes) if (mesh.name.startsWith('cockpit_')) mesh.setEnabled(false);
        ready().catch(reportAsyncError);
      }, (e: unknown) => {
        if (scene.isDisposed) return;
        reportMissing(`model ${model}`, e);
        if (load === shown) placeholder(aircraft); // its low detail, then
      }).finally(() => {
        if (load !== shown) return;
        pending = false;
        frame();
      });
    },
    turn(yaw, pitch) {
      camera.alpha -= yaw;
      camera.beta = Math.min(PITCH.max, Math.max(PITCH.min, camera.beta - pitch));
      pauseUntil = performance.now() + PAUSE_MS;
      dirty = true;
    },
    hold(on) {
      held = on;
      if (!on) pauseUntil = performance.now() + PAUSE_MS;
    },
    setCovered(on) { covered = on; },
    resize() {
      engine.resize();
      fit();
    },
    waitsFor: () => (pending ? 'its files' : 'its first picture'),
    setShown(on) {
      seen = on;
      dirty = true;
      lastTime = 0;
    },
    async dispose() {
      shown++;
      engine.stopRenderLoop();
      // Closed while a model loads: Babylon would go on building it, and decoding its lighting
      // lookup, with an engine that is gone, and throw. Both end first.
      await Promise.allSettled(models.values());
      const lookup = scene.environmentBRDFTexture;
      // A lost context or failed lookup must not keep a closed preview alive forever.
      const deadline = performance.now() + 2000;
      while (lookup && !lookup.isReady() && !scene.isDisposed && performance.now() < deadline) await new Promise((r) => setTimeout(r, 16));
      engine.dispose();
      // Babylon (9.38) puts back its floating-origin matrix functions, shared by the whole page,
      // when the last scene of *an* engine goes: this one's. The game's scene still draws
      // relative to its camera, so they go back in while any such scene is left.
      if (EngineStore.Instances.some((e) => e.scenes.some((s) => s.floatingOriginMode))) OverrideMatrixFunctions();
    },
  };
}
