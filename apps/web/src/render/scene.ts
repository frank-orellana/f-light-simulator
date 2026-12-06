import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AirplaneLook } from '@f-light/core/aircraft';
import type { AircraftState } from '@f-light/core/flightModel';

export type View = 'rc' | 'cockpit';

/** A shader that failed to compile, with what is needed to debug it. */
export interface ShaderFailure { shader: string; errors: string; gpu: string }

export interface Renderer {
  setAircraft(look: AirplaneLook): void;
  stop(): void;
}

/**
 * Draws one aircraft. onFrame advances the simulation and returns what to draw.
 * onError runs when a shader fails to compile, e.g. a stale cached copy served HTML.
 */
export function startRenderer(
  canvas: HTMLCanvasElement,
  onFrame: (elapsed: number) => AircraftState,
  getView: () => View,
  onError: (failure: ShaderFailure) => void,
): Renderer {
  const engine = new Engine(canvas, true);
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
  function setAircraft(look: AirplaneLook) {
    for (const child of plane.getChildMeshes()) {
      if (child.material !== dark) child.material?.dispose();
      child.dispose();
    }
    const { span, length: l, chord, wingY } = look;
    const body = paint('fuselage', ...look.fuselage);
    const wing = paint('wing', ...look.wing);
    const trim = paint('trim', ...look.trim);
    box('fuselage', [0.14, 0.14, l], [0, 0, 0], body, plane);
    box('wing', [span, 0.03, chord], [0, wingY, 0.08 * l], wing, plane);
    box('tailplane', [span * 0.36, 0.02, chord * 0.6], [0, 0.02, -0.46 * l], trim, plane);
    box('fin', [0.02, 0.22, chord * 0.6], [0, 0.13, -0.46 * l], trim, plane);
    box('gear', [0.3, 0.12, 0.05], [0, -0.12, 0.15 * l], dark, plane);
  }

  const camera = new UniversalCamera('camera', new Vector3(-12, 1.7, -30), scene);
  camera.minZ = 0.05;
  camera.maxZ = 3000;
  camera.inputs.clear(); // the sim drives the camera

  engine.runRenderLoop(() => {
    const { position, orientation } = onFrame(engine.getDeltaTime() / 1000);

    plane.position.set(...position);
    plane.rotationQuaternion!.set(...orientation);

    if (getView() === 'cockpit') {
      plane.computeWorldMatrix(true);
      const world = plane.getWorldMatrix();
      camera.position = Vector3.TransformCoordinates(new Vector3(0, 0.16, 0.2), world);
      camera.rotationQuaternion = plane.rotationQuaternion!.clone();
      camera.updateUpVectorFromRotation = true; // bank with the aircraft
      camera.fov = 1.2;
    } else {
      // RC pilot standing beside the runway, eyes following the model.
      camera.rotationQuaternion = null as unknown as Quaternion;
      camera.updateUpVectorFromRotation = false;
      camera.upVector.set(0, 1, 0);
      camera.position.set(-12, 1.7, -30);
      camera.setTarget(plane.position.clone());
      const distance = Vector3.Distance(camera.position, plane.position);
      camera.fov = Math.max(0.25, Math.min(0.9, 10 / distance));
    }
    scene.render();
  });

  const resize = () => engine.resize();
  window.addEventListener('resize', resize);
  return {
    setAircraft,
    stop() {
      window.removeEventListener('resize', resize);
      engine.dispose();
    },
  };
}
