import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AirplaneLook } from '@f-light/core/aircraft';
import type { AircraftState } from '@f-light/core/flightModel';
import type { FovView, GraphicsSettings, RenderScale } from '@f-light/core/settings';

/** ground: standing beside the runway; onboard: camera on top of the fuselage; chase: follows behind. */
export const VIEWS = ['ground', 'cockpit', 'onboard', 'chase'] as const;
export type View = typeof VIEWS[number];
export const nextView = (view: View) => VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];

/** A shader that failed to compile, with what is needed to debug it. */
export interface ShaderFailure { shader: string; errors: string; gpu: string }

export interface Renderer {
  setAircraft(look: AirplaneLook): void;
  /** The field of view drawn for a view with this change applied, in degrees. */
  fieldOfView(view: FovView, changeDegrees: number): number;
  stop(): void;
}

/**
 * Canvas pixels per CSS pixel. 'auto' draws one pixel per CSS pixel, as before these
 * settings existed; a percentage is of the screen's native (device) resolution.
 */
export function pixelRatio(scale: RenderScale, devicePixelRatio = window.devicePixelRatio || 1) {
  return scale === 'auto' ? 1 : scale * devicePixelRatio;
}

const DEG = Math.PI / 180;

/**
 * Draws one aircraft. onFrame advances the simulation and returns what to draw.
 * onError runs when a shader fails to compile, e.g. a stale cached copy served HTML.
 * Graphics settings are read every frame, except antialias: changing it needs a new
 * canvas, so the caller restarts the renderer.
 */
