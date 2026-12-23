// The catalogue's pictures: each model drawn once, small, when it first comes into sight. Drawn
// here from the model itself, so there are no picture files to keep up to date.
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { modelMeshes } from '@f-light/core/model/mesh';
import type { Model } from '@f-light/core/model/model';
import { modelBounds } from '@f-light/core/model/solids';
import { createPaint } from './modelPaint';

const SIZE = { width: 264, height: 192 };
const FOV = 0.5;

function studio() {
  const canvas = Object.assign(document.createElement('canvas'), SIZE);
  // Babylon keeps two things for the whole page that the track view beside this one needs: precise
  // matrices, which the last engine made decides, and its floating origin, which an engine ends when
  // its last scene goes. So this one is precise too, and always has a scene.
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, useHighPrecisionMatrix: true });
  new Scene(engine);
  /** Draws one model, alone in its own scene, and gives its picture. */
  return async (model: Model): Promise<string> => {
    const scene = new Scene(engine);
    try {
      scene.clearColor = new Color4(0.16, 0.23, 0.3, 1);
      const sky = new HemisphericLight('sky', Vector3.Up(), scene);
      sky.groundColor = new Color3(0.45, 0.47, 0.5);
      new DirectionalLight('sun', new Vector3(-0.35, -1, -0.65), scene).intensity = 2.2;
      const { materials, paint } = createPaint(scene);
      paint(model);
      for (const part of modelMeshes(model, 'high')) {
        if (part.seen === 'never' || part.seen === 'pilot') continue;
        const mesh = new Mesh(part.part, scene);
        Object.assign(new VertexData(), { positions: part.positions, normals: part.normals, uvs: part.uvs, indices: part.indices }).applyToMesh(mesh);
        mesh.material = materials.get(part.material)!;
      }
      const { min, max } = modelBounds(model), from = new Vector3(...min), to = new Vector3(...max);
      const radius = Vector3.Distance(from, to) / 2 / Math.sin(FOV / 2) * 0.92;
      const camera = new ArcRotateCamera('camera', 1.0, 1.2, radius, Vector3.Center(from, to), scene);
      Object.assign(camera, { fov: FOV, minZ: radius / 100, maxZ: radius * 4 });
      await scene.whenReadyAsync();
      scene.render();
      return canvas.toDataURL('image/jpeg', 0.85);
    } finally {
      scene.dispose();
    }
  };
}

let draw: ReturnType<typeof studio> | undefined;
let queue: Promise<unknown> = Promise.resolve();
const pictures = new WeakMap<Model, Promise<string>>();

/** A model's picture as an address for an img; one is drawn at a time, so the page stays responsive. */
export function pictureOf(model: Model): Promise<string> {
  let picture = pictures.get(model);
  if (!picture) {
    picture = queue.then(() => (draw ??= studio())(model));
    queue = picture.catch(() => undefined);
    pictures.set(model, picture);
  }
  return picture;
}
