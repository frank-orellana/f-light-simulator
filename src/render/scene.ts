import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AircraftState } from '../core/flightModel';

export type View = 'rc' | 'cockpit';

/** Draws one aircraft. onFrame advances the simulation and returns what to draw. */
export function startRenderer(
  canvas: HTMLCanvasElement,
  onFrame: (elapsed: number) => AircraftState,
  getView: () => View,
) {
  const engine = new Engine(canvas, true);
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

  // Box-built trainer, about 1.4 m span.
  const plane = new TransformNode('plane', scene);
  plane.rotationQuaternion = new Quaternion();
  const white = paint('white', 0.95, 0.95, 0.95);
  const red = paint('red', 0.85, 0.1, 0.1);
  const dark = paint('dark', 0.1, 0.1, 0.1);
  box('fuselage', [0.14, 0.14, 1], [0, 0, 0], white, plane);
  box('wing', [1.4, 0.03, 0.24], [0, 0.09, 0.08], red, plane);
  box('tailplane', [0.5, 0.02, 0.14], [0, 0.02, -0.46], red, plane);
  box('fin', [0.02, 0.22, 0.14], [0, 0.13, -0.46], red, plane);
  box('gear', [0.3, 0.12, 0.05], [0, -0.12, 0.15], dark, plane);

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
  return () => {
    window.removeEventListener('resize', resize);
    engine.dispose();
  };
}