export function startRenderer(
  canvas: HTMLCanvasElement,
  onFrame: (elapsed: number) => AircraftState,
  getView: () => View,
  onError: (failure: ShaderFailure) => void,
  getGraphics: () => GraphicsSettings,
): Renderer {
  const engine = new Engine(canvas, getGraphics().antialias);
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
  scene.clearColor = new Color4(0.55, 0.72, 0.92, 1);
  new HemisphericLight('sun', new Vector3(0.3, 1, -0.2), scene);

  const paint = (name: string, r: number, g: number, b: number) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = new Color3(r, g, b);
    m.specularColor = Color3.Black();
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

  const ground = MeshBuilder.CreateGround('grass', { width: 2000, height: 2000 }, scene);
  ground.material = paint('grass', 0.25, 0.45, 0.2);
  box('runway', [8, 0.02, 120], [0, 0.01, 0], paint('asphalt', 0.3, 0.3, 0.32));

  // Landmarks give a sense of height and distance.
  const pole = paint('pole', 0.9, 0.5, 0.1);
  for (let z = -100; z <= 200; z += 25) {
    box('poleL', [0.4, 3, 0.4], [-15, 1.5, z], pole);
    box('poleR', [0.4, 3, 0.4], [15, 1.5, z], pole);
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
  function setAircraft(look: AirplaneLook) {
    current = look;
    for (const child of plane.getChildMeshes()) {
      if (!shared.has(child.material as StandardMaterial)) child.material?.dispose();
      child.dispose();
    }
    cockpit?.dispose();
    const { span, length: l, chord, wingY } = look;
    const body = paint('fuselage', ...look.fuselage);
    const wing = paint('wing', ...look.wing);
    const trim = paint('trim', ...look.trim);
    box('fuselage', [0.14, 0.14, l], [0, 0, 0], body, plane);
    box('wing', [span, 0.03, chord], [0, wingY, 0.08 * l], wing, plane);
    box('tailplane', [span * 0.36, 0.02, chord * 0.6], [0, 0.02, -0.46 * l], trim, plane);
    box('fin', [0.02, 0.22, chord * 0.6], [0, 0.13, -0.46 * l], trim, plane);
    box('gear', [0.3, 0.12, 0.05], [0, -0.12, 0.15 * l], dark, plane);
    cockpit = buildCockpit(look.cockpit.width);
    cockpit.position.set(...look.cockpit.eye);
  }

  /**
   * Cockpit around the pilot's eye, in units of its inner width w: instrument panel, sills,
   * roof and pillars. The gaps between them are the windscreen and side windows.
   * Only shown in cockpit view.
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
    return node;
  }

  const camera = new UniversalCamera('camera', new Vector3(-12, 1.7, -30), scene);
  camera.minZ = 0.05;
  camera.maxZ = 3000;
  camera.inputs.clear(); // the sim drives the camera

  /** Free camera at from, looking at target, horizon level. */
  function lookAt(from: Vector3, target: Vector3) {
    camera.rotationQuaternion = null as unknown as Quaternion;
    camera.updateUpVectorFromRotation = false;
    camera.upVector.set(0, 1, 0);
    camera.position.copyFrom(from);
    camera.setTarget(target);
  }

  /** Camera fixed to the aircraft at a body-frame offset, tilted down by pitchDown (rad). */
  function mounted(offset: Vector3, pitchDown: number) {
    plane.computeWorldMatrix(true);
    camera.position = Vector3.TransformCoordinates(offset, plane.getWorldMatrix());
    // multiply() applies the tilt in the aircraft's own frame.
    camera.rotationQuaternion = plane.rotationQuaternion!.multiply(Quaternion.RotationAxis(Vector3.Right(), pitchDown));
    camera.updateUpVectorFromRotation = true; // bank with the aircraft
  }

  // Chase camera: smoothed, follows the heading only, so pitch and roll show on the model.
  const chaseAt = new Vector3();
  const heading = new Vector3(0, 0, 1);
  let chasing = false;
  function chase(dt: number, look: AirplaneLook) {
    const forward = Vector3.TransformNormal(new Vector3(0, 0, 1), plane.computeWorldMatrix(true));
    const flat = new Vector3(forward.x, 0, forward.z);
    if (flat.lengthSquared() > 0.01) heading.copyFrom(flat.normalize()); // keep it when going straight up or down
    const { distance, height } = look.chase;
    const goal = plane.position.subtract(heading.scale(distance));
    goal.y = Math.max(plane.position.y + height, 0.3);
    // Snap after a reset or a view change, glide otherwise.
    if (!chasing || Vector3.Distance(chaseAt, goal) > 30) chaseAt.copyFrom(goal);
    else Vector3.LerpToRef(chaseAt, goal, 1 - Math.exp(-5 * dt), chaseAt);
    chasing = true;
    lookAt(chaseAt, plane.position.add(heading.scale(look.length)));
  }

  /**
   * Field of view in radians: the view's own value plus the player's change. Vertical,
   * except onboard, which is horizontal (see the fovMode below).
   */
  function fieldOfView(view: FovView, changeDegrees: number) {
    const own = { cockpit: 1.2, onboard: current?.onboard.fov ?? 1.3, chase: 0.9 }[view];
    return Math.max(0.2, own + changeDegrees * DEG);
  }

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

    const { position, orientation } = onFrame(dt);

    plane.position.set(...position);
    plane.rotationQuaternion!.set(...orientation);

    const view = getView();
    if (view !== 'chase') chasing = false;
    cockpit?.setEnabled(view === 'cockpit');
    const look = current;
    camera.fovMode = view === 'onboard' ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
    if (view === 'ground' || !look) {
      // Standing beside the runway (an RC pilot or a spectator), eyes following the aircraft.
      lookAt(new Vector3(-12, 1.7, -30), plane.position.clone());
      const distance = Vector3.Distance(camera.position, plane.position);
      camera.fov = Math.max(0.25, Math.min(0.9, 10 / distance));
    } else {
      if (view === 'cockpit') mounted(new Vector3(...look.cockpit.eye), 0);
      // Above the fuselage, behind the wing: shows the nose and both wings, not the tail.
      else if (view === 'onboard') mounted(new Vector3(...look.onboard.eye), look.onboard.pitchDown);
      else chase(dt, look);
      camera.fov = fieldOfView(view, graphics.fov[view]);
    }
    scene.render();
  });

  const resize = () => engine.resize();
  window.addEventListener('resize', resize);
  return {
    setAircraft,
    fieldOfView: (view, changeDegrees) => fieldOfView(view, changeDegrees) / DEG,
    stop() {
      window.removeEventListener('resize', resize);
      engine.dispose();
    },
  };
}
